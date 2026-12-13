#!/usr/bin/env node
/**
 * Session-switch regression probe for DSH-Codinput.
 * Usage: node scripts/verify/probe-switch.mjs [--url <URL>] [--keep-open] [--headful]
 */
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TIMEOUTS } from './lib/probe-core.mjs'
import { checkNoPluginErrors, runProbe } from './lib/runner.mjs'
import { seedSessions } from './lib/seed-sessions.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
if (!process.env.DCI_HOST_PORT) process.env.DCI_HOST_PORT = '3098'
if (!process.env.DCI_HOST_HOME) process.env.DCI_HOST_HOME = join(tmpdir(), 'dsh-verify-switch', 'home')

async function openSession(probe, sessionId) {
  const sidLit = JSON.stringify(sessionId)
  const pt = await probe.ev(
    `window.__dci?.pt([...document.querySelectorAll("[data-row-key]")].find((el) => el.getAttribute("data-row-key") === "session:" + ${sidLit}))`,
  )
  if (pt) await probe.page.click(pt.x, pt.y)
  else {
    const opened = await probe.ev(`(() => {
      const ui = window.__dshCodinputCtx?.get("uiWorkspace")
      if (!ui?.openSession) return { ok: false, why: "uiWorkspace.openSession unavailable" }
      try { ui.openSession({ sessionId: ${sidLit} }); return { ok: true } }
      catch (e) { return { ok: false, why: String(e).slice(0, 160) } }
    })()`)
    if (!opened?.ok) throw new Error(`cannot switch to session ${sessionId} :: ${JSON.stringify(opened)}`)
  }
  await probe.wait('(() => { try { return JSON.parse(localStorage["dsh.sessions.current"] || "{}").sessionId } catch {} })()', (v) => v === sessionId, `session ${sessionId}`, TIMEOUTS.switch)
  await probe.settle(900)
  return probe.dci('sessionId()')
}

const discoverPageSessions = (probe) => probe.ev(`(() => {
  const ids = new Set()
  for (const r of document.querySelectorAll("[data-row-key]")) { const k = r.getAttribute("data-row-key") || ""; if (k.startsWith("session:")) ids.add(k.slice(8)) }
  try { const cur = JSON.parse(localStorage["dsh.sessions.current"] || "{}").sessionId; if (cur) ids.add(cur) } catch {}
  if (ids.size < 2) for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i) || ""; if (k.startsWith("dsh.conversation.")) ids.add(k.slice(17)) }
  return [...ids]
})()`)

async function clearDraft(probe) {
  await probe.closeOverlays()
  try { await probe.typeIntoEditor('', { clear: true }) } catch { /* best-effort */ }
}

const exitCode = await runProbe({
  title: 'DSH-Codinput session-switch probe',
  usage: 'node scripts/verify/probe-switch.mjs [--url <host-url>] [--keep-open] [--headful]',
  repoDir: resolve(HERE, '..', '..'), outDir: join(HERE, 'out'),
  latestFilename: 'switch-latest.json', finalShotName: 'switch-last',
  beforeStartHost: async (prepared) => {
    const seeded = await seedSessions(prepared, 2)
    for (const w of seeded.warnings) console.log(`seed warn: ${w}`)
    if (seeded.ids.length < 2) throw new Error(`could not seed two switchable Sessions: ${JSON.stringify(seeded)}`)
    console.log(`seeded:   ${seeded.ids.join(', ')}`)
    return { seeded }
  },
  run: async ({ probe, page, host, cli, extraReport }) => {
    await page.navigate(host.url); await probe.waitReady('initial load'); await probe.resetEnvironment()
    let sessionIds = Array.isArray(extraReport.seeded?.ids) ? extraReport.seeded.ids : []
    if (cli.url || sessionIds.length < 2) sessionIds = (await discoverPageSessions(probe)) || []
    probe.assert(sessionIds.length >= 2, 'need at least two switchable Sessions', { url: cli.url || null, sessionIds })
    const [first, second] = sessionIds
    console.log(`switch:   ${first} <-> ${second}`)
    const switchAndSlash = async (sid, clear = true) => {
      if (clear) await clearDraft(probe)
      await openSession(probe, sid)
      const info = await probe.typeSlash()
      probe.assert(info.items > 0 && info.menu?.h > 0, `menu missing in ${sid}`, info)
      return info
    }
    for (const [id, name, sid, clear] of [
      ['W1', 'slash menu renders in the first Session (baseline)', first, false],
      ['W2', 'slash menu renders after switching to the second Session', second, true],
      ['W3', 'slash menu renders after switching BACK (reported bug: A -> B -> A)', first, true],
    ]) {
      await probe.check(id, name, async () => { const info = await switchAndSlash(sid, clear); return { session: sid, items: info.items, menu: info.menu } })
    }
    await probe.check('W4', 'slash menu renders across repeated round trips (A -> B -> A -> B -> A)', async () => ({
      second: (await switchAndSlash(second)).menu, first: (await switchAndSlash(first)).menu,
    }))
    await probe.check('W5', 'official /model popup opens after switching back (overlay popup seat)', async () => {
      await clearDraft(probe)
      const { popup } = await probe.openModelPopup()
      probe.assert(popup?.found === true, 'popup not found after session switch-back', { popup })
      await probe.closeOverlays()
      return { rect: popup.rect, relation: popup.relation }
    })
    await probe.check('W6', 'no plugin errors and no plugin-related console/page errors', () => checkNoPluginErrors(probe, page))
    return { extraReport: { sessions: sessionIds } }
  },
})

process.exit(exitCode)
