/** Probe driver, browser-side window.__dci helpers, and geometry assertions. */
import { join } from 'node:path'

export const TIMEOUTS = { shell: 30000, menu: 6000, popup: 6000, switch: 6000 }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const round = (n) => Math.round(n * 10) / 10
export const safe = (v) => { try { return JSON.parse(JSON.stringify(v)) } catch { return String(v) } }

export const HELPERS = `window.__dci = (() => {
  if (window.__dci) return window.__dci
  const rect = (el) => el && (({ left: l, top: t, right: r, bottom: b, width: w, height: h }) => ({ l, t, r, b, w, h }))(el.getBoundingClientRect())
  const overlapping = (a, b) => a && b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1
  const relation = (m, c) => !m || !c ? "none" : overlapping(m, c) ? "overlap"
    : m.b <= c.t + 1 ? "top" : m.t >= c.b - 1 ? "bottom" : m.r <= c.l + 1 ? "left" : m.l >= c.r - 1 ? "right" : "unknown"
  const gap = (m, c, s) => !m || !c ? null
    : s === "top" ? c.t - m.b : s === "bottom" ? m.t - c.b : s === "left" ? c.l - m.r : s === "right" ? m.l - c.r : null
  const findInEditor = (scope, inner) =>
    document.querySelector(scope ? scope + " .dci-cm-host" : ".dci-cm-host")?.shadowRoot?.querySelector(inner) || document.querySelector(scope ? scope + " " + inner : inner)
  const pt = (el, x = 1e9, y = 1e9) => el && ((r) => ({ x: r.left + Math.min(r.width / 2, x), y: r.top + Math.min(r.height / 2, y) }))(el.getBoundingClientRect())
  const countCmEditors = () => [...document.querySelectorAll(".dci-cm-host")]
    .reduce((n, h) => n + (h.shadowRoot?.querySelectorAll(".cm-editor").length || 0), document.querySelectorAll(".cm-editor").length)
  const editorText = () => {
    const r = findInEditor(".dci-surface", ".cm-content")
    return r ? (r.innerText || "").replace(r.querySelector(".cm-placeholder")?.textContent || "", "").trim() : null
  }
  const sessionId = () => { try { return JSON.parse(localStorage["dsh.sessions.current"] || "{}").sessionId } catch {} }
  const hostDraft = () => { try { const s = sessionId(); return s ? JSON.parse(localStorage["dsh.conversation." + s] || "{}").draft.text : null } catch { return null } }
  const findPane = (s) => {
    let p = null
    for (let el = s?.parentElement; el && el !== document.body; el = el.parentElement)
      if (/pane|panel/i.test(String(el.className || "")) && (rect(el)?.w || 0) > 300) p = el
    return p
  }
  const base = () => {
    const s = document.querySelector(".dci-surface"), a = document.querySelector(".dci-overlay-anchor")
    return {
      surface: rect(s), card: rect(document.querySelector(".dci-card")), pane: rect(findPane(s)),
      side: s?.getAttribute("data-side") ?? null, float: s?.getAttribute("data-float") ?? null, inSidebar: !!s?.closest("[data-sidebar-right-tab]"),
      adaptive: a ? a.hasAttribute("data-adaptive") : null, overlayMode: a?.getAttribute("data-mode") ?? null,
      placement: a?.getAttribute("data-placement") ?? null, anchorStyle: a?.getAttribute("style") ?? null, anchor: rect(a),
      errs: window.__dshCodinputErrs ? window.__dshCodinputErrs.length : -1, shell: window.__dshCodinputShell || null, vm: { w: innerWidth, h: innerHeight },
    }
  }
  const menuInfo = () => {
    const m = document.querySelector("[data-trigger-menu]"), mr = rect(m), info = base(), rel = relation(mr, info.card)
    const hit = m && mr ? document.elementFromPoint((mr.l + mr.r) / 2, (mr.t + mr.b) / 2) : null
    return Object.assign(info, {
      menu: mr, items: m ? m.querySelectorAll("[role=option]").length : 0, inAnchor: !!m?.closest(".dci-overlay-anchor"),
      relation: rel, gap: mr ? gap(mr, info.card, rel) : null, hitInside: m && mr ? !!hit && m.contains(hit) : null,
    })
  }
  const popupInfo = () => {
    const a = document.querySelector(".dci-overlay-anchor"), info = base()
    if (!a) return Object.assign({ found: false }, info)
    const kids = [...a.children]
    const el = kids.find((k) => { const cs = getComputedStyle(k); return cs.position === "absolute" && cs.bottom !== "auto" && cs.left === "0px" && cs.right === "0px" })
    if (!el) return Object.assign({ found: false, kids: kids.map((k) => ({ cls: String(k.className).slice(0, 80), rect: rect(k) })) }, info)
    const er = rect(el), rel = relation(er, info.card)
    return Object.assign({
      found: true, rect: er, cls: String(el.className).slice(0, 120), aria: el.getAttribute("aria-label"),
      listboxAria: el.querySelector("[role=listbox], [role=dialog]")?.getAttribute("aria-label") ?? null, relation: rel, gap: gap(er, info.card, rel),
    }, info)
  }
  return (window.__dci = { rect, overlapping, relation, gap, findInEditor, pt, countCmEditors, editorText, sessionId, hostDraft, sidebarInfo: base, menuInfo, popupInfo })
})()`

