/**
 * CodeMirror 6 Live Preview (Typora / Obsidian hybrid inline edit + preview).
 * Pure Markdown scanner + StateField block/inline decorations + ShadowRoot-safe widgets.
 */
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { type EditorState, type Extension, Facet, type Range, type SelectionRange, StateField, type Text } from '@codemirror/state';
import katex from 'katex';
import { t } from '../i18n';
import { activateMarkdown, handleMarkdownClick, renderMarkdown } from './index';
import { activateCodeBlocks, renderCodeBlock } from './code';
import { heavyMarkdownStyles } from './heavy';
import { ensureKatexCss, getKatexCss } from './math';
import { activateMermaid } from './mermaid';
import { escapeHtml, isHttpImageUrl, isSafeHref } from './sanitize';
import { markdownStyles } from './styles';

// ---- Types ----

export type MultiBlock =
  | { type: 'code'; from: number; to: number; startLine: number; endLine: number; lang: string; code: string }
  | { type: 'mathBlock'; from: number; to: number; startLine: number; endLine: number; tex: string }
  | { type: 'table'; from: number; to: number; startLine: number; endLine: number; markdown: string }
  | { type: 'callout'; from: number; to: number; startLine: number; endLine: number; markdown: string }
  | { type: 'commentBlock'; from: number; to: number; startLine: number; endLine: number };

export type LineToken =
  | { type: 'heading'; line: number; level: 1 | 2 | 3 | 4 | 5 | 6; from: number; to: number; markerTo: number }
  | { type: 'hr'; line: number; from: number; to: number }
  | { type: 'blockquote'; line: number; from: number; to: number; markerFrom: number; markerTo: number }
  | {
    type: 'task'; line: number; from: number; to: number;
    indentEnd: number; prefixTo: number; bracketFrom: number; bracketTo: number; checked: boolean;
  }
  | { type: 'bullet'; line: number; from: number; to: number; markerFrom: number; markerTo: number }
  | { type: 'ordered'; line: number; from: number; to: number; markerFrom: number; markerTo: number };

export type InlineToken =
  | { type: 'inlineCode'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'inlineMath'; from: number; to: number; tex: string }
  | { type: 'boldItalic'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'bold'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'italic'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'strike'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'highlight'; from: number; to: number; openTo: number; closeFrom: number }
  | { type: 'image'; from: number; to: number; alt: string; url: string; width?: number }
  | { type: 'wire'; from: number; to: number; labelFrom: number; labelTo: number }
  | { type: 'link'; from: number; to: number; openBracketTo: number; closeBracketFrom: number; url: string }
  | { type: 'wikilink'; from: number; to: number; target: string; display: string; embed: boolean }
  | { type: 'commentInline'; from: number; to: number };

export interface LigatureToken { from: number; to: number }

export interface ParsedDoc {
  blocks: MultiBlock[];
  lines: LineToken[];
  inlines: InlineToken[];
  ligatures: LigatureToken[];
}

// ---- Regexes (aligned with extensions.ts / math.ts) ----

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/u;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const MATH_SINGLE_RE = /^ {0,3}\$\$[ \t]*([^\n$]+?)[ \t]*\$\$[ \t]*$/u;
const MATH_FENCE_RE = /^ {0,3}\$\$[ \t]*$/u;
const CALLOUT_HEAD_RE = /^ {0,3}>[ \t]*\[!([a-zA-Z][a-zA-Z0-9_-]*)\]([+-]?)[ \t]*(.*)$/u;
const QUOTE_CONT_RE = /^ {0,3}>/u;
const TABLE_SEP_RE = /^ {0,3}\|?[ \t]*:?-{1,}:?[ \t]*(?:\|[ \t]*:?-{1,}:?[ \t]*)+\|?[ \t]*$/u;
const TABLE_SINGLE_SEP_RE = /^ {0,3}\|[ \t]*:?-{1,}:?[ \t]*\|[ \t]*$/u;
const HEADING_RE = /^( {0,3})(#{1,6})[ \t]+(.*)$/u;
const HR_RE = /^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/u;
const QUOTE_LINE_RE = /^( {0,3})((?:>[ \t]?)+)/u;
const TASK_RE = /^([ \t]*)(?:[-*+]|[0-9]{1,9}[.)])[ \t]+(\[([ xX])\])[ \t]+/u;
const BULLET_RE = /^([ \t]*)([-*+])[ \t]+/u;
const ORDERED_RE = /^([ \t]*)([0-9]{1,9}[.)])[ \t]+/u;

const INLINE_MATH_RE = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/u;
const INLINE_COMMENT_RE = /^%%[^\n]*?%%/u;
const WIRE_RE = /^@\[([^\]\n]+)\]\(dsh-session:[^)\s]+\)/u;
const EMBED_RE = /^!\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/u;
const WIKILINK_RE = /^\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/u;

// ---- Pure Markdown Scanner ----

function isLigatureChar(code: number): boolean {
  return (
    code === 33 ||
    (code >= 35 && code <= 38) ||
    code === 42 ||
    code === 43 ||
    (code >= 45 && code <= 47) ||
    (code >= 58 && code <= 64) ||
    code === 94 ||
    code === 124 ||
    code === 126
  );
}

function scanLigatures(
  text: string,
  lineFrom: number,
  startOffset: number,
  lineInlines: readonly InlineToken[],
  out: LigatureToken[],
): void {
  const excluded: Array<readonly [number, number]> = [];
  const codeSpans: Array<readonly [number, number]> = [];
  const addExcl = (from: number, to: number): void => {
    const s = Math.max(startOffset, from - lineFrom);
    const e = Math.min(text.length, to - lineFrom);
    if (s < e) excluded.push([s, e]);
  };

  for (const tok of lineInlines) {
    if (tok.type === 'inlineCode') {
      addExcl(tok.from, tok.openTo);
      addExcl(tok.closeFrom, tok.to);
      const cs = Math.max(startOffset, tok.openTo - lineFrom);
      const ce = Math.min(text.length, tok.closeFrom - lineFrom);
      if (cs < ce) codeSpans.push([cs, ce]);
    } else if (
      tok.type === 'boldItalic' ||
      tok.type === 'bold' ||
      tok.type === 'italic' ||
      tok.type === 'strike' ||
      tok.type === 'highlight'
    ) {
      addExcl(tok.from, tok.openTo);
      addExcl(tok.closeFrom, tok.to);
    } else if (tok.type === 'link') {
      addExcl(tok.from, tok.openBracketTo);
      addExcl(tok.closeBracketFrom, tok.to);
    } else if (tok.type === 'wire') {
      addExcl(tok.from, tok.labelFrom);
      addExcl(tok.labelTo, tok.to);
    } else {
      addExcl(tok.from, tok.to);
    }
  }

  excluded.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const gaps: Array<readonly [number, number]> = [];
  let cursor = startOffset;
  for (const [s, e] of excluded) {
    if (s > cursor) gaps.push([cursor, s]);
    if (e > cursor) cursor = e;
  }
  if (cursor < text.length) gaps.push([cursor, text.length]);

  for (const [segStart, segEnd] of gaps) {
    let i = segStart;
    while (i < segEnd) {
      if (text.charCodeAt(i) === 92 && !isInsideRanges(i, 1, codeSpans)) {
        i += 2;
        continue;
      }
      if (isLigatureChar(text.charCodeAt(i))) {
        const runStart = i;
        while (i < segEnd && isLigatureChar(text.charCodeAt(i))) i += 1;
        if (i - runStart >= 2) out.push({ from: lineFrom + runStart, to: lineFrom + i });
        continue;
      }
      i += 1;
    }
  }
}

function scanLineContent(
  text: string,
  lineFrom: number,
  startOffset: number,
  inlines: InlineToken[],
  ligatures: LigatureToken[],
): void {
  const before = inlines.length;
  scanInlineLine(text, lineFrom, startOffset, inlines);
  scanLigatures(text, lineFrom, startOffset, inlines.slice(before), ligatures);
}

