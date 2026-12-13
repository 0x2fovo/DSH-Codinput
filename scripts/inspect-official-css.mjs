#!/usr/bin/env node
/** Inspect or extract CSS modules from a compiled host `client.js` bundle. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', "'": "'", '"': '"' }
const die = (msg) => { console.error(msg); process.exit(1) }
const usage = () => die('usage: node scripts/inspect-official-css.mjs <list|tag|inputbar> <client.js> [arg]')

function parseHex(str, minLen, label) {
  if (str.length < minLen) throw new Error(`truncated ${label} escape`)
  if (!/^[0-9a-f]+$/iu.test(str)) throw new Error(`invalid ${label}${str} escape`)
  return Number.parseInt(str, 16)
}

/** Quote-safe JS string literal decoder (`"..."` / `'...'`) with strict bounds checks. */
function decodeJsStringLiteral(source, start) {
  if (start < 0 || start >= source.length) throw new Error('string literal start out of bounds')
  const quote = source[start]
  if (quote !== '"' && quote !== "'") throw new Error(`unexpected quote ${JSON.stringify(quote)} at ${start}`)
  let end = start + 1
  while (end < source.length && source[end] !== quote) {
    if (source[end] === '\\' && ++end >= source.length) throw new Error('unterminated escape in string literal')
    end += 1
  }
  if (end >= source.length) throw new Error(`unterminated string literal starting at ${start}`)
  return source.slice(start + 1, end).replace(/\\(x[0-9a-fA-F]{0,2}|u\{[^}]*\}?|u[0-9a-fA-F]{0,4}|[\s\S])/g, (_, e) => {
    if (e in ESC) return ESC[e]
    if (e[0] === 'x') return String.fromCharCode(parseHex(e.slice(1), 2, '\\x'))
    if (e.startsWith('u{')) {
      if (!e.endsWith('}')) throw new Error('unterminated \\u{...} escape')
      return String.fromCodePoint(parseHex(e.slice(2, -1), 1, '\\u{...}'))
    }
    return e[0] === 'u' ? String.fromCharCode(parseHex(e.slice(1), 4, '\\u')) : e
  })
}

function findCssLiteralBefore(source, anchorIdx) {
  const declIdx = source.lastIndexOf('const css', anchorIdx)
  if (declIdx < 0) throw new Error(`missing "const css" declaration before index ${anchorIdx}`)
  const eqIdx = source.indexOf('=', declIdx)
  if (eqIdx < 0 || eqIdx > anchorIdx) throw new Error(`missing "=" in css declaration at ${declIdx}`)
  let q = eqIdx + 1
  while (q < source.length && /\s/u.test(source[q])) q += 1
  if (q >= source.length) throw new Error(`unexpected EOF after "=" at ${eqIdx}`)
  return decodeJsStringLiteral(source, q)
}

const [, , mode, file, arg] = process.argv
if (!mode || !file) usage()
if (!existsSync(file)) die(`file not found: ${file}`)
const source = readFileSync(file, 'utf8')
if (mode === 'list') {
  const ids = new Set(), marker = '.module.css"'
  for (let i = source.indexOf(marker); i !== -1; i = source.indexOf(marker, i + marker.length)) {
    const start = i > 0 ? source.lastIndexOf('"', i - 1) : -1
    const id = start >= 0 ? source.slice(start + 1, i + marker.length - 1) : ''
    if (id.length < 200 && id.includes('/')) ids.add(id)
  }
  const list = [...ids].sort().filter((id) => !arg || id.includes(arg))
  for (const id of list) console.log(id)
  console.error(`\n共 ${list.length} 个 CSS module`)
} else if (mode === 'tag') {
  if (!arg) usage()
  const tagIdx = source.indexOf(JSON.stringify(arg))
  if (tagIdx < 0) die(`tag not found: ${arg}`)
  const mapIdx = source.indexOf('_module_css_default = {', Math.max(0, tagIdx - 200000))
  if (mapIdx < 0 || mapIdx > tagIdx + 50000) die(`module css mapping not found near tag: ${arg}`)
  console.log(findCssLiteralBefore(source, mapIdx))
} else if (mode === 'inputbar') {
  const mapIdx = source.indexOf('var InputBar_module_css_default =')
  if (mapIdx < 0) die('未找到 InputBar_module_css_default —— 宿主产物形状变了，请先确认变量名。')
  const css = findCssLiteralBefore(source, mapIdx), target = arg ?? join('.extract', 'inputbar.official.css')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, css)
  console.log('css length:', css.length, '->', target)
  console.log(source.slice(mapIdx, mapIdx + 1200))
} else usage()
