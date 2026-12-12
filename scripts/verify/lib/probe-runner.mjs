/**
 * Shared probe runner: CLI parsing, client artifact fingerprinting (with mtime),
 * isolated host + browser lifecycle with try/finally cleanup, console error collection
 * from `page.consoleLines`, and JSON report output.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchBrowser, Page } from './cdp.mjs'
import { Probe } from './probe-core.mjs'
import { prepareHost, startHost } from './probe-host.mjs'

export function parseProbeArgs(argv) {
  const args = { url: process.env.DCI_URL || '', keepOpen: false, headful: false, help: false, error: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--url') {
      const next = argv[i + 1]
      if (!next || next.startsWith('--')) {
        args.error = '--url requires a URL argument'
        return args
      }
      args.url = next
      i += 1
    } else if (a === '--keep-open') {
      args.keepOpen = true
    } else if (a === '--headful') {
      args.headful = true
    } else if (a === '--help' || a === '-h') {
      args.help = true
    }
  }
  return args
}

export function clientFingerprint(repoDir) {
  const path = join(repoDir, 'lib', 'client.js')
  if (!existsSync(path)) return { bytes: 0, sha256: 'missing', mtime: 'missing' }
  const bytes = readFileSync(path)
  return {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    mtime: new Date(statSync(path).mtimeMs).toISOString(),
  }
}

export function collectConsoleErrors(page) {
  return page.consoleLines
    .filter(line => line.type === 'error' || line.type === 'pageerror')
    .map(line => ({ type: line.type, text: String(line.text || '').slice(0, 400) }))
}

async function safeEval(page, expr) {
  try {
    return await page.eval(expr)
  } catch {
    return null
  }
}

export async function runProbe(options) {
  const {
    title,
    usage,
    repoDir,
    outDir,
    latestFilename = 'latest.json',
    stampedPrefix = '',
    finalShotName = 'probe-last',
    defaultCdpPort = 9342,
    beforeStartHost,
    run,
  } = options

  const cli = parseProbeArgs(process.argv.slice(2))
  if (cli.help) {
    console.log(usage)
    return 0
  }
  if (cli.error) {
    console.error('HARNESS ERROR: ' + cli.error)
    return 3
  }

  mkdirSync(outDir, { recursive: true })
  const artifact = clientFingerprint(repoDir)
  console.log('== ' + title + ' ==')
  console.log('repo:     ' + repoDir)
  console.log('artifact: lib/client.js ' + artifact.bytes + ' B sha256=' + artifact.sha256 + ' mtime=' + artifact.mtime)

  let host = { url: cli.url, child: null }
  let hostStarted = false
  let browser = null
  let page = null
  let extraReport = {}
  let exitCode = 3
  let probe = null

  try {
    if (cli.url) {
      console.log('host:     attaching to ' + cli.url)
    } else {
      const prepared = prepareHost(repoDir)
      if (prepared.error) {
        console.error('HARNESS ERROR: ' + prepared.error)
        if (prepared.setupHint) console.error('setup: ' + prepared.setupHint)
        return 3
      }
      if (typeof beforeStartHost === 'function') {
        const extra = await beforeStartHost(prepared)
        if (extra && typeof extra === 'object') extraReport = extra
      }
      console.log('host:     booting isolated DSH_HOME=' + prepared.hostHome + ' port=' + prepared.port)
      host = await startHost(prepared)
      if (host.error) {
        console.error('HARNESS ERROR: ' + host.error)
        return 3
      }
      hostStarted = true
      console.log('host:     ' + host.url)
    }

    browser = await launchBrowser({ port: Number(process.env.CDP_PORT || defaultCdpPort), headless: !cli.headful })
    page = await Page.create(browser.browser)
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.send('Page.bringToFront')
    console.log('browser:  ' + (cli.headful ? 'headed' : 'headless') + ' Edge, CDP :' + browser.port)

    probe = new Probe(page, outDir)
    probe.url = host.url
    try {
      const runResult = await run({ probe, page, host, cli, extraReport })
      if (runResult && typeof runResult === 'object' && runResult.extraReport) {
        extraReport = Object.assign({}, extraReport, runResult.extraReport)
      }
      const failed = probe.results.filter(r => !r.pass).length
      exitCode = failed === 0 ? 0 : 1
    } catch (error) {
      console.error('HARNESS ERROR: ' + (error instanceof Error ? error.stack : String(error)))
      try {
        const snap = await probe.ev('(function () { return window.__dci ? window.__dci.sidebarInfo() : null })()')
        if (snap) console.error('state at failure: ' + JSON.stringify(snap))
        await probe.shot('probe-error')
      } catch {
        /* ignore diagnostics capture failure */
      }
      probe.record('X0', 'harness completed without uncaught error', false, String(error))
      exitCode = 3
    }

    if (finalShotName) await probe.shot(finalShotName)
    probe.consoleErrors = collectConsoleErrors(page)

    const summary = { pass: 0, fail: 0 }
    for (const r of probe.results) summary[r.pass ? 'pass' : 'fail'] += 1
    const report = Object.assign(
      {
        generatedAt: new Date().toISOString(),
        host: host.url,
        artifact,
        browser: { headless: !cli.headful, cdpPort: browser.port },
        viewport: await safeEval(page, '(function () { return { w: innerWidth, h: innerHeight } })()'),
      },
      extraReport,
      {
        summary,
        checks: probe.results,
        consoleErrors: probe.consoleErrors.slice(0, 30),
        screenshots: probe.shots,
      },
    )
    if (stampedPrefix) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      writeFileSync(join(outDir, stampedPrefix + '-' + stamp + '.json'), JSON.stringify(report, null, 2))
    }
    writeFileSync(join(outDir, latestFilename), JSON.stringify(report, null, 2))
    console.log('')
    console.log('== summary: ' + summary.pass + ' passed, ' + summary.fail + ' failed ==')
    for (const r of probe.results) {
      if (!r.pass) console.log('  FAIL ' + r.id + ' ' + r.name + ' :: ' + JSON.stringify(r.detail).slice(0, 700))
    }
    console.log('report:      scripts/verify/out/' + latestFilename)
    if (probe.shots.length > 0) console.log('screenshots: scripts/verify/out/')
    return exitCode
  } catch (error) {
    console.error('HARNESS ERROR: ' + (error instanceof Error ? error.stack : String(error)))
    return 3
  } finally {
    if (!cli.keepOpen) {
      if (browser) await browser.close().catch(() => {})
      if (hostStarted && host.child) {
        try {
          host.child.kill()
        } catch {
          /* host already exited */
        }
      }
    }
  }
}