function matchInlineCode(src: string, pos: number): { end: number; tickLen: number } | null {
  if (src.charCodeAt(pos) !== 96) return null;
  let tickLen = 0;
  while (pos + tickLen < src.length && src.charCodeAt(pos + tickLen) === 96) tickLen += 1;
  let i = pos + tickLen;
  while (i < src.length) {
    if (src.charCodeAt(i) === 96) {
      let run = 0;
      while (i + run < src.length && src.charCodeAt(i + run) === 96) run += 1;
      if (run === tickLen) {
        if (i > pos + tickLen) return { end: i + run, tickLen };
        return null;
      }
      i += run;
    } else {
      i += 1;
    }
  }
  return null;
}

function parseImageAlt(rawAlt: string): { alt: string; width?: number } {
  const sized = /^(.*)\|(\d+)(?:x\d+)?$/u.exec(rawAlt.trim());
  const w = sized ? Number.parseInt(sized[2], 10) : 0;
  const hasW = Number.isSafeInteger(w) && w >= 1;
  const alt = (hasW ? (sized as RegExpExecArray)[1] : rawAlt).trim().replace(/\\([\\`*_{}[\]()#+\-.!|>~])/gu, '$1');
  return hasW ? { alt, width: w } : { alt };
}

function isInsideRanges(pos: number, len: number, spans: ReadonlyArray<readonly [number, number]>): boolean {
  const end = pos + len;
  for (const [s, e] of spans) {
    if (pos < e && end > s) return true;
  }
  return false;
}

function matchLinkOrImage(
  src: string,
  pos: number,
  isImage: boolean,
): { bracketOpen: number; bracketClose: number; end: number; label: string; url: string } | null {
  const bracketOpen = pos + (isImage ? 1 : 0);
  if (src.charCodeAt(bracketOpen) !== 91) return null;
  let depth = 1;
  let i = bracketOpen + 1;
  let bracketClose = -1;
  while (i < src.length) {
    const ch = src.charCodeAt(i);
    if (ch === 92) { i += 2; continue; }
    if (ch === 96) {
      const code = matchInlineCode(src, i);
      if (code) { i = code.end; continue; }
      while (i < src.length && src.charCodeAt(i) === 96) i += 1;
      continue;
    }
    if (ch === 91) depth += 1;
    else if (ch === 93) {
      depth -= 1;
      if (depth === 0) { bracketClose = i; break; }
    }
    i += 1;
  }
  if (bracketClose < 0 || (!isImage && bracketClose === bracketOpen + 1)) return null;
  if (src.charCodeAt(bracketClose + 1) !== 40) return null; // (

  let k = bracketClose + 2;
  while (k < src.length && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) k += 1;
  if (k >= src.length) return null;

  let rawUrl = '';
  let closeParen = -1;
  if (src.charCodeAt(k) === 60) { // <url>
    k += 1;
    const urlStart = k;
    while (k < src.length && src.charCodeAt(k) !== 62) {
      if (src.charCodeAt(k) === 92) { k += 2; continue; }
      k += 1;
    }
    if (k >= src.length || src.charCodeAt(k) !== 62) return null;
    rawUrl = src.slice(urlStart, k);
    k += 1;
  } else {
    const urlStart = k;
    let parenDepth = 0;
    while (k < src.length) {
      const ch = src.charCodeAt(k);
      if (ch === 92) { k += 2; continue; }
      if (ch === 40) parenDepth += 1;
      else if (ch === 41) {
        if (parenDepth === 0) { closeParen = k; break; }
        parenDepth -= 1;
      } else if (ch === 32 || ch === 9) {
        break;
      }
      k += 1;
    }
    rawUrl = src.slice(urlStart, k);
    if (parenDepth !== 0) return null;
  }

  if (closeParen < 0) {
    while (k < src.length && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) k += 1;
    const q = src.charCodeAt(k);
    if (q === 34 || q === 39) {
      k += 1;
      while (k < src.length && src.charCodeAt(k) !== q) {
        if (src.charCodeAt(k) === 92) { k += 2; continue; }
        k += 1;
      }
      if (k >= src.length) return null;
      k += 1;
      while (k < src.length && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) k += 1;
    }
    if (src.charCodeAt(k) !== 41) return null;
    closeParen = k;
  }

  const url = rawUrl.trim();
  if (!url) return null;
  return { bracketOpen, bracketClose, end: closeParen + 1, label: src.slice(bracketOpen + 1, bracketClose), url };
}

function scanFormattingDelim(
  text: string,
  lineFrom: number,
  startOffset: number,
  atomicSpans: ReadonlyArray<readonly [number, number]>,
  usedDelims: Array<readonly [number, number]>,
  out: InlineToken[],
): void {
  const specs: ReadonlyArray<{
    type: 'boldItalic' | 'bold' | 'italic' | 'strike' | 'highlight';
    delim: string;
    wordBoundary?: boolean;
  }> = [
    { type: 'boldItalic', delim: '***' },
    { type: 'bold', delim: '**' },
    { type: 'bold', delim: '__', wordBoundary: true },
    { type: 'strike', delim: '~~' },
    { type: 'highlight', delim: '==' },
    { type: 'italic', delim: '*' },
    { type: 'italic', delim: '_', wordBoundary: true },
  ];

  const isWordChar = (ch: string): boolean => /[a-zA-Z0-9_]/u.test(ch);
  const isBlocked = (s: number, len: number): boolean =>
    isInsideRanges(s, len, atomicSpans) || isInsideRanges(s, len, usedDelims);
  const hasUnclaimedChar = (from: number, to: number, ch: string): boolean => {
    for (let k = from; k < to; k += 1) {
      if (text.charCodeAt(k) === 92) { k += 1; continue; }
      if (text.charAt(k) === ch && !isBlocked(k, 1)) return true;
    }
    return false;
  };

  for (const { type, delim, wordBoundary } of specs) {
    const dLen = delim.length;
    let i = startOffset;
    while (i <= text.length - dLen * 2 - 1) {
      if (text.charCodeAt(i) === 92) { i += 2; continue; }
      if (!text.startsWith(delim, i) || isBlocked(i, dLen)) { i += 1; continue; }
      if (dLen === 1 && text.charAt(i + 1) === delim && !isBlocked(i + 1, 1)) {
        while (i < text.length && text.charAt(i) === delim && !isBlocked(i, 1)) i += 1;
        continue;
      }
      if (dLen === 2 && text.charAt(i + 2) === delim[0] && !isBlocked(i + 2, 1)) {
        i += 1;
        continue;
      }
      const nextCh = text.charAt(i + dLen);
      if (!nextCh || /\s/u.test(nextCh)) { i += dLen; continue; }
      if (wordBoundary && i > 0 && isWordChar(text.charAt(i - 1))) { i += dLen; continue; }

      let j = i + dLen;
      let closeAt = -1;
      while (j <= text.length - dLen) {
        if (text.charCodeAt(j) === 92) { j += 2; continue; }
        if (j > i + dLen && text.startsWith(delim, j) && !isBlocked(j, dLen)) {
          const prevCh = text.charAt(j - 1);
          const afterOk = !wordBoundary || j + dLen >= text.length || !isWordChar(text.charAt(j + dLen));
          const sameCharBefore = dLen === 1 && text.charAt(j - 1) === delim && !isBlocked(j - 1, 1);
          const sameCharAfter = text.charAt(j + dLen) === delim[0] && !isBlocked(j + dLen, 1);
          if (
            dLen === 2 &&
            delim === '**' &&
            sameCharAfter &&
            hasUnclaimedChar(i + dLen, j, '*')
          ) {
            j += 1;
            continue;
          }
          if (prevCh && !/\s/u.test(prevCh) && afterOk && !sameCharBefore && (delim === '**' || !sameCharAfter)) {
            closeAt = j;
            break;
          }
        }
        j += 1;
      }

      if (closeAt !== -1) {
        usedDelims.push([i, i + dLen], [closeAt, closeAt + dLen]);
        out.push({
          type,
          from: lineFrom + i,
          to: lineFrom + closeAt + dLen,
          openTo: lineFrom + i + dLen,
          closeFrom: lineFrom + closeAt,
        });
        i = closeAt + dLen;
      } else {
        i += dLen;
      }
    }
  }
}

function scanInlineLine(text: string, lineFrom: number, startOffset: number, out: InlineToken[]): void {
  const atomicSpans: Array<readonly [number, number]> = [];
  let pos = startOffset;

  while (pos < text.length) {
    if (isInsideRanges(pos, 1, atomicSpans)) { pos += 1; continue; }
    const ch = text.charCodeAt(pos);
    if (ch === 92) { pos += 2; continue; } // backslash escape

    if (ch === 96) { // `
      const code = matchInlineCode(text, pos);
      if (code) {
        atomicSpans.push([pos, code.end]);
        out.push({
          type: 'inlineCode',
          from: lineFrom + pos,
          to: lineFrom + code.end,
          openTo: lineFrom + pos + code.tickLen,
          closeFrom: lineFrom + code.end - code.tickLen,
        });
        pos = code.end;
        continue;
      }
      while (pos < text.length && text.charCodeAt(pos) === 96) pos += 1;
      continue;
    }

    const rest = text.slice(pos);

    if (ch === 37 && text.charCodeAt(pos + 1) === 37) { // %%
      const m = INLINE_COMMENT_RE.exec(rest);
      if (m) {
        atomicSpans.push([pos, pos + m[0].length]);
        out.push({ type: 'commentInline', from: lineFrom + pos, to: lineFrom + pos + m[0].length });
        pos += m[0].length;
        continue;
      }
    }

    if (ch === 36) { // $
      const m = INLINE_MATH_RE.exec(rest);
      if (m && m[1].trim()) {
        atomicSpans.push([pos, pos + m[0].length]);
        out.push({ type: 'inlineMath', from: lineFrom + pos, to: lineFrom + pos + m[0].length, tex: m[1] });
        pos += m[0].length;
        continue;
      }
    }

    if (ch === 64 && text.charCodeAt(pos + 1) === 91) { // @[
      const m = WIRE_RE.exec(rest);
      if (m) {
        atomicSpans.push([pos, pos + m[0].length]);
        out.push({
          type: 'wire',
          from: lineFrom + pos,
          to: lineFrom + pos + m[0].length,
          labelFrom: lineFrom + pos + 2,
          labelTo: lineFrom + pos + 2 + m[1].length,
        });
        pos += m[0].length;
        continue;
      }
    }

    if (ch === 33 && text.charCodeAt(pos + 1) === 91) { // ![
      if (text.charCodeAt(pos + 2) === 91) { // ![[
        const m = EMBED_RE.exec(rest);
        if (m && m[1].trim()) {
          const target = m[1].trim();
          const display = (m[2] ?? '').trim() || target;
          atomicSpans.push([pos, pos + m[0].length]);
          out.push({ type: 'wikilink', from: lineFrom + pos, to: lineFrom + pos + m[0].length, target, display, embed: true });
          pos += m[0].length;
          continue;
        }
      } else {
        const img = matchLinkOrImage(text, pos, true);
        if (img && isHttpImageUrl(img.url)) {
          const parsed = parseImageAlt(img.label);
          atomicSpans.push([pos, img.end]);
          out.push({
            type: 'image',
            from: lineFrom + pos,
            to: lineFrom + img.end,
            alt: parsed.alt,
            url: img.url,
            width: parsed.width,
          });
          pos = img.end;
          continue;
        }
      }
    }

    if (ch === 91) { // [
      if (text.charCodeAt(pos + 1) === 91) { // [[
        const m = WIKILINK_RE.exec(rest);
        if (m && m[1].trim()) {
          const target = m[1].trim();
          const display = (m[2] ?? '').trim() || target;
          atomicSpans.push([pos, pos + m[0].length]);
          out.push({ type: 'wikilink', from: lineFrom + pos, to: lineFrom + pos + m[0].length, target, display, embed: false });
          pos += m[0].length;
          continue;
        }
      } else {
        const link = matchLinkOrImage(text, pos, false);
        if (link && isSafeHref(link.url)) {
          atomicSpans.push([pos, link.bracketOpen + 1], [link.bracketClose, link.end]);
          out.push({
            type: 'link',
            from: lineFrom + pos,
            to: lineFrom + link.end,
            openBracketTo: lineFrom + link.bracketOpen + 1,
            closeBracketFrom: lineFrom + link.bracketClose,
            url: link.url,
          });
          pos = link.bracketOpen + 1;
          continue;
        }
      }
    }

    pos += 1;
  }

  scanFormattingDelim(text, lineFrom, startOffset, atomicSpans, [], out);
}

export function parseLiveMarkdown(doc: Text): ParsedDoc {
  const blocks: MultiBlock[] = [];
  const lines: LineToken[] = [];
  const inlines: InlineToken[] = [];
  const ligatures: LigatureToken[] = [];
  const coveredLines = new Set<number>();
  const totalLines = doc.lines;

  // Pass 1: Multi-line blocks
  for (let ln = 1; ln <= totalLines; ) {
    const lineObj = doc.line(ln);
    const text = lineObj.text;

    // 1. Fenced code block
    const fenceOpen = FENCE_OPEN_RE.exec(text);
    if (fenceOpen) {
      const ch = fenceOpen[1][0];
      const len = fenceOpen[1].length;
      const info = fenceOpen[2] ?? '';
      if (ch !== '`' || !info.includes('`')) {
        let closeLn = -1;
        for (let k = ln + 1; k <= totalLines; k += 1) {
          const closeM = FENCE_CLOSE_RE.exec(doc.line(k).text);
          if (closeM && closeM[1][0] === ch && closeM[1].length >= len) { closeLn = k; break; }
        }
        if (closeLn !== -1) {
          const endObj = doc.line(closeLn);
          const codeLines: string[] = [];
          for (let k = ln + 1; k < closeLn; k += 1) codeLines.push(doc.line(k).text);
          blocks.push({
            type: 'code',
            from: lineObj.from,
            to: endObj.to,
            startLine: ln,
            endLine: closeLn,
            lang: info.trim().split(/\s+/u)[0] ?? '',
            code: codeLines.join('\n'),
          });
          for (let k = ln; k <= closeLn; k += 1) coveredLines.add(k);
          ln = closeLn + 1;
          continue;
        }
      }
    }

    // 2. Block math (single-line or multi-line $$)
    const mathSingle = MATH_SINGLE_RE.exec(text);
    if (mathSingle && mathSingle[1].trim()) {
      blocks.push({
        type: 'mathBlock',
        from: lineObj.from,
        to: lineObj.to,
        startLine: ln,
        endLine: ln,
        tex: mathSingle[1].trim(),
      });
      coveredLines.add(ln);
      ln += 1;
      continue;
    }
    if (MATH_FENCE_RE.test(text)) {
      let closeLn = -1;
      for (let k = ln + 1; k <= totalLines; k += 1) {
        if (MATH_FENCE_RE.test(doc.line(k).text)) { closeLn = k; break; }
      }
      if (closeLn !== -1) {
        const texLines: string[] = [];
        for (let k = ln + 1; k < closeLn; k += 1) texLines.push(doc.line(k).text);
        const tex = texLines.join('\n').trim();
        if (tex) {
          blocks.push({
            type: 'mathBlock',
            from: lineObj.from,
            to: doc.line(closeLn).to,
            startLine: ln,
            endLine: closeLn,
            tex,
          });
          for (let k = ln; k <= closeLn; k += 1) coveredLines.add(k);
          ln = closeLn + 1;
          continue;
        }
      }
    }

    // 3. Multi-line %% comment
    const commentOpen = /^ {0,3}%%/u.exec(text);
    if (commentOpen && !text.slice(commentOpen[0].length).includes('%%')) {
      let closeLn = -1;
      let closeIdx = -1;
      for (let k = ln + 1; k <= totalLines; k += 1) {
        const idx = doc.line(k).text.indexOf('%%');
        if (idx >= 0) { closeLn = k; closeIdx = idx; break; }
      }
      if (closeLn !== -1) {
        const closeLineObj = doc.line(closeLn);
        const fullLine = closeLineObj.text.slice(closeIdx + 2).trim() === '';
        blocks.push({
          type: 'commentBlock',
          from: lineObj.from,
          to: fullLine ? closeLineObj.to : closeLineObj.from + closeIdx + 2,
          startLine: ln,
          endLine: closeLn,
        });
        for (let k = ln; k <= closeLn; k += 1) coveredLines.add(k);
        if (!fullLine) scanLineContent(closeLineObj.text, closeLineObj.from, closeIdx + 2, inlines, ligatures);
        ln = closeLn + 1;
        continue;
      }
    }

    // 4. Obsidian Callout
    if (CALLOUT_HEAD_RE.test(text)) {
      let endLn = ln;
      const body: string[] = [text];
      for (let k = ln + 1; k <= totalLines; k += 1) {
        const nextText = doc.line(k).text;
        if (!QUOTE_CONT_RE.test(nextText)) break;
        body.push(nextText);
        endLn = k;
      }
      blocks.push({
        type: 'callout',
        from: lineObj.from,
        to: doc.line(endLn).to,
        startLine: ln,
        endLine: endLn,
        markdown: body.join('\n'),
      });
      for (let k = ln; k <= endLn; k += 1) coveredLines.add(k);
      ln = endLn + 1;
      continue;
    }

    // 5. GFM Table
    if (ln < totalLines && text.includes('|') && !QUOTE_CONT_RE.test(text) && !HEADING_RE.test(text)) {
      const nextText = doc.line(ln + 1).text;
      if (TABLE_SEP_RE.test(nextText) || TABLE_SINGLE_SEP_RE.test(nextText)) {
        let endLn = ln + 1;
        const rows: string[] = [text, nextText];
        for (let k = ln + 2; k <= totalLines; k += 1) {
          const rowText = doc.line(k).text;
          if (!rowText.trim() || !rowText.includes('|') || QUOTE_CONT_RE.test(rowText) || FENCE_OPEN_RE.test(rowText) || HEADING_RE.test(rowText) || MATH_FENCE_RE.test(rowText)) {
            break;
          }
          rows.push(rowText);
          endLn = k;
        }
        blocks.push({
          type: 'table',
          from: lineObj.from,
          to: doc.line(endLn).to,
          startLine: ln,
          endLine: endLn,
          markdown: rows.join('\n'),
        });
        for (let k = ln; k <= endLn; k += 1) coveredLines.add(k);
        ln = endLn + 1;
        continue;
      }
    }

    ln += 1;
  }

  // Pass 2: Single-line blocks + inline tokens
  for (let ln = 1; ln <= totalLines; ln += 1) {
    if (coveredLines.has(ln)) continue;
    const lineObj = doc.line(ln);
    const text = lineObj.text;
    if (!text) continue;

    const hMatch = HEADING_RE.exec(text);
    if (hMatch) {
      const level = hMatch[2].length as 1 | 2 | 3 | 4 | 5 | 6;
      const prefixLen = text.length - hMatch[3].length;
      lines.push({ type: 'heading', line: ln, level, from: lineObj.from, to: lineObj.to, markerTo: lineObj.from + prefixLen });
      scanLineContent(text, lineObj.from, prefixLen, inlines, ligatures);
      continue;
    }

    if (HR_RE.test(text)) {
      lines.push({ type: 'hr', line: ln, from: lineObj.from, to: lineObj.to });
      continue;
    }

    const qMatch = QUOTE_LINE_RE.exec(text);
    if (qMatch) {
      const indentLen = qMatch[1].length;
      const prefixLen = indentLen + qMatch[2].length;
      lines.push({
        type: 'blockquote',
        line: ln,
        from: lineObj.from,
        to: lineObj.to,
        markerFrom: lineObj.from + indentLen,
        markerTo: lineObj.from + prefixLen,
      });
      scanLineContent(text, lineObj.from, prefixLen, inlines, ligatures);
      continue;
    }

    const tMatch = TASK_RE.exec(text);
    if (tMatch) {
      const indentLen = tMatch[1].length;
      const bracketIndex = text.indexOf(tMatch[2], indentLen);
      const prefixLen = tMatch[0].length;
      lines.push({
        type: 'task',
        line: ln,
        from: lineObj.from,
        to: lineObj.to,
        indentEnd: lineObj.from + indentLen,
        prefixTo: lineObj.from + prefixLen,
        bracketFrom: lineObj.from + bracketIndex,
        bracketTo: lineObj.from + bracketIndex + 3,
        checked: tMatch[3].toLowerCase() === 'x',
      });
      scanLineContent(text, lineObj.from, prefixLen, inlines, ligatures);
      continue;
    }

    const bMatch = BULLET_RE.exec(text);
    if (bMatch) {
      const indentLen = bMatch[1].length;
      const prefixLen = bMatch[0].length;
      lines.push({
        type: 'bullet',
        line: ln,
        from: lineObj.from,
        to: lineObj.to,
        markerFrom: lineObj.from + indentLen,
        markerTo: lineObj.from + prefixLen,
      });
      scanLineContent(text, lineObj.from, prefixLen, inlines, ligatures);
      continue;
    }

    const oMatch = ORDERED_RE.exec(text);
    if (oMatch) {
      const indentLen = oMatch[1].length;
      const prefixLen = oMatch[0].length;
      lines.push({
        type: 'ordered',
        line: ln,
        from: lineObj.from,
        to: lineObj.to,
        markerFrom: lineObj.from + indentLen,
        markerTo: lineObj.from + prefixLen,
      });
      scanLineContent(text, lineObj.from, prefixLen, inlines, ligatures);
      continue;
    }

    scanLineContent(text, lineObj.from, 0, inlines, ligatures);
  }

  return { blocks, lines, inlines, ligatures };
}

// ---- ShadowRoot KaTeX CSS & Widget Lifecycle ----

const shadowKatexSheets = new WeakMap<ShadowRoot, CSSStyleSheet>();
const widgetCleanups = new WeakMap<HTMLElement, () => void>();
let sharedKatexSheet: CSSStyleSheet | null | undefined;

function getSharedKatexSheet(): CSSStyleSheet | null {
  if (sharedKatexSheet !== undefined) return sharedKatexSheet;
  const css = getKatexCss();
  if (!css) return (sharedKatexSheet = null);
  try {
    if (typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return (sharedKatexSheet = sheet);
    }
  } catch { /* fallback to <style> */ }
  return (sharedKatexSheet = null);
}

function ensureRootKatexCss(root: DocumentOrShadowRoot): void {
  ensureKatexCss();
  const css = getKatexCss();
  if (!css) return;
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    if (shadowKatexSheets.has(root)) return;
    const sheet = getSharedKatexSheet();
    if (sheet && 'adoptedStyleSheets' in root) {
      shadowKatexSheets.set(root, sheet);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } else if (!root.querySelector('style[data-dci-katex]')) {
      const style = document.createElement('style');
      style.setAttribute('data-dci-katex', 'true');
      style.textContent = css;
      root.appendChild(style);
    }
  }
}

