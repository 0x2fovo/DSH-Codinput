#!/usr/bin/env node
/**
 * Session-switch regression probe for DSH-Codinput.
 *
 * Usage:
 *   node scripts/verify/probe-switch.mjs           # isolated host + auto-seeded sessions
 *   node scripts/verify/probe-switch.mjs --url URL # attach to a host that already lists >= 2 Sessions
 *   node scripts/verify/probe-switch.mjs --keep-open --headful
 * Exit codes: 0 all checks passed, 1 some check failed, 3 harness/setup problem.
 *
 * Env: DCI_HOST_DIR, DCI_HOST_HOME, DCI_HOST_PORT (default 3098), CDP_PORT, CODINPUT_EDGE
 */
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TIMEOUTS, sleep } from './lib/probe-core.mjs'
import { collectConsoleErrors, runProbe } from './lib/probe-runner.mjs'
import { seedSessions } from './lib/seed-sessions.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')
const OUT = join(HERE, 'out')

// The three-form probe (probe.mjs) owns 3099; keep the two probes runnable back to back.
if (!process.env.DCI_HOST_PORT) process.env.DCI_HOST_PORT = '3098'
// Own isolated home: seeding real Sessions must not pollute probe.mjs's single-session
// baseline (blank Sessions are hidden from the sidebar, so mixing them in changes it).
if (!process.env.DCI_HOST_HOME) process.env.DCI_HOST_HOME = join(tmpdir(), 'dsh-verify-switch', 'home')

/**
 * Make one Session current. Click its sidebar row when the tree is expanded; when the
 * first load keeps the tree collapsed (or the row is virtualized away), drive the same
 * host navigation through the plugin's diagnostic context.
 */
async function openSession(probe, sessionId) {
  const sidLiteral = JSON.stringify(sessionId)
  const rect = await probe.ev(
    '(function () { var targetKey = "session:" + ' + sidLiteral + '; var rows = document.querySelectorAll("[data-row-key]"); var row = null; for (var i = 0; i < rows.length; i += 1) { if (rows[i].getAttribute("data-row-key") === targetKey) { row = rows[i]; break; } } if (!row) return null; var r = row.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()',
  )
  if (rect) {
    await probe.page.click(rect.x, rect.y)
  } else {
    const opened = await probe.ev(
      '(function () { var sid = ' + sidLiteral + '; var ctx = window.__dshCodinputCtx; if (!ctx) return { ok: false, why: "no diagnostic ctx" }; var ui = null; try { ui = ctx.get("uiWorkspace") } catch (e) { return { ok: false, why: "uiWorkspace threw: " + String(e).slice(0, 120) } }; if (!ui || typeof ui.openSession !== "function") return { ok: false, why: "uiWorkspace.openSession unavailable" }; try { ui.openSession({ sessionId: sid }); return { ok: true } } catch (e) { return { ok: false, why: "openSession threw: " + String(e).slice(0, 160) } } })()',
    )
    if (!opened || opened.ok !== true) throw new Error('cannot switch to session ' + sessionId + ' :: ' + JSON.stringify(opened))
  }
  await probe.page.waitFor(
    '(function () { try { return JSON.parse(localStorage["dsh.sessions.current"] || "{}").sessionId } catch (e) { return undefined } })()',
    value => value === sessionId,
    { label: 'session ' + sessionId, timeoutMs: TIMEOUTS.switch },
  )
  await probe.helpers()
  await sleep(900)
  return probe.ev('(function () { return window.__dci.sessionId() })()')
}

async function discoverPageSessions(probe) {
  return probe.ev(`(function () {
    var ids = [];
    var seen = Object.create(null);
    var add = function (id) {
      if (typeof id === "string" && id.length > 0 && !seen[id]) {
        seen[id] = true;
        ids.push(id);
      }
    };
    var rows = document.querySelectorAll("[data-row-key]");
    for (var i = 0; i < rows.length; i += 1) {
      var key = rows[i].getAttribute("data-row-key") || "";
      if (key.indexOf("session:") === 0) add(key.slice(8));
    }
    try {
      var cur = JSON.parse(localStorage["dsh.sessions.current"] || "{}").sessionId;
      add(cur);
    } catch (e) {}
    if (ids.length < 2) {
      for (var k = 0; k < localStorage.length; k += 1) {
        var lsKey = localStorage.key(k) || "";
        if (lsKey.indexOf("dsh.conversation.") === 0) add(lsKey.slice("dsh.conversation.".length));
      }
    }
    return ids;
  })()`)
}