export class Probe {
  constructor(page, outDir) { Object.assign(this, { page, outDir, url: '', results: [], consoleErrors: [], shots: [] }) }
  record(id, name, pass, detail) {
    const entry = { id, name, pass: pass === true, detail: safe(detail ?? '') }
    this.results.push(entry)
    const tail = detail === undefined || detail === '' ? '' : ` :: ${JSON.stringify(entry.detail).slice(0, 900)}`
    console.log(`[${entry.pass ? 'PASS' : 'FAIL'}] ${id} ${name}${tail}`)
    return entry
  }
  async check(id, name, fn) {
    try { return this.record(id, name, true, await fn()) }
    catch (err) { return this.record(id, name, false, { error: err instanceof Error ? err.message : String(err) }) }
  }
  assert(cond, message, detail) {
    if (!cond) throw new Error(message + (detail === undefined ? '' : ` :: ${JSON.stringify(safe(detail)).slice(0, 1200)}`))
    return detail
  }
  ev(expr) { return this.page.eval(expr) }
  dci(call) { return this.ev(`window.__dci.${call}`) }
  has(sel) { return this.ev(`!!document.querySelector(${JSON.stringify(sel)})`) }
  helpers() { return this.page.eval(HELPERS) }
  wait(expr, pred, label, timeoutMs, interval = 100) { return this.page.waitFor(expr, pred, { label, timeoutMs, interval }) }
  waitTrue(expr, label, timeoutMs) { return this.wait(expr, (v) => v === true, label, timeoutMs) }
  mouse(type, x, y, extra = {}) { return this.page.send('Input.dispatchMouseEvent', { type, x, y, ...extra }) }
  async settle(ms) { await this.helpers(); await sleep(ms) }
  async dismissDialogs() {
    const expr = `(() => {
      const dialogs = [...document.querySelectorAll("[role=dialog], [role=alertdialog], dialog")]
      for (const d of dialogs) {
        const bs = [...d.querySelectorAll("button")]
        const target = bs.find((b) => /继续|Continue|稍后|关闭|知道了|Skip|Later|Close/i.test((b.innerText || "").trim()))
          || bs.find((b) => !(b.innerText || "").trim())
          || bs[0]
        if (target) { target.click(); return true }
      }
      const btn = [...document.querySelectorAll("button")].find((b) => /^(继续|Continue)$/.test((b.innerText || "").trim()))
      if (btn) { btn.click(); return true }
      return false
    })()`
    for (let i = 0; i < 6; i++) {
      if (await this.ev(expr)) await sleep(450)
      else if (i < 3) await sleep(500)
      else break
    }
  }
  async ensureSessionSelected() {
    const readyExpr = '!!document.querySelector(".dci-card[data-session-id]") && !document.querySelector(".dci-card[data-workspace-trigger=true]")'
    try {
      await this.wait(readyExpr, (v) => v === true, 'session hydrated', 2500, 120)
      return
    } catch { /* fresh profile may still be waiting for workspace selection */ }
    // In dsh 0.4.0+, a fresh web profile lands on the Hero workspace picker until a workspace is picked.
    const opened = await this.ev(`(() => {
      const card = document.querySelector(".dci-card[data-workspace-trigger=true]")
      if (!card) return false
      card.click()
      return true
    })()`)
    if (!opened) return
    let pt = null
    try {
      pt = await this.wait(`(() => {
        const els = [...document.querySelectorAll("[role=menuitem], [role=menuitemradio], [role=option]")]
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left > 280 })
        const pick = els.find((el) => /^(默认工作区|default-workspace)$/i.test((el.innerText || "").trim()))
          || els.find((el) => !/添加工作区|Add workspace/i.test(el.innerText || ""))
        return pick ? window.__dci.pt(pick) : null
      })()`, (v) => v !== null, 'workspace option loaded', 6000, 150)
    } catch { /* no workspace option */ }
    if (pt) await this.page.click(pt.x, pt.y)
    try {
      await this.wait(readyExpr, (v) => v === true, 'workspace session ready', 8000, 150)
      await sleep(400)
    } catch { /* fall through to assertions */ }
  }
  async waitReady(label = 'page ready') {
    await this.waitTrue('window.__dshCodinputShell?.apply === "done" && !!document.querySelector(".dci-surface")', label, TIMEOUTS.shell)
    await this.settle(600); await this.dismissDialogs(); await this.helpers(); await this.ensureSessionSelected(); await this.dismissDialogs()
  }
  async waitDraftSettled(timeoutMs = 5000) {
    try { await this.wait('({ text: window.__dci.editorText(), host: window.__dci.hostDraft() })', (v) => v && v.text === v.host, 'draft settled', timeoutMs, 120); return true }
    catch { return false }
  }
  async reload(label = 'reload') { await this.page.navigate(this.url); await this.waitReady(label); await this.waitDraftSettled(5000) }
  async setPrefs(partial, { reload = true, label = 'set prefs' } = {}) {
    await this.ev(`localStorage["dsh-codinput.prefs.v3"] = JSON.stringify(Object.assign(JSON.parse(localStorage["dsh-codinput.prefs.v3"] || "{}"), ${JSON.stringify(partial)}))`)
    if (reload) await this.reload(label)
  }
  async resetEnvironment() {
    const sid = await this.dci('sessionId()')
    await this.ev(`localStorage.removeItem("dsh.sidebar-right.v1." + ${JSON.stringify(sid)})`)
    await this.ev('localStorage["dsh-codinput.prefs.v3"] = JSON.stringify({ mode: "normal" })')
    await this.reload('clean normal baseline')
  }
  async editorScope() { return (await this.has('.dci-surface[data-side] .dci-cm-host')) ? '[data-sidebar-right-tab]' : '.dci-surface' }
  async focusEditor(scope) {
    const s = JSON.stringify(scope)
    const pt = await this.ev(`window.__dci?.pt(window.__dci.findInEditor(${s}.replace(/\\s*\\.cm-content$/, ""), ".cm-content") || document.querySelector(${s}), 30, 12)`)
    if (!pt) throw new Error(`editor not found: ${scope}`)
    await this.page.click(pt.x, pt.y); await sleep(140)
  }
  async press(key, code, vk, modifiers = 0) {
    const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers }
    await this.page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
    await this.page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  async typeIntoEditor(text, { clear = true } = {}) {
    const scope = await this.editorScope()
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.focusEditor(scope)
      if (clear) await this.press('a', 'KeyA', 65, 2)
      await (text === '' ? this.press('Backspace', 'Backspace', 8, 0) : this.page.insertText(text))
      await sleep(200)
      const got = await this.dci('editorText()')
      if (got !== null && (text === '' ? got === '' : got.includes(text))) return got
      if (attempt === 1) throw new Error(`typing failed: wanted ${JSON.stringify(text)} got ${JSON.stringify(got)}`)
    }
    return null
  }
  async clearDraft() {
    await this.typeIntoEditor(''); await sleep(350)
    const text = await this.dci('editorText()')
    this.assert(text === '', 'draft not cleared', { text }); return text
  }
  async typeSlash() {
    const once = async () => { await this.typeIntoEditor('/', { clear: true }); return this.wait('window.__dci.menuInfo()', (i) => i?.menu?.h > 0, 'slash menu', TIMEOUTS.menu) }
    try { return await once() }
    catch (first) { await sleep(500); try { return await once() } catch { throw first } }
  }
  async pickMenuRow(pattern) {
    const picked = await this.ev(`(() => {
      const rows = [...document.querySelectorAll("[data-trigger-menu] [role=option]")], t = rows.find((el) => new RegExp(${JSON.stringify(pattern)}, "i").test(el.innerText || ""))
      if (!t) return { ok: false, rows: rows.slice(0, 8).map((el) => (el.innerText || "").trim().slice(0, 60)) }
      t.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
      return { ok: true, text: (t.innerText || "").trim().slice(0, 80) }
    })()`)
    if (!picked.ok) throw new Error(`menu row not found for ${pattern} :: ${JSON.stringify(picked.rows)}`)
    return picked
  }
  async openModelPopup() {
    await this.typeIntoEditor('/model', { clear: true })
    const menu = await this.wait('window.__dci.menuInfo()', (i) => i?.menu?.h > 0, '/model menu', TIMEOUTS.menu)
    this.assert(menu.items > 0, 'no /model candidates', menu)
    const picked = await this.pickMenuRow('模型|/model|model')
    const popup = await this.wait('window.__dci.popupInfo()', (i) => i?.found === true && i.rect?.h > 0, '/model popup', TIMEOUTS.popup)
    return { menu, picked, popup }
  }
  async closeOverlays() { await this.press('Escape', 'Escape', 27, 0); await sleep(250) }
  async openSidebarGuide() {
    const sel = '[data-sidebar-right-guide-entry=codinput]'
    if (!(await this.has(sel))) { await this.page.click(500, 300); await this.press('b', 'KeyB', 66, 3); await sleep(600) }
    if (!(await this.has(sel))) { await this.press('B', 'KeyB', 66, 10); await sleep(600) }
    if (!(await this.has(sel))) { await this.ev('document.querySelector("[aria-label=新标签页]")?.click()'); await sleep(900) }
    await this.waitTrue(`!!document.querySelector("${sel}")`, 'sidebar guide', 9000)
    await this.ev(`document.querySelector("${sel}").click()`)
    await this.waitTrue('(() => { const s = document.querySelector(".dci-surface"); return s?.getAttribute("data-side") === "true" && !!s.closest("[data-sidebar-right-tab]") })()', 'side form', TIMEOUTS.switch)
    await this.settle(500)
    return this.dci('sidebarInfo()')
  }
  async closeSidebarTab() {
    if (!(await this.ev('(() => { const b = document.querySelector("[data-dockkit-tab-close]"); b?.click(); return !!b })()'))) throw new Error('no sidebar tab close button')
    await this.waitTrue('(() => { const s = document.querySelector(".dci-surface"); return !!s && s.getAttribute("data-side") !== "true" && window.__dci?.countCmEditors() === 1 })()', 'side tab closed', TIMEOUTS.switch)
    await this.settle(400)
    return this.dci('sidebarInfo()')
  }
  async setFloat(x, y, label = `float ${x},${y}`) {
    await this.setPrefs({ mode: 'float', floatX: x, floatY: y }, { label })
    const info = await this.dci('sidebarInfo()')
    return this.assert(info.float === 'true', 'float form not mounted', info)
  }
  async drag(selector, toX, toY) {
    const from = await this.ev(`window.__dci?.pt(document.querySelector(${JSON.stringify(selector)}))`)
    if (!from) throw new Error(`drag source not found: ${selector}`)
    await this.mouse('mouseMoved', from.x, from.y)
    const startedAt = Date.now(), btn = { button: 'left', buttons: 1, clickCount: 1 }
    await this.mouse('mousePressed', from.x, from.y, btn)
    for (let i = 1; i <= 6; i++) {
      await this.mouse('mouseMoved', from.x + ((toX - from.x) * i) / 6, from.y + ((toY - from.y) * i) / 6, { button: 'left', buttons: 1 })
      await sleep(30)
    }
    await this.mouse('mouseReleased', toX, toY, { button: 'left', buttons: 0, clickCount: 1 })
    await sleep(500)
    return { startedAt, from }
  }
  async shot(name) {
    const path = join(this.outDir, `${name}.png`)
    try { await this.page.screenshot(path); this.shots.push(path) } catch { /* ignore */ }
    return path
  }
}

