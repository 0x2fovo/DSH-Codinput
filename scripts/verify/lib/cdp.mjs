/** Minimal zero-dependency Chrome DevTools Protocol client (Node >= 22 fetch + WebSocket). */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_EDGE = process.env.CODINPUT_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const safeRun = (fn) => { try { fn() } catch { /* ignore */ } }

export async function waitForCdp(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  let lastErr = ''
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`), text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`)
      const info = JSON.parse(text)
      if (info.webSocketDebuggerUrl) return info
      lastErr = 'no webSocketDebuggerUrl'
    } catch (e) { lastErr = e instanceof Error ? e.message : String(e) }
    await sleep(200)
  }
  throw new Error(`CDP endpoint on :${port} not ready after ${timeoutMs}ms (${lastErr})`)
}

export async function launchBrowser({ port = 9222, exe = DEFAULT_EDGE, headless = true, windowSize = '1440,900', profileDir, userDataDir: uDir, extraArgs = [] } = {}) {
  const ownsProfileDir = !profileDir && !uDir
  const userDataDir = profileDir ?? uDir ?? mkdtempSync(join(tmpdir(), 'dci-verify-edge-'))
  const cleanupDir = () => ownsProfileDir && safeRun(() => rmSync(userDataDir, { recursive: true, force: true }))
  const args = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, `--window-size=${windowSize}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
    '--disable-sync', '--disable-translate', '--disable-features=Translate,OptimizationHints,MediaRouter',
    '--force-device-scale-factor=1', ...(headless ? ['--headless=new', '--disable-gpu', '--hide-scrollbars'] : []),
    'about:blank', ...extraArgs,
  ]
  if (!existsSync(exe)) { cleanupDir(); throw new Error(`browser executable not found: ${exe}`) }
  const child = spawn(exe, args, { stdio: 'ignore', windowsHide: true })
  let version, browser
  try { version = await waitForCdp(port); browser = await CDP.connect(version.webSocketDebuggerUrl) }
  catch (error) { safeRun(() => child.kill()); cleanupDir(); throw error }
  return {
    child, port, profileDir: userDataDir, version, browser,
    async close() {
      await browser.send('Browser.close', {}, undefined, 5000).catch(() => {})
      safeRun(() => browser.ws.close())
      await sleep(300)
      safeRun(() => child.kill())
      if (ownsProfileDir) { await sleep(150); cleanupDir() }
    },
  }
}

export class CDP {
  constructor(ws) {
    Object.assign(this, { ws, nextId: 1, pending: new Map(), listeners: new Set() })
    ws.addEventListener('message', (ev) => this.#onMessage(ev))
    ws.addEventListener('close', () => {
      for (const e of this.pending.values()) { clearTimeout(e.timer); e.reject(new Error('CDP socket closed')) }
      this.pending.clear()
    })
  }
  static async connect(url, timeoutMs = 15000) {
    const ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`WebSocket open timeout: ${url}`)), timeoutMs)
      ws.addEventListener('open', () => { clearTimeout(t); resolve() }, { once: true })
      ws.addEventListener('error', () => { clearTimeout(t); reject(new Error(`WebSocket error: ${url}`)) }, { once: true })
    })
    return new CDP(ws)
  }
  #onMessage(ev) {
    let msg
    try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString()) } catch { return }
    if (msg.id === undefined) { for (const fn of this.listeners) fn(msg); return }
    const entry = this.pending.get(msg.id)
    if (!entry) return
    this.pending.delete(msg.id)
    clearTimeout(entry.timer)
    if (msg.error) entry.reject(new Error(`CDP ${entry.method} failed: ${msg.error.message}`))
    else entry.resolve(msg.result)
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  send(method, params = {}, sessionId, timeoutMs = 30000) {
    const id = this.nextId++, payload = sessionId ? { id, method, params, sessionId } : { id, method, params }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { if (this.pending.delete(id)) reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`)) }, timeoutMs)
      this.pending.set(id, { resolve, reject, method, timer })
      try { this.ws.send(JSON.stringify(payload)) }
      catch (err) { this.pending.delete(id); clearTimeout(timer); reject(err) }
    })
  }
}

export class Page {
  constructor(cdp, sessionId, targetId) {
    Object.assign(this, { cdp, sessionId, targetId, consoleLines: [] })
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args ?? []).map((a) => (a.value !== undefined ? String(a.value) : a.description ?? a.type)).join(' ')
        this.consoleLines.push({ type: msg.params.type, text })
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails
        this.consoleLines.push({ type: 'pageerror', text: d.exception?.description ?? d.text ?? 'unknown exception' })
      }
    })
  }
  static async create(browser, url = 'about:blank') {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
    const page = new Page(browser, sessionId, targetId)
    await Promise.all([page.send('Page.enable'), page.send('Runtime.enable'), page.send('Page.setLifecycleEventsEnabled', { enabled: true })])
    if (url && url !== 'about:blank') await page.navigate(url)
    return page
  }
  send(method, params = {}, timeoutMs) { return this.cdp.send(method, params, this.sessionId, timeoutMs) }
  async navigate(url, { timeoutMs = 30000 } = {}) {
    await this.send('Page.navigate', { url })
    await this.waitFor('document.readyState', (v) => v === 'complete', { timeoutMs, label: 'readyState=complete', interval: 100 })
  }
  async eval(expression, { timeoutMs = 20000 } = {}) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true, timeout: timeoutMs }, timeoutMs + 5000)
    if (res.exceptionDetails) {
      const d = res.exceptionDetails
      throw new Error(`evaluate threw: ${d.exception?.description ?? d.text ?? 'unknown'} :: ${expression.slice(0, 300)}`)
    }
    return res.result?.value
  }
  async waitFor(expression, predicate = Boolean, { timeoutMs = 15000, interval = 100, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs
    let last, lastErr
    while (Date.now() < deadline) {
      try { last = await this.eval(expression); if (predicate(last)) return last } catch (e) { lastErr = e }
      await sleep(interval)
    }
    throw new Error(`waitFor "${label}" timed out after ${timeoutMs}ms; last=${JSON.stringify(last)?.slice(0, 400)}${lastErr ? `; lastErr=${lastErr.message}` : ''}`)
  }
  async click(x, y, { button = 'left', clickCount = 1 } = {}) {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', type === 'mouseMoved' ? { type, x, y } : { type, x, y, button, clickCount })
    }
  }
  insertText(text) { return this.send('Input.insertText', { text }) }
  async screenshot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' })
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, Buffer.from(data, 'base64'))
    return path
  }
}