async function clearDraft(probe) {
  await probe.closeOverlays()
  try {
    await probe.typeIntoEditor('', { clear: true })
  } catch {
    /* clearing is best-effort; the next typeSlash replaces the draft anyway */
  }
}

const exitCode = await runProbe({
  title: 'DSH-Codinput session-switch probe',
  usage: 'node scripts/verify/probe-switch.mjs [--url <host-url>] [--keep-open] [--headful]',
  repoDir: REPO,
  outDir: OUT,
  latestFilename: 'switch-latest.json',
  finalShotName: 'switch-last',
  beforeStartHost: async prepared => {
    const seeded = await seedSessions(prepared, 2)
    for (const warning of seeded.warnings) console.log('seed warn: ' + warning)
    if (seeded.ids.length < 2) {
      throw new Error('could not seed two switchable Sessions: ' + JSON.stringify(seeded))
    }
    console.log('seeded:   ' + seeded.ids.join(', '))
    return { seeded }
  },
  run: async ({ probe, page, host, cli, extraReport }) => {
    await page.navigate(host.url)
    await probe.waitReady('initial load')
    await probe.resetEnvironment()

    let sessionIds = Array.isArray(extraReport.seeded?.ids) ? extraReport.seeded.ids : []
    if (cli.url || sessionIds.length < 2) {
      const discovered = await discoverPageSessions(probe)
      sessionIds = Array.isArray(discovered) ? discovered : []
    }
    probe.assert(sessionIds.length >= 2, 'need at least two switchable Sessions', { url: cli.url || null, sessionIds })
    const first = sessionIds[0]
    const second = sessionIds[1]
    console.log('switch:   ' + first + ' <-> ' + second)

    await probe.check('W1', 'slash menu renders in the first Session (baseline)', async () => {
      await openSession(probe, first)
      const info = await probe.typeSlash()
      probe.assert(info.items > 0, 'menu has no candidates', info)
      return { session: first, items: info.items, menu: info.menu }
    })

    await probe.check('W2', 'slash menu renders after switching to the second Session', async () => {
      await clearDraft(probe)
      await openSession(probe, second)
      const info = await probe.typeSlash()
      probe.assert(info.items > 0, 'menu has no candidates', info)
      return { session: second, items: info.items, menu: info.menu }
    })

    await probe.check('W3', 'slash menu renders after switching BACK (reported bug: A -> B -> A)', async () => {
      await clearDraft(probe)
      await openSession(probe, first)
      const info = await probe.typeSlash()
      probe.assert(info.items > 0, 'menu has no candidates', info)
      probe.assert(info.menu && info.menu.h > 0, 'menu element missing after session switch-back', info)
      return { session: first, items: info.items, menu: info.menu }
    })

    await probe.check('W4', 'slash menu renders across repeated round trips (A -> B -> A -> B -> A)', async () => {
      await clearDraft(probe)
      await openSession(probe, second)
      const inSecond = await probe.typeSlash()
      probe.assert(inSecond.items > 0, 'menu has no candidates in the second Session', inSecond)
      await clearDraft(probe)
      await openSession(probe, first)
      const inFirst = await probe.typeSlash()
      probe.assert(inFirst.items > 0, 'menu has no candidates back in the first Session', inFirst)
      return { second: inSecond.menu, first: inFirst.menu }
    })

    await probe.check('W5', 'official /model popup opens after switching back (overlay popup seat)', async () => {
      await clearDraft(probe)
      const result = await probe.openModelPopup()
      probe.assert(result.popup && result.popup.found === true, 'popup not found after session switch-back', { popup: result.popup })
      await probe.closeOverlays()
      return { rect: result.popup.rect, relation: result.popup.relation }
    })

    await probe.check('W6', 'no plugin errors and no plugin-related console/page errors', async () => {
      const errs = await probe.ev('(function () { return window.__dshCodinputErrs || [] })()')
      const consoleErrors = collectConsoleErrors(page)
      const relevant = consoleErrors.filter(error => /codinput|dci-/iu.test(String(error.text || '')))
      probe.assert(errs.length === 0, 'plugin errors recorded', { errs: errs.slice(0, 5) })
      probe.assert(relevant.length === 0, 'console/page errors mentioning the plugin', { relevant: relevant.slice(0, 5) })
      return { pluginErrors: errs.length, consoleErrors: consoleErrors.length }
    })

    return { extraReport: { sessions: sessionIds } }
  },
})

process.exit(exitCode)
