/** Seed switchable Sessions into an isolated DSH_HOME (session-switch probe fixture). */
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { toHostEnvPath } from './runner.mjs'

const sse = (ev) => `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`

function startMockLlm() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('error', () => {})
      req.on('end', () => {
        if (!/\/messages$/u.test(req.url || '')) {
          res.writeHead(404, { 'content-type': 'application/json' })
          return res.end('{"error":{"message":"not found"}}')
        }
        let model = 'deepseek-flash'
        try { const p = JSON.parse(body); if (typeof p.model === 'string') model = p.model } catch { /* default */ }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
        res.end([
          { type: 'message_start', message: { id: 'msg_mock', type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok from mock' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 12, output_tokens: 5 } },
          { type: 'message_stop' },
        ].map(sse).join(''))
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolvePromise({ server, port: server.address().port }))
  })
}

export function ensureWorkspace(hostHome) {
  const storePath = join(hostHome, 'storages', 'workspace.json')
  if (existsSync(storePath)) {
    try {
      const data = JSON.parse(readFileSync(storePath, 'utf8')), g = data?.global ?? {}
      const workspaceId = typeof g.defaultWorkspaceId === 'string' ? g.defaultWorkspaceId : g.workspaceIds?.[0]
      const rec = workspaceId ? data.tables?.workspaces?.[workspaceId] : undefined
      if (rec && typeof rec.path === 'string') return { storePath, data, workspaceId, workspacePath: rec.path }
    } catch { /* rewrite default */ }
  }
  const workspaceId = randomUUID(), workspacePath = join(hostHome, 'workspace'), now = new Date().toISOString()
  mkdirSync(workspacePath, { recursive: true })
  mkdirSync(join(hostHome, 'storages'), { recursive: true })
  const data = {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: [workspaceId], archivedSessionIds: [], pinnedSessionIds: [], defaultWorkspaceId: workspaceId },
    tables: { workspaces: { [workspaceId]: { path: workspacePath, title: 'default-workspace', sessionIds: [], createdAt: now, updatedAt: now } } },
  }
  writeFileSync(storePath, JSON.stringify(data, null, 2))
  return { storePath, data, workspaceId, workspacePath }
}

const sessionDirs = (hostHome) => {
  const root = join(hostHome, 'sessions')
  if (!existsSync(root)) return []
  return readdirSync(root).flatMap((p) => {
    try {
      return readdirSync(join(root, p), { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith('session-'))
        .map((e) => ({ id: e.name, dir: join(root, p, e.name) }))
    } catch { return [] }
  })
}

const isNonBlank = (dir) => {
  try {
    return readdirSync(dir).some((n) => /^session\.v\d+\.jsonl(\.zstd)?$/u.test(n) && (() => {
      try { const s = statSync(join(dir, n)); return s.isFile() && s.size > 900 } catch { return false }
    })())
  } catch { return false }
}

export async function seedSessions(host, count = 2) {
  if (!host.bin || !existsSync(host.bin)) return { ids: [], created: [], warnings: [`host CLI missing at ${String(host.bin)}`] }
  const warnings = [], ws = ensureWorkspace(host.hostHome), record = ws.data.tables.workspaces[ws.workspaceId]
  const listedIds = Array.isArray(record.sessionIds) ? record.sessionIds : []
  const dirs = () => sessionDirs(host.hostHome)
  const usable = (sid) => dirs().some((d) => d.id === sid && isNonBlank(d.dir))
  const existing = listedIds.filter(usable), initialIds = new Set(dirs().map((i) => i.id)), seenIds = new Set(initialIds)
  if (existing.length < count) {
    const { server, port } = await startMockLlm()
    try {
      for (let i = existing.length; i < count; i += 1) {
        const res = spawnSync(process.execPath, [host.bin, 'headless', `seed session ${i + 1} for the session-switch probe`], {
          cwd: ws.workspacePath,
          env: { ...process.env, DSH_HOME: toHostEnvPath(host.hostHome), DEEPSEEK_API_KEY: 'mock-key', DEEPSEEK_BASE_URL: `http://127.0.0.1:${port}` },
          encoding: 'utf8', timeout: 90000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        })
        const current = dirs(), seeded = current.filter((item) => !seenIds.has(item.id) && isNonBlank(item.dir))
        for (const item of current) seenIds.add(item.id)
        if (!seeded.length) warnings.push(`dsh headless run ${i + 1} left no non-blank Session: exit ${res.status} ${String(res.stderr || res.stdout || res.error || '').slice(-500)}`)
      }
    } finally { await new Promise((r) => server.close(r)) }
  }
  const created = dirs().filter((i) => !initialIds.has(i.id) && isNonBlank(i.dir)).map((i) => i.id)
  record.sessionIds = [...new Set([...listedIds, ...created])]
  writeFileSync(ws.storePath, JSON.stringify(ws.data, null, 2))
  const ids = record.sessionIds.filter(usable)
  return { ids: ids.slice(0, Math.max(count, ids.length)), created, warnings }
}