function focusBlockSource(view: EditorView, pos: number): void {
  const safePos = Math.max(0, Math.min(view.state.doc.length, pos));
  view.dispatch({ selection: { anchor: safePos }, scrollIntoView: true });
  view.focus();
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('a, button, summary, input, .dci-md-copy') !== null;
}

function normalizeMermaidSvg(node: HTMLElement): void {
  const svg = node.querySelector<SVGSVGElement>('svg');
  if (!svg) return;
  const vb = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/u).map(Number);
  if (vb && vb.length === 4 && Number.isFinite(vb[2]) && Number.isFinite(vb[3]) && vb[2] > 0 && vb[3] > 0) {
    if (svg.getAttribute('height') === '100%') svg.removeAttribute('height');
    svg.style.aspectRatio = `${vb[2]} / ${vb[3]}`;
  }
}

// ---- Widgets ----

class HtmlBlockWidget extends WidgetType {
  constructor(
    readonly kind: 'code' | 'mermaid' | 'table' | 'callout',
    readonly source: string,
    readonly lang: string,
    readonly blockFrom: number,
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof HtmlBlockWidget &&
      other.kind === this.kind &&
      other.source === this.source &&
      other.lang === this.lang &&
      other.blockFrom === this.blockFrom
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'dci-lp-block dci-md';
    wrap.dataset.lpKind = this.kind;
    wrap.contentEditable = 'false';

    let html = '';
    if (this.kind === 'code' || this.kind === 'mermaid') {
      html = renderCodeBlock({ type: 'code', raw: '', text: this.source, lang: this.lang });
    } else {
      html = renderMarkdown(this.source, { surface: 'preview' });
    }
    wrap.innerHTML = html;

    const cleanups: Array<() => void> = [];
    if (this.kind === 'code') {
      const off = activateCodeBlocks(wrap);
      if (off) cleanups.push(off);
    } else if (this.kind === 'mermaid') {
      const off = activateMermaid(wrap);
      if (off) cleanups.push(off);
    } else {
      cleanups.push(activateMarkdown(wrap, 'preview'));
    }

    const mermaidNodes = wrap.querySelectorAll<HTMLElement>('[data-dci-md-mermaid]');
    if (mermaidNodes.length > 0 && typeof MutationObserver === 'function') {
      const mo = new MutationObserver((records) => {
        let changed = false;
        for (const rec of records) {
          if (rec.type !== 'attributes' || !(rec.target instanceof HTMLElement)) continue;
          const state = rec.target.getAttribute('data-dci-md-state');
          if (state === 'rendered') normalizeMermaidSvg(rec.target);
          if (state === 'rendered' || state === 'error') changed = true;
        }
        if (changed) view.requestMeasure();
      });
      for (const node of mermaidNodes) {
        mo.observe(node, { attributes: true, attributeFilter: ['data-dci-md-state'] });
        if (node.getAttribute('data-dci-md-state') === 'rendered') normalizeMermaidSvg(node);
      }
      cleanups.push(() => mo.disconnect());
    }

    if (wrap.querySelector('details')) {
      const onToggle = () => { view.requestMeasure(); };
      wrap.addEventListener('toggle', onToggle, true);
      cleanups.push(() => wrap.removeEventListener('toggle', onToggle, true));
    }

    if (wrap.querySelector('[data-dci-md-math]')) {
      ensureRootKatexCss(view.root);
    }

    wrap.addEventListener('mousedown', (e) => {
      if (isInteractiveTarget(e.target)) return;
      e.preventDefault();
      focusBlockSource(view, this.blockFrom);
    });
    wrap.addEventListener('click', (e) => {
      if (handleMarkdownClick(e)) return;
    });

    if (cleanups.length) {
      widgetCleanups.set(wrap, () => {
        for (const off of cleanups) { try { off(); } catch { /* ignore */ } }
      });
    }
    return wrap;
  }

