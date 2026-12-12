#!/usr/bin/env node
/**
 * 开发辅助：从宿主客户端编译产物（`client.js`）里列出或提取 CSS module 原文，
 * 用于逐值对齐官方样式（取代旧版 extract-css / extract-official-css / list-css-modules）。
 *
 * 用法：
 *   node scripts/inspect-official-css.mjs list <client.js> [substring]
 *   node scripts/inspect-official-css.mjs tag <client.js> <tagId>
 *   node scripts/inspect-official-css.mjs inputbar <client.js> [out.css]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

function usage() {
  console.error(
    'usage:\n' +
      '  node scripts/inspect-official-css.mjs list <path/to/client.js> [substring]\n' +
      '  node scripts/inspect-official-css.mjs tag <path/to/client.js> <tagId>\n' +
      '  node scripts/inspect-official-css.mjs inputbar <path/to/client.js> [out.css]',
  )
  process.exit(1)
}

/**
 * Quote-safe JS string literal decoder (`"..."` / `'...'`) with strict bounds checks.
 * Avoids `JSON.parse`'s double-quote-only restriction when bundles emit `'...'`.
 */
function decodeJsStringLiteral(source, startQuoteIdx) {
  if (startQuoteIdx < 0 || startQuoteIdx >= source.length) {
    throw new Error('string literal start out of bounds')
  }
  const quote = source[startQuoteIdx]
  if (quote !== '"' && quote !== "'") {
    throw new Error(`unexpected quote character ${JSON.stringify(quote)} at ${startQuoteIdx}`)
  }
  let out = ''
  let i = startQuoteIdx + 1
  while (i < source.length) {
    const ch = source[i]
    if (ch === quote) return out
    if (ch !== '\\') {
      out += ch
      i += 1
      continue
    }
    i += 1
    if (i >= source.length) throw new Error('unterminated escape in string literal')
    const esc = source[i]
    i += 1
    switch (esc) {
      case 'n':
        out += '\n'
        break
      case 'r':
        out += '\r'
        break
      case 't':
        out += '\t'
        break
      case 'b':
        out += '\b'
        break
      case 'f':
        out += '\f'
        break
      case 'v':
        out += '\v'
        break
      case '0':
        out += '\0'
        break
      case '\\':
      case "'":
      case '"':
        out += esc
        break
      case 'x': {
        if (i + 2 > source.length) throw new Error('truncated \\x escape')
        const hex = source.slice(i, i + 2)
        const code = Number.parseInt(hex, 16)
        if (!Number.isFinite(code)) throw new Error(`invalid \\x${hex} escape`)
        out += String.fromCharCode(code)
        i += 2
        break
      }
      case 'u': {
        if (i < source.length && source[i] === '{') {
          const close = source.indexOf('}', i + 1)
          if (close < 0) throw new Error('unterminated \\u{...} escape')
          const code = Number.parseInt(source.slice(i + 1, close), 16)
          if (!Number.isFinite(code)) throw new Error('invalid \\u{...} codepoint')
          out += String.fromCodePoint(code)
          i = close + 1
        } else {
          if (i + 4 > source.length) throw new Error('truncated \\u escape')
          const hex = source.slice(i, i + 4)
          const code = Number.parseInt(hex, 16)
          if (!Number.isFinite(code)) throw new Error(`invalid \\u${hex} escape`)
          out += String.fromCharCode(code)
          i += 4
        }
        break
      }
      default:
        out += esc
        break
    }
  }
  throw new Error(`unterminated string literal starting at ${startQuoteIdx}`)
}

function findCssLiteralBefore(source, anchorIdx) {
  const declIdx = source.lastIndexOf('const css', anchorIdx)
  if (declIdx < 0) throw new Error(`missing "const css" declaration before index ${anchorIdx}`)
  const eqIdx = source.indexOf('=', declIdx)
  if (eqIdx < 0 || eqIdx > anchorIdx) throw new Error(`missing "=" in css declaration at ${declIdx}`)
  let quoteIdx = eqIdx + 1
  while (quoteIdx < source.length && /\s/u.test(source[quoteIdx])) quoteIdx += 1
  if (quoteIdx >= source.length) throw new Error(`unexpected EOF after "=" at ${eqIdx}`)
  return decodeJsStringLiteral(source, quoteIdx)
}

function listModules(source, filter) {
  const ids = new Set()
  const marker = '.module.css"'
  let i = source.indexOf(marker)
  while (i !== -1) {
    const start = i > 0 ? source.lastIndexOf('"', i - 1) : -1
    if (start >= 0) {
      const candidate = source.slice(start + 1, i + marker.length - 1)
      if (candidate.length < 200 && candidate.includes('/')) ids.add(candidate)
    }
    i = source.indexOf(marker, i + marker.length)
  }
  const list = [...ids].sort().filter(id => !filter || id.includes(filter))
  for (const id of list) console.log(id)
  console.error(`\n共 ${list.length} 个 CSS module`)
}

function extractByTag(source, wanted) {
  const tagIdx = source.indexOf(JSON.stringify(wanted))
  if (tagIdx < 0) {
    console.error('tag not found:', wanted)
    process.exit(1)
  }
  const searchFrom = Math.max(0, tagIdx - 200000)
  const mapIdx = source.indexOf('_module_css_default = {', searchFrom)
  if (mapIdx < 0 || mapIdx > tagIdx + 50000) {
    console.error('module css mapping not found near tag:', wanted)
    process.exit(1)
  }
  console.log(findCssLiteralBefore(source, mapIdx))
}

function extractInputBar(source, outPath) {
  const mapIdx = source.indexOf('var InputBar_module_css_default =')
  if (mapIdx < 0) {
    console.error('未找到 InputBar_module_css_default —— 宿主产物形状变了，请先确认变量名。')
    process.exit(1)
  }
  const css = findCssLiteralBefore(source, mapIdx)
  const target = outPath ?? join('.extract', 'inputbar.official.css')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, css)
  console.log('css length:', css.length, '->', target)
  console.log(source.slice(mapIdx, mapIdx + 1200))
}

const [, , mode, file, arg] = process.argv
if (!mode || !file) usage()
if (!existsSync(file)) {
  console.error('file not found:', file)
  process.exit(1)
}
const source = readFileSync(file, 'utf8')
if (mode === 'list') listModules(source, arg)
else if (mode === 'tag') {
  if (!arg) usage()
  extractByTag(source, arg)
} else if (mode === 'inputbar') {
  extractInputBar(source, arg)
} else {
  usage()
}