const roundRect = (r) => (r ? { l: round(r.l), t: round(r.t), w: round(r.w), h: round(r.h) } : null)

function assertOverlay(kind, info, exp, label) {
  const problems = [], r = kind === 'menu' ? info.menu : info.found ? info.rect : null, isMenu = kind === 'menu'
  if (!r) problems.push(isMenu ? 'menu element missing' : `popup not found, kids=${JSON.stringify(info.kids || [])}`)
  else {
    const minH = isMenu ? (exp.minHeight ?? 60) : 20, minW = isMenu ? 120 : 80
    for (const [cond, msg] of [
      [r.h < minH, `${kind} height ${round(r.h)} < ${minH}`], [r.w < minW, `${kind} width ${round(r.w)} < ${minW}`],
      [r.l < -0.5 || r.t < -0.5 || r.r > info.vm.w + 0.5 || r.b > info.vm.h + 0.5, `${kind} not inside viewport`],
      [info.relation === 'overlap', `${kind} overlaps card`],
      [exp.relation && info.relation !== exp.relation, `relation ${info.relation} != ${exp.relation}`],
      [exp.relationIn && !exp.relationIn.includes(info.relation), `${kind} relation ${info.relation} not in ${JSON.stringify(exp.relationIn)}`],
      [exp.maxRight !== undefined && r.r > exp.maxRight + 2, `${kind} right ${round(r.r)} > ${round(exp.maxRight)}`],
      [exp.adaptive === true && info.adaptive !== true, 'anchor missing data-adaptive'],
      [exp.adaptive === true && info.overlayMode !== 'dd', `anchor data-mode ${info.overlayMode} != dd`],
      [exp.adaptive === true && !info.placement, 'anchor data-placement missing'],
      [isMenu && exp.adaptive === true && !info.anchorStyle?.includes('--dci-overlay-maxh'), 'missing --dci-overlay-maxh'],
      [isMenu && info.gap !== null && Math.abs(info.gap - 4) > 2.5, `gap ${round(info.gap)} != 4`],
      [isMenu && exp.widthEqualsCard && Math.abs(r.w - info.card.w) > 1.5, `menu width ${round(r.w)} != card width ${round(info.card.w)}`],
      [isMenu && exp.expectedPlacement && info.placement !== exp.expectedPlacement, `data-placement ${info.placement} != ${exp.expectedPlacement}`],
      [isMenu && exp.adaptive === false && info.adaptive === true, 'normal form unexpectedly adaptive'],
    ]) if (cond) problems.push(msg)
  }
  if (isMenu && exp.expectItems !== false && !(info.items > 0)) problems.push('menu has no [role=option] rows')
  if (problems.length) throw new Error(`${label}: ${problems.join('; ')} :: ${JSON.stringify(safe(info))}`)
  const common = { relation: info.relation, gap: info.gap === null ? null : round(info.gap), dataMode: info.overlayMode, dataPlacement: info.placement, viewport: info.vm }
  return isMenu
    ? { menu: roundRect(r), card: roundRect(info.card), pane: info.pane ? { l: round(info.pane.l), t: round(info.pane.t), w: round(info.pane.w) } : null, items: info.items, anchorStyle: info.anchorStyle, ...common }
    : { rect: roundRect(r), aria: info.aria, ...common }
}

export const assertMenu = (_p, info, exp, label) => assertOverlay('menu', info, exp, label)
export const assertPopup = (_p, info, label, exp = {}) => assertOverlay('popup', info, exp, label)