  override destroy(dom: HTMLElement): void {
    widgetCleanups.get(dom)?.();
    widgetCleanups.delete(dom);
  }

  override ignoreEvent(event: Event): boolean {
    return event.type === 'click' || event.type === 'mousedown';
  }
}

class MathWidget extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean, readonly posFrom: number) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof MathWidget &&
      other.tex === this.tex &&
      other.display === this.display &&
      other.posFrom === this.posFrom
    );
  }

  toDOM(view: EditorView): HTMLElement {
    ensureRootKatexCss(view.root);
    const el = document.createElement(this.display ? 'div' : 'span');
    el.className = this.display ? 'dci-lp-block dci-md dci-md-math-block' : 'dci-lp-inline-math dci-md-math-inline';
    try {
      el.innerHTML = katex.renderToString(this.tex, {
        displayMode: this.display,
        throwOnError: true,
        trust: false,
        strict: false,
        output: 'htmlAndMathml',
      });
      el.classList.add('dci-md-math-rendered');
    } catch (err) {
      el.classList.add('dci-md-math-error');
      el.textContent = this.tex;
      el.setAttribute('title', err instanceof Error ? err.message : String(err));
    }
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      focusBlockSource(view, this.posFrom + (this.display ? 2 : 1));
    });
    return el;
  }

  override ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown';
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly bracketFrom: number,
    readonly bracketTo: number,
    readonly enabled: boolean,
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof CheckboxWidget &&
      other.checked === this.checked &&
      other.bracketFrom === this.bracketFrom &&
      other.bracketTo === this.bracketTo &&
      other.enabled === this.enabled
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const label = document.createElement('span');
    label.className = 'dci-lp-checkbox-wrap';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'dci-lp-checkbox';
    input.checked = this.checked;
    input.disabled = !this.enabled;
    input.setAttribute('aria-label', this.checked ? 'Completed task' : 'Incomplete task');
    input.addEventListener('mousedown', (e) => { e.preventDefault(); });
    input.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!view.state.facet(EditorView.editable) || view.state.readOnly) return;
      const next = this.checked ? '[ ]' : '[x]';
      const cur = view.state.doc.sliceString(this.bracketFrom, this.bracketTo);
      if (cur === '[ ]' || cur === '[x]' || cur === '[X]') {
        view.dispatch({ changes: { from: this.bracketFrom, to: this.bracketTo, insert: next } });
      }
    });
    label.appendChild(input);
    return label;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class BulletWidget extends WidgetType {
  override eq(other: WidgetType): boolean {
    return other instanceof BulletWidget;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'dci-lp-bullet';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = '•';
    return span;
  }
}

