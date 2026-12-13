/** Shared probe runner & isolated DSH host lifecycle (CLI, artifact fingerprint, cleanup, report). */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchBrowser, Page } from './cdp.mjs'
import { Probe } from './probe-core.mjs'

export const toHostEnvPath = (p) => (process.platform === 'win32' ? p.split('/').join('\\') : p)

function prepareHost(repo) {
  const hostDir = process.env.DCI_HOST_DIR || join(tmpdir(), 'dsh-verify', 'rc')
  const hostHome = process.env.DCI_HOST_HOME || join(tmpdir(), 'dsh-verify', 'home')
  const port = Number(process.env.DCI_HOST_PORT || 3099)
  const bin = join(hostDir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const info = { hostDir, hostHome, port, bin, url: '', child: null }
  if (!existsSync(bin)) return { ...info, error: `dsh host not installed at ${bin}`, setupHint: `npm i --prefix "${hostDir}" @deepseek-ai/dsh@0.2.2-rc.3` }
  if (!existsSync(join(hostHome, 'profiles', 'web', 'package.json'))) {
    const add = spawnSync(process.execPath, [bin, 'plugin', '--profile', 'web', 'add', `link:${toHostEnvPath(repo)}`], {
      env: { ...process.env, DSH_HOME: toHostEnvPath(hostHome) }, encoding: 'utf8', timeout: 180000,
    })
    if (add.status !== 0) return { ...info, error: `profile setup failed: ${String(add.stderr || add.stdout || '').slice(-800)}` }
  }
  return { ...info, ready: true }
}

function startHost(host) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [host.bin, 'web', '--port', String(host.port), '--no-open'], {
      env: {
        ...process.env, DSH_HOME: toHostEnvPath(host.hostHome),
        DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || 'dci-verify-placeholder',
        DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL || 'http://127.0.0.1:9',
      },
      cwd: host.hostHome, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let buffer = '', settled = false
    const onData = (chunk) => {
      buffer += chunk.toString()
      const m = buffer.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+/)
      if (m) finish({ ...host, child, url: m[0] })
    }
    const streams = [child.stdout, child.stderr]
    const finish = (val) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      for (const s of streams) s.off('data', onData)
      resolvePromise(val)
    }
    for (const s of streams) s.on('data', onData)
    child.on('error', (err) => finish({ ...host, error: String(err) }))
    child.on('exit', (code) => !settled && finish({ ...host, error: `host exited early (code ${code}): ${buffer.slice(-800)}` }))
    const timer = setTimeout(() => finish({ ...host, error: `host did not print a URL in 90s: ${buffer.slice(-800)}` }), 90000)
  })
}

export function parseProbeArgs(argv) {
  const args = { url: process.env.DCI_URL || '', keepOpen: false, headful: false, help: false, error: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--url') {
      const next = argv[++i]
      if (!next || next.startsWith('--')) return { ...args, error: '--url requires a URL argument' }
      args.url = next
    } else if (a === '--keep-open') args.keepOpen = true
    else if (a === '--headful') args.headful = true
    else if (a === '--help' || a === '-h') args.help = true
  }
  return args
}

export function clientFingerprint(repoDir) {
  const path = join(repoDir, 'lib', 'client.js')
  if (!existsSync(path)) return { bytes: 0, sha256: 'missing', mtime: 'missing' }
  const bytes = readFileSync(path)
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), mtime: new Date(statSync(path).mtimeMs).toISOString() }
}

export const collectConsoleErrors = (page) =>
  page.consoleLines.filter((l) => l.type === 'error' || l.type === 'pageerror').map((l) => ({ type: l.type, text: String(l.text || '').slice(0, 400) }))

export async function checkNoPluginErrors(probe, page) {
  const errs = await probe.ev('window.__dshCodinputErrs || []'), consoleErrors = collectConsoleErrors(page)
  const relevant = consoleErrors.filter((e) => /codinput|dci-/iu.test(String(e.text || '')))
  probe.assert(!errs.length && !relevant.length, 'errors recorded', { errs: errs.slice(0, 5), relevant: relevant.slice(0, 5) })
  return { pluginErrors: errs.length, consoleErrors: consoleErrors.length }
}

