#!/usr/bin/env node
/**
 * DSH-Codinput runtime acceptance probe (headless Edge + CDP, zero npm deps).
 * Usage: node scripts/verify/probe.mjs [--url <URL>] [--keep-open] [--headful]
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TIMEOUTS, assertMenu, assertPopup, sleep } from './lib/probe-core.mjs'
import { checkNoPluginErrors, runProbe } from './lib/runner.mjs'
import { ensureWorkspace } from './lib/seed-sessions.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

const exitCode = await runProbe({
  title: 'DSH-Codinput runtime probe',
  usage: 'node scripts/verify/probe.mjs [--url <host-url>] [--keep-open] [--headful]',
  repoDir: resolve(HERE, '..', '..'), outDir: join(HERE, 'out'),
  latestFilename: 'latest.json', stampedPrefix: 'probe', finalShotName: 'probe-last',
  beforeStartHost: async (prepared) => { ensureWorkspace(prepared.hostHome) },
  run: async ({ probe, page, host }) => {
    await page.navigate(host.url); await probe.waitReady('initial load'); await probe.resetEnvironment()

    const surfAttr = (attr) => `document.querySelector(".dci-surface")?.getAttribute("${attr}")`
    const expectDraft = async (expected, msg) => {
      const cur = await probe.ev('({ text: window.__dci.editorText(), host: window.__dci.hostDraft() })')
      probe.assert(cur.text === expected && cur.host === expected, msg, { expected, cur })
      return cur
    }
    const checkClosed = (id, name, fn, msg) => probe.check(id, name, async () => {
      await probe.closeOverlays(); probe.assert((await fn()) === false, msg); return { closed: true }
    })
    const checkPopup = async (id, name, before, buildExp, label, shot) => {
      await probe.check(id, name, async () => {
        if (before) await before()
        const { popup } = await probe.openModelPopup()
        probe.assert(popup.found === true, 'popup not found', popup)
        return assertPopup(probe, popup, label, buildExp(popup))
      })
      if (shot) await probe.shot(shot)
    }

    await probe.check('H1', 'no plugin errors on isolated load', async () => {
      const { errs } = await probe.dci('sidebarInfo()')
      probe.assert(errs === 0, 'plugin errors recorded', { errsLength: errs })
      return { pluginErrors: errs }
    })
    await probe.check('H2', 'shell declares all seats', async () => {
      const shell = await probe.ev('window.__dshCodinputShell')
      const missing = ['apply', 'bar', 'settings', 'sidebar.body', 'sidebar.title', 'command'].filter((k) => !shell?.[k])
      const keys = Object.keys(shell || {}).filter((k) => k.startsWith('session-'))
      probe.assert(!missing.length && keys.length === 1 && shell[keys[0]].surface === true, 'invalid shell', { missing, keys })
      return { shell, sessionId: keys[0] }
    })
    await probe.check('H3', 'single takeover surface and single CodeMirror', async () => {
      const info = await probe.ev('({ surfaces: document.querySelectorAll(".dci-surface").length, cards: document.querySelectorAll(".dci-card").length, cm: window.__dci.countCmEditors() })')
      return probe.assert(info.surfaces === 1 && info.cards === 1 && info.cm === 1, 'not single-instance', info)
    })

    await probe.check('N1', 'normal: slash menu opens inside the in-card overlay anchor', async () => {
      const info = await probe.typeSlash()
      probe.assert(info.inAnchor === true && info.items > 0, 'normal menu missing or outside anchor', info)
      return { items: info.items, inAnchor: info.inAnchor, adaptive: info.adaptive }
    })
    await probe.check('N2', 'normal: official geometry (bottom = card top - 4, width = card width, not adaptive)', async () =>
      assertMenu(probe, await probe.dci('menuInfo()'), { relation: 'top', widthEqualsCard: true, minHeight: 80, adaptive: false }, 'normal menu geometry'))
    await probe.shot('form-normal')
    await checkClosed('N3', 'normal: Escape closes the menu', () => probe.has('[data-trigger-menu]'), 'menu still open')
    await checkPopup('N4', 'normal: /model command opens official popup in overlay anchor', null, () => ({ relationIn: ['top'] }), 'normal /model popup', null)
    await checkClosed('N5', 'normal: Escape closes /model popup', () => probe.dci('popupInfo().found'), 'popup still open')

    const vm = await probe.ev('({ w: innerWidth, h: innerHeight })')
    await probe.check('F1', 'float: card mounts as floating shell near viewport top (floatY=16)', async () => {
      const info = await probe.setFloat(60, 16)
      probe.assert(info.side !== 'true' && (await probe.has('.dci-float')) && info.card && Math.abs(info.card.t - 16) <= 2, 'float shell invalid', info)
      return { card: info.card, viewport: info.vm }
    })
    for (const [id, name, pos, relationIn, label, shot] of [
      ['F2', 'float near top: adaptive menu visible, no overlap', null, ['bottom', 'left', 'right'], 'float-top menu', 'form-float-top'],
      ['F3', 'float near bottom: menu opens above/beside card', [60, vm.h - 150], ['top', 'left', 'right'], 'float-bottom menu', 'form-float-bottom'],
      ['F4', 'float near left: menu stays fully inside viewport', [12, 300], ['right', 'top', 'bottom'], 'float-left menu', null],
    ]) {
      await probe.check(id, name, async () => {
        if (pos) { await probe.closeOverlays(); await probe.setFloat(pos[0], pos[1]) }
        const info = await probe.typeSlash()
        probe.assert(info.adaptive === true, 'anchor not adaptive in float form', info)
        return assertMenu(probe, info, { relationIn, minHeight: 120, adaptive: true }, label)
      })
      if (shot) await probe.shot(shot)
    }
    await checkPopup('F5', 'float: /model popup visible, inside viewport, not overlapping card',
      async () => { await probe.closeOverlays(); await probe.setFloat(60, 16) },
      () => ({ relationIn: ['bottom', 'left', 'right'], adaptive: true }), 'float /model popup', 'form-float-popup')
    await probe.check('F6', 'float: open menu follows a live card drag', async () => {
      await probe.closeOverlays(); await probe.setFloat(120, 200)
      const before = await probe.typeSlash()
      await probe.drag('.dci-float .dci-float-dragzone', 240, 100)
      probe.assert(await probe.has('[data-trigger-menu]'), 'menu closed during drag')
      const after = await probe.dci('menuInfo()')
      const geometry = assertMenu(probe, after, { relationIn: ['top', 'bottom', 'left', 'right'], minHeight: 60, adaptive: true }, 'float drag-follow')
      probe.assert(Math.abs(after.card.t - before.card.t) > 5 || Math.abs(after.card.l - before.card.l) > 5, 'card did not move', { before: before.card, after: after.card })
      return { before: { card: before.card, menu: before.menu }, after: geometry }
    })
    await probe.closeOverlays()

    const MARK = `DCI-DRAFT-${Date.now().toString(36)}`
    await probe.check('D1', 'draft: normal -> float -> normal keeps editor text and host draft', async () => {
      await probe.setFloat(60, 120); await probe.clearDraft(); await probe.typeIntoEditor(MARK); await sleep(600)
      const first = await expectDraft(MARK, 'typing/host draft mismatch')
      await probe.setFloat(60, 240, 'float again')
      const inFloat = await expectDraft(MARK, 'draft lost on normal -> float')
      await probe.setPrefs({ mode: 'normal' }, { label: 'back to normal' })
      return { typed: first.text, host0: first.host, inFloat, inNormal: await expectDraft(MARK, 'draft lost on float -> normal') }
    })
    await probe.check('S1', 'side: Codinput tab hosts surface in right sidebar and keeps draft', async () => {
      const info = await probe.openSidebarGuide(), count = await probe.dci('countCmEditors()'), text = await probe.dci('editorText()')
      const shell = await probe.ev('window.__dshCodinputShell'), keys = Object.keys(shell || {}).filter((k) => k.startsWith('session-'))
      probe.assert(info.side === 'true' && info.inSidebar && info.float !== 'true' && count === 1 && text === MARK && keys.length === 1 && shell[keys[0]].side === true, 'side mount/draft mismatch', { info, count, text })
      return { side: info.side, inSidebar: info.inSidebar, card: info.card, pane: info.pane, draft: text }
    })
    await probe.check('S2', 'draft: typing in side form is written to the host draft', async () => {
      await probe.focusEditor('[data-sidebar-right-tab] .cm-content')
      await probe.press('End', 'End', 35, 0); await probe.page.insertText('-SIDE'); await sleep(700)
      return expectDraft(`${MARK}-SIDE`, 'side typing not synced')
    })
    await probe.check('S3', 'draft: closing Codinput tab returns to normal form with draft intact', async () => {
      const info = await probe.closeSidebarTab()
      probe.assert(info.side !== 'true', 'side form still active', { side: info.side })
      return { form: info.float === 'true' ? 'float' : 'normal', after: await expectDraft(`${MARK}-SIDE`, 'draft lost on side -> normal') }
    })
    await probe.check('S4', 'side: slash menu renders left of sidebar pane, data-placement=left', async () => {
      await probe.openSidebarGuide(); await probe.clearDraft()
      const info = await probe.typeSlash()
      probe.assert(info.pane && info.card, 'missing pane/card rect', { pane: info.pane, card: info.card })
      return assertMenu(probe, info, { relationIn: ['left'], minHeight: 120, adaptive: true, maxRight: info.pane.l, expectedPlacement: 'left' }, 'side menu')
    })
    await probe.shot('form-side')
    await checkPopup('S5', 'side: /model popup visible left of the sidebar pane',
      async () => { await probe.closeOverlays(); await probe.clearDraft() },
      (p) => ({ relationIn: ['left', 'top', 'bottom'], adaptive: true, maxRight: p.pane ? p.pane.l : p.card?.l }), 'side /model popup', 'form-side-popup')
    await probe.closeOverlays()

    await probe.check('D2', 'draft: fast normal -> float drag (<500ms after typing) keeps live doc', async () => {
      if (await probe.ev(`${surfAttr('data-side')} === "true"`)) await probe.closeSidebarTab()
      await probe.setPrefs({ mode: 'normal' }, { label: 'normal before fast switch' })
      await probe.waitDraftSettled(5000); await probe.clearDraft()
      const marker = `FAST-${Date.now().toString(36)}`
      await probe.typeIntoEditor(marker)
      const typedAt = Date.now(), dragInfo = await probe.drag('.dci-surface:not([data-side]) .dci-float-dragzone', 300, 240)
      const elapsed = dragInfo.startedAt - typedAt
      await probe.waitTrue(`${surfAttr('data-float')} === "true"`, 'float after drag', TIMEOUTS.switch)
      const mountLatency = Date.now() - typedAt
      await probe.settle(500)
      probe.assert(elapsed < 500, `drag started ${elapsed}ms after typing`)
      const cur = await expectDraft(marker, 'draft lost on fast normal -> float switch')
      return { dragStartedAfterTypingMs: elapsed, floatMountLatencyMs: mountLatency, editor: cur.text, host: cur.host }
    })
    await probe.check('D3', 'draft: float -> normal by dragging back into the dock zone', async () => {
      if (!(await probe.ev(`${surfAttr('data-float')} === "true"`))) {
        await probe.setFloat(60, 120); await probe.clearDraft(); await probe.typeIntoEditor(`DOCK-${Date.now().toString(36)}`); await sleep(400)
      }
      const before = await probe.dci('editorText()')
      const zone = await probe.ev(`(() => {
        const r = document.querySelector("[data-composer-seat]")?.getBoundingClientRect() ?? null
        const b = Math.min(innerHeight, (r ? r.bottom : innerHeight) + 120), t = Math.max(0, b - 300)
        const l = (r ? r.left : 0) - 40, ri = (r ? r.right : innerWidth) + 40
        return { x: Math.round((Math.max(0, l) + Math.min(innerWidth, ri)) / 2), y: Math.round((t + b) / 2) }
      })()`)
      await probe.drag('.dci-float .dci-float-dragzone', zone.x, zone.y)
      await probe.waitTrue(`${surfAttr('data-float')} !== "true"`, 'normal after drag', TIMEOUTS.switch)
      await probe.settle(500)
      return { before, after: await expectDraft(before, 'draft lost on float -> normal drag') }
    })
    await probe.check('H4', 'no plugin errors and no plugin-related console/page errors after full run', () => checkNoPluginErrors(probe, page))
  },
})

process.exit(exitCode)