class HrWidget extends WidgetType {
  constructor(readonly from: number) { super(); }
  override eq(other: WidgetType): boolean { return other instanceof HrWidget && other.from === this.from; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('div');
    el.className = 'dci-lp-hr';
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      focusBlockSource(view, this.from);
    });
    return el;
  }
  override ignoreEvent(event: Event): boolean { return event.type === 'mousedown'; }
}

class ImageWidget extends WidgetType {
  constructor(readonly alt: string, readonly url: string, readonly width: number | undefined, readonly from: number) {
    super();
  }
  override eq(other: WidgetType): boolean {
    return (
      other instanceof ImageWidget &&
      other.alt === this.alt &&
      other.url === this.url &&
      other.width === this.width &&
      other.from === this.from
    );
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'dci-lp-img-wrap';
    const img = document.createElement('img');
    img.className = 'dci-lp-img';
    img.src = this.url;
    img.alt = this.alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    if (this.width !== undefined) img.width = this.width;
    img.addEventListener('mousedown', (e) => {
      e.preventDefault();
      focusBlockSource(view, this.from);
    });
    wrap.appendChild(img);
    return wrap;
  }
  override ignoreEvent(event: Event): boolean { return event.type === 'mousedown'; }
}

class WikilinkWidget extends WidgetType {
  constructor(readonly target: string, readonly display: string, readonly embed: boolean, readonly from: number) {
    super();
  }
  override eq(other: WidgetType): boolean {
    return (
      other instanceof WikilinkWidget &&
      other.target === this.target &&
      other.display === this.display &&
      other.embed === this.embed &&
      other.from === this.from
    );
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = this.embed ? 'dci-lp-embed' : 'dci-lp-wikilink';
    el.textContent = this.display;
    el.title = this.embed ? `![[${this.target}]]` : `[[${this.target}]]`;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      focusBlockSource(view, this.from + (this.embed ? 3 : 2));
    });
    return el;
  }
  override ignoreEvent(event: Event): boolean { return event.type === 'mousedown'; }
}

class CommentWidget extends WidgetType {
  constructor(readonly block: boolean, readonly from: number) { super(); }
  override eq(other: WidgetType): boolean { return other instanceof CommentWidget && other.block === this.block && other.from === this.from; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.block ? 'div' : 'span');
    el.className = this.block ? 'dci-lp-comment-pill dci-lp-comment-block' : 'dci-lp-comment-pill';
    el.textContent = '%%';
    el.title = 'Obsidian comment (click to edit)';
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      focusBlockSource(view, this.from + 2);
    });
    return el;
  }
  override ignoreEvent(event: Event): boolean { return event.type === 'mousedown'; }
}

// ---- Decoration Builder & StateField ----