export async function runProbe({
  title, usage, repoDir, outDir, latestFilename = 'latest.json', stampedPrefix = '',
  finalShotName = 'probe-last', defaultCdpPort = 9342, beforeStartHost, run,
}) {
  const cli = parseProbeArgs(process.argv.slice(2))
  if (cli.help) return console.log(usage), 0
  if (cli.error) return console.error(`HARNESS ERROR: ${cli.error}`), 3
  mkdirSync(outDir, { recursive: true })
  const artifact = clientFingerprint(repoDir)
  console.log(`== ${title} ==\nrepo:     ${repoDir}\nartifact: lib/client.js ${artifact.bytes} B sha256=${artifact.sha256} mtime=${artifact.mtime}`)

  let host = { url: cli.url, child: null }, hostStarted = false, browser = null, extraReport = {}, exitCode = 3
  try {
    if (cli.url) console.log(`host:     attaching to ${cli.url}`)
    else {
      const prepared = prepareHost(repoDir)
      if (prepared.error) return console.error(`HARNESS ERROR: ${prepared.error}${prepared.setupHint ? `\nsetup: ${prepared.setupHint}` : ''}`), 3
      if (typeof beforeStartHost === 'function') extraReport = (await beforeStartHost(prepared)) || extraReport
      console.log(`host:     booting isolated DSH_HOME=${prepared.hostHome} port=${prepared.port}`)
      host = await startHost(prepared)
      if (host.error) return console.error(`HARNESS ERROR: ${host.error}`), 3
      hostStarted = true
      console.log(`host:     ${host.url}`)
    }
    browser = await launchBrowser({ port: Number(process.env.CDP_PORT || defaultCdpPort), headless: !cli.headful })
    const page = await Page.create(browser.browser)
    await Promise.all([page.send('Emulation.setFocusEmulationEnabled', { enabled: true }), page.send('Page.bringToFront')])
    console.log(`browser:  ${cli.headful ? 'headed' : 'headless'} Edge, CDP :${browser.port}`)
    const probe = Object.assign(new Probe(page, outDir), { url: host.url })
    try {
      const res = await run({ probe, page, host, cli, extraReport })
      if (res?.extraReport) extraReport = { ...extraReport, ...res.extraReport }
      exitCode = probe.results.some((r) => !r.pass) ? 1 : 0
    } catch (error) {
      console.error(`HARNESS ERROR: ${error instanceof Error ? error.stack : String(error)}`)
      try {
        const snap = await probe.ev('window.__dci?.sidebarInfo() ?? null')
        if (snap) console.error(`state at failure: ${JSON.stringify(snap)}`)
        await probe.shot('probe-error')
      } catch { /* ignore */ }
      probe.record('X0', 'harness completed without uncaught error', false, String(error))
      exitCode = 3
    }
    if (finalShotName) await probe.shot(finalShotName)
    probe.consoleErrors = collectConsoleErrors(page)
    const pass = probe.results.filter((r) => r.pass).length, summary = { pass, fail: probe.results.length - pass }
    const json = JSON.stringify({
      generatedAt: new Date().toISOString(), host: host.url, artifact,
      browser: { headless: !cli.headful, cdpPort: browser.port },
      viewport: await page.eval('({ w: innerWidth, h: innerHeight })').catch(() => null),
      ...extraReport, summary, checks: probe.results, consoleErrors: probe.consoleErrors.slice(0, 30), screenshots: probe.shots,
    }, null, 2)
    if (stampedPrefix) writeFileSync(join(outDir, `${stampedPrefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), json)
    writeFileSync(join(outDir, latestFilename), json)
    console.log(`\n== summary: ${summary.pass} passed, ${summary.fail} failed ==`)
    for (const r of probe.results) if (!r.pass) console.log(`  FAIL ${r.id} ${r.name} :: ${JSON.stringify(r.detail).slice(0, 700)}`)
    console.log(`report:      scripts/verify/out/${latestFilename}${probe.shots.length ? '\nscreenshots: scripts/verify/out/' : ''}`)
    return exitCode
  } catch (error) { return console.error(`HARNESS ERROR: ${error instanceof Error ? error.stack : String(error)}`), 3 }
  finally {
    if (!cli.keepOpen) {
      if (browser) await browser.close().catch(() => {})
      if (hostStarted && host.child) { try { host.child.kill() } catch { /* exited */ } }
    }
  }
}