function rangesOverlap(ranges: readonly SelectionRange[], from: number, to: number): boolean {
  for (const r of ranges) {
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
}

function getActiveLines(doc: Text, ranges: readonly SelectionRange[]): Set<number> {
  const set = new Set<number>();
  for (const r of ranges) {
    const start = doc.lineAt(Math.max(0, Math.min(doc.length, r.from))).number;
    const end = doc.lineAt(Math.max(0, Math.min(doc.length, r.to))).number;
    for (let ln = start; ln <= end; ln += 1) set.add(ln);
  }
  return set;
}

function selectionSignature(doc: Text, parsed: ParsedDoc, ranges: readonly SelectionRange[], lig: boolean): string {
  const parts: string[] = [];
  for (const ln of getActiveLines(doc, ranges)) parts.push(`L${ln}`);
  for (let i = 0; i < parsed.blocks.length; i += 1) {
    const b = parsed.blocks[i];
    if (rangesOverlap(ranges, b.from, b.to)) parts.push(`B${i}`);
  }
  for (let i = 0; i < parsed.inlines.length; i += 1) {
    const t = parsed.inlines[i];
    if (rangesOverlap(ranges, t.from, t.to)) parts.push(`I${i}`);
  }
  if (lig) {
    for (let i = 0; i < parsed.ligatures.length; i += 1) {
      const l = parsed.ligatures[i];
      if (rangesOverlap(ranges, l.from, l.to)) parts.push(`G${i}`);
    }
  }
  // Include task prefix touches because cursor on task text keeps widget while cursor on prefix reveals source
  for (let i = 0; i < parsed.lines.length; i += 1) {
    const l = parsed.lines[i];
    if (l.type === 'task' && rangesOverlap(ranges, l.indentEnd, l.prefixTo)) parts.push(`TP${i}`);
    else if (l.type === 'bullet' && rangesOverlap(ranges, l.markerFrom, l.markerTo)) parts.push(`BP${i}`);
  }
  return parts.join(',');
}

const liveMonoFacet = Facet.define<boolean, boolean>({ combine: (vals) => vals.some(Boolean) });
const liveLigFacet = Facet.define<boolean, boolean>({ combine: (vals) => vals.some(Boolean) });
const decoSyntax = Decoration.mark({ class: 'dci-lp-syntax' });
const decoLigature = Decoration.mark({ class: 'dci-lp-lig' });
const decoHidden = Decoration.replace({});
const decoBoldItalic = Decoration.mark({ class: 'dci-lp-bold-italic' });
const decoBold = Decoration.mark({ class: 'dci-lp-bold' });
const decoItalic = Decoration.mark({ class: 'dci-lp-italic' });
const decoStrike = Decoration.mark({ class: 'dci-lp-strike' });
const decoMark = Decoration.mark({ class: 'dci-lp-mark' });
const decoCode = Decoration.mark({ class: 'dci-lp-code' });
const decoWire = Decoration.mark({ class: 'dci-lp-wire' });
const decoTaskDone = Decoration.mark({ class: 'dci-lp-task-done' });
const decoQuoteLine = Decoration.line({ class: 'dci-lp-quote-line' });
const decoFenceLine = Decoration.line({ class: 'dci-lp-code-line dci-lp-fence-line' });
const decoCodeLine = Decoration.line({ class: 'dci-lp-code-line' });
const decoMathSource = Decoration.line({ class: 'dci-lp-math-source' });
const decoTableSource = Decoration.line({ class: 'dci-lp-table-source' });
const decoCalloutSource = Decoration.line({ class: 'dci-lp-callout-source' });
const decoCommentSource = Decoration.line({ class: 'dci-lp-comment-source' });
const decoHeadingLines = [
  Decoration.line({ class: 'dci-lp-h1' }),
  Decoration.line({ class: 'dci-lp-h2' }),
  Decoration.line({ class: 'dci-lp-h3' }),
  Decoration.line({ class: 'dci-lp-h4' }),
  Decoration.line({ class: 'dci-lp-h5' }),
  Decoration.line({ class: 'dci-lp-h6' }),
] as const;

interface RawDeco { from: number; to: number; deco: Decoration; replace?: boolean }

const isEditorEditable = (state: EditorState): boolean => state.facet(EditorView.editable) && !state.readOnly;

export function buildDecorations(state: EditorState, parsed: ParsedDoc): DecorationSet {
  const doc = state.doc;
  const ranges = state.selection.ranges;
  const activeLines = getActiveLines(doc, ranges);
  const editable = isEditorEditable(state);
  const raw: RawDeco[] = [];
  const replaceSpans: Array<readonly [number, number]> = [];

  const pushReplace = (from: number, to: number, deco: Decoration) => {
    if (from >= to) return;
    replaceSpans.push([from, to]);
    raw.push({ from, to, deco, replace: true });
  };
  const pushMark = (from: number, to: number, deco: Decoration) => {
    if (from >= to) return;
    raw.push({ from, to, deco });
  };
  const pushLine = (pos: number, deco: Decoration) => {
    raw.push({ from: pos, to: pos, deco });
  };

  // Multi-line blocks
  for (const b of parsed.blocks) {
    const active = rangesOverlap(ranges, b.from, b.to);
    if (!active) {
      if (b.type === 'code') {
        const isMermaid = b.lang.toLowerCase() === 'mermaid';
        pushReplace(
          b.from,
          b.to,
          Decoration.replace({ widget: new HtmlBlockWidget(isMermaid ? 'mermaid' : 'code', b.code, b.lang, b.from), block: true }),
        );
      } else if (b.type === 'mathBlock') {
        pushReplace(b.from, b.to, Decoration.replace({ widget: new MathWidget(b.tex, true, b.from), block: true }));
      } else if (b.type === 'table' || b.type === 'callout') {
        pushReplace(
          b.from,
          b.to,
          Decoration.replace({ widget: new HtmlBlockWidget(b.type, b.markdown, '', b.from), block: true }),
        );
      } else if (b.type === 'commentBlock') {
        const fullLine = b.to === doc.line(b.endLine).to;
        pushReplace(b.from, b.to, Decoration.replace({ widget: new CommentWidget(fullLine, b.from), block: fullLine }));
      }
    } else {
      for (let ln = b.startLine; ln <= b.endLine; ln += 1) {
        const lineFrom = doc.line(ln).from;
        if (b.type === 'code') {
          pushLine(lineFrom, ln === b.startLine || ln === b.endLine ? decoFenceLine : decoCodeLine);
        } else if (b.type === 'mathBlock') {
          pushLine(lineFrom, decoMathSource);
        } else if (b.type === 'table') {
          pushLine(lineFrom, decoTableSource);
        } else if (b.type === 'callout') {
          pushLine(lineFrom, decoCalloutSource);
        } else if (b.type === 'commentBlock') {
          pushLine(lineFrom, decoCommentSource);
        }
      }
    }
  }

  // Single-line blocks
  for (const l of parsed.lines) {
    const onLine = activeLines.has(l.line);
    if (l.type === 'heading') {
      pushLine(l.from, decoHeadingLines[l.level - 1]);
      if (onLine) pushMark(l.from, l.markerTo, decoSyntax);
      else pushReplace(l.from, l.markerTo, decoHidden);
    } else if (l.type === 'hr') {
      if (onLine) pushMark(l.from, l.to, decoSyntax);
      else pushReplace(l.from, l.to, Decoration.replace({ widget: new HrWidget(l.from) }));
    } else if (l.type === 'blockquote') {
      pushLine(l.from, decoQuoteLine);
      if (onLine) pushMark(l.markerFrom, l.markerTo, decoSyntax);
      else pushReplace(l.markerFrom, l.markerTo, decoHidden);
    } else if (l.type === 'task') {
      const touchPrefix = rangesOverlap(ranges, l.indentEnd, l.prefixTo);
      if (touchPrefix) {
        pushMark(l.indentEnd, l.prefixTo, decoSyntax);
      } else {
        pushReplace(
          l.indentEnd,
          l.prefixTo,
          Decoration.replace({ widget: new CheckboxWidget(l.checked, l.bracketFrom, l.bracketTo, editable) }),
        );
      }
      if (l.checked) pushMark(l.prefixTo, l.to, decoTaskDone);
    } else if (l.type === 'bullet') {
      const touchPrefix = rangesOverlap(ranges, l.markerFrom, l.markerTo);
      if (touchPrefix) pushMark(l.markerFrom, l.markerTo, decoSyntax);
      else pushReplace(l.markerFrom, l.markerTo, Decoration.replace({ widget: new BulletWidget() }));
    } else if (l.type === 'ordered') {
      pushMark(l.markerFrom, l.markerTo, decoSyntax);
    }
  }

  // Inline tokens
  for (const tok of parsed.inlines) {
    const active = rangesOverlap(ranges, tok.from, tok.to);
    if (tok.type === 'inlineCode') {
      pushMark(tok.openTo, tok.closeFrom, decoCode);
      if (active) {
        pushMark(tok.from, tok.openTo, decoSyntax);
        pushMark(tok.closeFrom, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.openTo, decoHidden);
        pushReplace(tok.closeFrom, tok.to, decoHidden);
      }
    } else if (tok.type === 'boldItalic' || tok.type === 'bold' || tok.type === 'italic' || tok.type === 'strike' || tok.type === 'highlight') {
      const markDeco =
        tok.type === 'boldItalic' ? decoBoldItalic
          : tok.type === 'bold' ? decoBold
            : tok.type === 'italic' ? decoItalic
              : tok.type === 'strike' ? decoStrike : decoMark;
      pushMark(tok.openTo, tok.closeFrom, markDeco);
      if (active) {
        pushMark(tok.from, tok.openTo, decoSyntax);
        pushMark(tok.closeFrom, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.openTo, decoHidden);
        pushReplace(tok.closeFrom, tok.to, decoHidden);
      }
    } else if (tok.type === 'inlineMath') {
      if (active) {
        pushMark(tok.from, tok.from + 1, decoSyntax);
        pushMark(tok.to - 1, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.to, Decoration.replace({ widget: new MathWidget(tok.tex, false, tok.from) }));
      }
    } else if (tok.type === 'image') {
      if (active) {
        pushMark(tok.from, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.to, Decoration.replace({ widget: new ImageWidget(tok.alt, tok.url, tok.width, tok.from) }));
      }
    } else if (tok.type === 'link') {
      pushMark(
        tok.openBracketTo,
        tok.closeBracketFrom,
        Decoration.mark({
          class: 'dci-lp-link',
          attributes: { 'data-href': tok.url, title: `${tok.url} (Ctrl/Cmd+Click)` },
        }),
      );
      if (active) {
        pushMark(tok.from, tok.openBracketTo, decoSyntax);
        pushMark(tok.closeBracketFrom, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.openBracketTo, decoHidden);
        pushReplace(tok.closeBracketFrom, tok.to, decoHidden);
      }
    } else if (tok.type === 'wire') {
      pushMark(tok.labelFrom, tok.labelTo, decoWire);
      if (active) {
        pushMark(tok.from, tok.labelFrom, decoSyntax);
        pushMark(tok.labelTo, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.labelFrom, decoHidden);
        pushReplace(tok.labelTo, tok.to, decoHidden);
      }
    } else if (tok.type === 'wikilink') {
      if (active) {
        pushMark(tok.from, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.to, Decoration.replace({ widget: new WikilinkWidget(tok.target, tok.display, tok.embed, tok.from) }));
      }
    } else if (tok.type === 'commentInline') {
      if (active) {
        pushMark(tok.from, tok.to, decoSyntax);
      } else {
        pushReplace(tok.from, tok.to, Decoration.replace({ widget: new CommentWidget(false, tok.from) }));
      }
    }
  }

  if (state.facet(liveLigFacet)) {
    for (const lig of parsed.ligatures) {
      if (rangesOverlap(ranges, lig.from, lig.to)) continue;
      if (replaceSpans.some(([s, e]) => lig.from < e && lig.to > s)) continue;
      pushMark(lig.from, lig.to, decoLigature);
    }
  }

  // Sort deterministically & enforce disjoint replace ranges so CM6 RangeSet never throws.
  raw.sort((a, b) => a.from - b.from || a.to - b.to);
  const finalRanges: Array<Range<Decoration>> = [];
  let lastReplaceTo = -1;
  for (const item of raw) {
    if (item.replace) {
      if (item.from < lastReplaceTo) continue;
      lastReplaceTo = item.to;
    }
    finalRanges.push(item.deco.range(item.from, item.to));
  }
  return Decoration.set(finalRanges, true);
}

interface LivePreviewState {
  parsed: ParsedDoc;
  sig: string;
  editable: boolean;
  mono: boolean;
  lig: boolean;
  decorations: DecorationSet;
}

const livePreviewField = StateField.define<LivePreviewState>({
  create(state) {
    const parsed = parseLiveMarkdown(state.doc);
    const mono = state.facet(liveMonoFacet);
    const lig = state.facet(liveLigFacet);
    return {
      parsed,
      sig: selectionSignature(state.doc, parsed, state.selection.ranges, lig),
      editable: isEditorEditable(state),
      mono,
      lig,
      decorations: buildDecorations(state, parsed),
    };
  },
  update(prev, tr) {
    const editable = isEditorEditable(tr.state);
    const mono = tr.state.facet(liveMonoFacet);
    const lig = tr.state.facet(liveLigFacet);
    if (!tr.docChanged && !tr.selection && editable === prev.editable && mono === prev.mono && lig === prev.lig) return prev;
    const parsed = tr.docChanged ? parseLiveMarkdown(tr.state.doc) : prev.parsed;
    const sig = selectionSignature(tr.state.doc, parsed, tr.state.selection.ranges, lig);
    if (!tr.docChanged && sig === prev.sig && editable === prev.editable && mono === prev.mono && lig === prev.lig) return prev;
    return { parsed, sig, editable, mono, lig, decorations: buildDecorations(tr.state, parsed) };
  },
  provide: (f) => EditorView.decorations.from(f, (s) => s.decorations),
});

export interface LivePreviewOptions {
  previewMono?: boolean;
  ligatures?: boolean;
  markdownMono?: boolean;
}

export function livePreviewExtension(options: LivePreviewOptions = {}): Extension {
  const mono = options.previewMono ?? options.markdownMono ?? false;
  const lig = options.ligatures ?? options.markdownMono ?? false;
  const cls = ['dci-live-preview', ...(mono ? ['dci-live-mono'] : []), ...(lig ? ['dci-live-lig'] : [])].join(' ');
  return [
    liveMonoFacet.of(mono),
    liveLigFacet.of(lig),
    EditorView.editorAttributes.of({ class: cls }),
    livePreviewField,
    EditorView.domEventHandlers({
      click(event) {
        const target = event.target instanceof Element ? event.target : null;
        const linkEl = target?.closest('.dci-lp-link');
        if (linkEl && (event.ctrlKey || event.metaKey)) {
          const href = linkEl.getAttribute('data-href') ?? '';
          if (isSafeHref(href)) {
            event.preventDefault();
            window.open(href, '_blank', 'noopener,noreferrer');
            return true;
          }
        }
        return false;
      },
    }),
  ];
}

// Re-export t to ensure i18n keys stay bundled/referenced cleanly
export const livePreviewEmptyLabel = (): string => t('preview.empty');

// ---- ShadowRoot-scoped Live Preview Styles ----

export const livePreviewStyles = `
${markdownStyles}
${heavyMarkdownStyles}
.cm-editor.dci-live-preview.dci-live-lig .dci-lp-lig {
  font-variant-ligatures: normal;
  font-feature-settings: 'calt' 1, 'liga' 1;
}
.cm-editor.dci-live-preview .cm-line.dci-lp-h1 { font-size: 1.45em; font-weight: 700; line-height: 1.35; padding-top: 4px; padding-bottom: 2px; }
.cm-editor.dci-live-preview .cm-line.dci-lp-h2 { font-size: 1.28em; font-weight: 700; line-height: 1.4; padding-top: 3px; padding-bottom: 1px; }
.cm-editor.dci-live-preview .cm-line.dci-lp-h3 { font-size: 1.14em; font-weight: 600; line-height: 1.45; }
.cm-editor.dci-live-preview .cm-line.dci-lp-h4 { font-size: 1.05em; font-weight: 600; line-height: 1.5; }
.cm-editor.dci-live-preview .cm-line.dci-lp-h5 { font-size: 0.98em; font-weight: 600; opacity: 0.92; }
.cm-editor.dci-live-preview .cm-line.dci-lp-h6 { font-size: 0.94em; font-weight: 600; opacity: 0.82; }
.cm-editor.dci-live-preview .cm-line.dci-lp-quote-line {
  border-left: 3px solid color-mix(in srgb, currentColor 24%, transparent);
  padding-left: 12px;
  color: var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 82%, transparent));
}
.cm-editor.dci-live-preview .cm-line.dci-lp-code-line {
  background: var(--dsw-alias-markdown-code-block, color-mix(in srgb, currentColor 6%, transparent));
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
}
.cm-editor.dci-live-preview .cm-line.dci-lp-fence-line {
  color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 52%, transparent));
  font-size: 0.9em;
}
.cm-editor.dci-live-preview .cm-line.dci-lp-math-source,
.cm-editor.dci-live-preview .cm-line.dci-lp-table-source,
.cm-editor.dci-live-preview .cm-line.dci-lp-callout-source,
.cm-editor.dci-live-preview .cm-line.dci-lp-comment-source {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 5%, transparent);
}
.cm-editor.dci-live-preview .dci-lp-syntax {
  color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 42%, transparent));
}
.cm-editor.dci-live-preview .dci-lp-bold-italic { font-weight: 700; font-style: italic; }
.cm-editor.dci-live-preview .dci-lp-bold { font-weight: 700; }
.cm-editor.dci-live-preview .dci-lp-italic { font-style: italic; }
.cm-editor.dci-live-preview .dci-lp-strike { text-decoration: line-through; opacity: 0.72; }
.cm-editor.dci-live-preview .dci-lp-mark {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d9a400) 34%, transparent);
  border-radius: 3px; padding: 0 2px;
}
.cm-editor.dci-live-preview .dci-lp-code {
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  background: color-mix(in srgb, currentColor 9%, transparent);
  border-radius: 4px; padding: 1px 4px; font-size: 0.92em;
}
.cm-editor.dci-live-preview .dci-lp-link {
  color: var(--dsw-alias-link, #4c8dff);
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--dsw-alias-link, #4c8dff) 45%, transparent);
  text-underline-offset: 2px;
  cursor: pointer;
}
.cm-editor.dci-live-preview .dci-lp-wire {
  color: var(--dsw-alias-state-business-primary, #4c8dff);
  font-weight: 500;
}
.cm-editor.dci-live-preview .dci-lp-wikilink {
  display: inline; padding: 0 4px; font-weight: 500;
  color: var(--dsw-alias-state-business-primary, #4c8dff);
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 32%, transparent);
  border-radius: var(--dsw-radius-sm, 6px);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 10%, transparent);
  cursor: text;
}
.cm-editor.dci-live-preview .dci-lp-embed {
  display: inline; padding: 0 4px;
  font-family: var(--ds-font-family-code, monospace); font-size: 0.9em;
  color: var(--dsw-alias-label-tertiary, currentColor);
  background: color-mix(in srgb, currentColor 8%, transparent);
  border-radius: var(--dsw-radius-sm, 6px);
  cursor: text;
}
.cm-editor.dci-live-preview .dci-lp-checkbox-wrap {
  display: inline-flex; align-items: center; vertical-align: middle; margin-right: 6px;
}
.cm-editor.dci-live-preview .dci-lp-checkbox {
  width: 14px; height: 14px; margin: 0; cursor: pointer;
  accent-color: var(--dsw-alias-state-business-primary, currentColor);
}
.cm-editor.dci-live-preview .dci-lp-checkbox:disabled {
  cursor: default; opacity: 0.6;
}
.cm-editor.dci-live-preview .dci-lp-task-done {
  text-decoration: line-through;
  opacity: 0.58;
}
.cm-editor.dci-live-preview .dci-lp-bullet {
  display: inline-block; width: 1.1em; text-align: center;
  color: var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 65%, transparent));
  font-weight: 700; user-select: none;
}
.cm-editor.dci-live-preview .dci-lp-hr {
  height: 1px; margin: 10px 4px;
  border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  cursor: pointer;
}
.cm-editor.dci-live-preview .dci-lp-comment-pill {
  display: inline-block; padding: 0 4px; border-radius: 4px; font-size: 0.85em;
  color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 45%, transparent));
  background: color-mix(in srgb, currentColor 6%, transparent);
  cursor: pointer; user-select: none;
}
.cm-editor.dci-live-preview .dci-lp-comment-pill.dci-lp-comment-block {
  margin: 2px 8px; width: fit-content;
}
.cm-editor.dci-live-preview .dci-lp-img-wrap {
  display: inline-block; max-width: 100%; vertical-align: middle; margin: 4px 0;
}
.cm-editor.dci-live-preview .dci-lp-img {
  max-width: 100%; max-height: 240px; border-radius: 8px; object-fit: contain; cursor: pointer;
  border: 0.5px solid var(--dsw-alias-border-l1, color-mix(in srgb, currentColor 12%, transparent));
}
.cm-editor.dci-live-preview .dci-lp-inline-math {
  display: inline-block; vertical-align: baseline; padding: 0 2px; cursor: text;
}
.cm-editor.dci-live-preview .dci-lp-block {
  margin: 4px 8px;
  border-radius: 8px;
  cursor: text;
  white-space: normal;
  word-break: normal;
  overflow-wrap: normal;
  line-height: 1.6;
  font-variant-ligatures: normal;
  font-feature-settings: normal;
}
.cm-editor.dci-live-preview.dci-live-mono .dci-lp-block[data-lp-kind='table'],
.cm-editor.dci-live-preview.dci-live-mono .dci-lp-block[data-lp-kind='callout'] {
  font-family: var(--dci-font-family, 'JetBrains Mono', var(--ds-font-family-code, ui-monospace, monospace));
}
.cm-editor.dci-live-preview.dci-live-lig .dci-lp-block[data-lp-kind='table'],
.cm-editor.dci-live-preview.dci-live-lig .dci-lp-block[data-lp-kind='callout'] {
  font-variant-ligatures: normal;
  font-feature-settings: 'calt' 1, 'liga' 1;
}
.cm-editor.dci-live-preview:not(.dci-live-lig) .dci-lp-block[data-lp-kind='table'],
.cm-editor.dci-live-preview:not(.dci-live-lig) .dci-lp-block[data-lp-kind='callout'] {
  font-variant-ligatures: none;
  font-feature-settings: 'liga' 0, 'calt' 0, 'clig' 0, 'dlig' 0, 'hlig' 0;
}
.cm-editor.dci-live-preview .dci-lp-block table { border-collapse: collapse; margin: 0.4em 0; }
.cm-editor.dci-live-preview .dci-lp-block th,
.cm-editor.dci-live-preview .dci-lp-block td { border: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding: 4px 9px; }
.cm-editor.dci-live-preview .dci-lp-block th { background: color-mix(in srgb, currentColor 5%, transparent); font-weight: 600; }
.cm-editor.dci-live-preview .dci-lp-block p { margin: 0.35em 0; }
.cm-editor.dci-live-preview .dci-lp-block p:first-child { margin-top: 0; }
.cm-editor.dci-live-preview .dci-lp-block p:last-child { margin-bottom: 0; }
.cm-editor.dci-live-preview .dci-lp-block .dci-md-codeblock,
.cm-editor.dci-live-preview .dci-lp-block .dci-md-callout,
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid { margin: 0; }
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='pending'] .dci-md-mermaid-pending,
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='rendering'] .dci-md-mermaid-pending {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px;
}
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='pending'] .dci-md-mermaid-badge,
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='rendering'] .dci-md-mermaid-badge {
  margin: 0;
  opacity: 0.72;
}
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='pending'] .dci-md-pre,
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='rendering'] .dci-md-pre {
  display: none;
}
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='rendered'] {
  display: block;
  text-align: center;
  padding: 6px 8px;
  border-color: transparent;
  background: transparent;
  overflow-x: auto;
  overflow-y: visible;
}
.cm-editor.dci-live-preview .dci-lp-block .dci-md-mermaid[data-dci-md-state='rendered'] svg {
  display: inline-block;
  width: 100%;
  max-width: 100%;
  height: auto;
  overflow: visible;
}
`;

export { escapeHtml };
