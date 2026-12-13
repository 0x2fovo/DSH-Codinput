/** 统一 Markdown 管线的 marked 扩展层：脚注、Obsidian 语法、callout、会话引用与 B5 原始 HTML 转义。 */
import type { MarkedExtension, RendererObject, RendererThis, Token, Tokens, TokenizerAndRendererExtension, TokenizerThis } from 'marked';
import { escapeHtml, isHttpImageUrl, isSafeHref } from './sanitize';

export interface FootnoteDefinition { id: string; number: number; body: string }
export interface ExtractedFootnotes { text: string; definitions: FootnoteDefinition[] }
export interface FootnoteRenderState { prefix: string; numbers: Map<string, number>; shownRefs: Map<number, number> }

let footnoteState: FootnoteRenderState | null = null;
export const beginFootnoteRender = (state: FootnoteRenderState): void => { footnoteState = state; };
export const endFootnoteRender = (): void => { footnoteState = null; };
export function buildFootnotesHtml(definitions: readonly FootnoteDefinition[], renderBlock: (md: string) => string): string {
  if (!definitions.length) return '';
  const p = footnoteState?.prefix ?? '';
  const items = definitions.map((d) =>
    `<li id="${p}fn-${d.number}" class="dci-md-fnitem"><span class="dci-md-fnnum">${d.number}.</span>` +
    `${renderBlock(d.body)}<a class="dci-md-fnback" href="#${p}fnref-${d.number}" data-dci-fn="back" title="↩">↩</a></li>`,
  );
  return `<section class="dci-md-footnotes" data-dci-footnotes="true"><ol class="dci-md-fnlist">${items.join('')}</ol></section>\n`;
}
interface FenceState { ch: string; len: number }
function stepFence(line: string, fence: FenceState | null): { fence: FenceState | null; inFence: boolean } {
  if (fence) {
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line);
    return { fence: close && close[1][0] === fence.ch && close[1].length >= fence.len ? null : fence, inFence: true };
  }
  const open = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/u.exec(line);
  return open ? { fence: { ch: open[1][0], len: open[1].length }, inFence: true } : { fence: null, inFence: false };
}
function collectFootnoteRefs(text: string): string[] {
  const seen = new Set<string>();
  let fence: FenceState | null = null;
  for (const line of text.split('\n')) {
    const next = stepFence(line, fence);
    fence = next.fence;
    if (next.inFence) continue;
    const masked = line
      .replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/gu, (m) => ' '.repeat(m.length))
      .replace(/%%[^\n]*?%%/gu, (m) => ' '.repeat(m.length));
    for (const m of masked.matchAll(/\[\^([^\]\s]+)\]/gu)) seen.add(m[1]);
  }
  return [...seen];
}

export function extractFootnotes(source: string): ExtractedFootnotes {
  const normalized = source.replace(/\r\n?/gu, '\n');
  if (!normalized.includes('[^')) return { text: normalized, definitions: [] };
  const kept: string[] = [];
  const rawDefs = new Map<string, string>();
  let current: { id: string; lines: string[] } | null = null;
  let pendingBlanks: string[] = [];
  let fence: FenceState | null = null;
  const finishDef = (): void => {
    if (!current) return;
    rawDefs.set(current.id, current.lines.join('\n').replace(/[\s\u00a0]+$/u, ''));
    current = null;
    kept.push(...pendingBlanks);
    pendingBlanks = [];
  };
  for (const line of normalized.split('\n')) {
    if (fence) { kept.push(line); fence = stepFence(line, fence).fence; continue; }
    if (current) {
      if (!line.trim()) { pendingBlanks.push(line); continue; }
      if (/^(?: {2,}|\t)/u.test(line)) {
        current.lines.push(...pendingBlanks, line.replace(/^(?: {1,4}|\t)/u, ''));
        pendingBlanks = [];
        continue;
      }
      finishDef();
    }
    const next = stepFence(line, null);
    if (next.inFence) { fence = next.fence; kept.push(line); continue; }
    const def = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/u.exec(line);
    if (def) current = { id: def[1], lines: [def[2]] };
    else kept.push(line);
  }
  finishDef();
  if (!rawDefs.size) return { text: normalized, definitions: [] };
  const text = kept.join('\n');
  const definitions: FootnoteDefinition[] = [];
  for (const id of collectFootnoteRefs(text)) {
    const body = rawDefs.get(id);
    if (body !== undefined) definitions.push({ id, number: definitions.length + 1, body });
  }
  return { text, definitions };
}

const startAt = (needle: string) => (src: string): number | undefined => {
  const i = src.indexOf(needle);
  return i < 0 ? undefined : i;
};
const regexInlineExt = (
  name: string, needle: string, re: RegExp, render: (m: RegExpExecArray) => string, valid?: (m: RegExpExecArray) => boolean,
): TokenizerAndRendererExtension => ({
  name, level: 'inline', start: startAt(needle),
  tokenizer(src: string): Tokens.Generic | undefined {
    const m = re.exec(src);
    return m && (!valid || valid(m)) ? { type: name, raw: m[0], match: m } : undefined;
  },
  renderer: (token: Tokens.Generic) => render(token['match'] as RegExpExecArray),
});
interface FootnoteRefToken extends Tokens.Generic { type: 'dciFootnoteRef'; number: number; refIndex: number }
interface HighlightToken extends Tokens.Generic { type: 'dciHighlight'; tokens: Token[] }
interface CalloutMeta { label: string; family: 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'gray'; icon: string }
interface CalloutToken extends Tokens.Generic { type: 'dciCallout'; kind: string; fold: string; titleTokens: Token[]; tokens: Token[] }
const CALLOUT_KINDS: Record<string, CalloutMeta> = Object.create(null) as Record<string, CalloutMeta>;
for (const [family, icon, pairs] of [
  ['blue', 'pencil', 'note:Note'], ['blue', 'list', 'abstract:Abstract summary:Summary tldr:TL;DR'],
  ['blue', 'info', 'info:Info'], ['blue', 'check-square', 'todo:Todo'],
  ['green', 'bulb', 'tip:Tip hint:Hint'], ['green', 'check-circle', 'success:Success check:Check done:Done'],
  ['amber', 'flame', 'important:Important'], ['amber', 'alert-triangle', 'warning:Warning caution:Caution attention:Attention'],
  ['red', 'x-octagon', 'danger:Danger error:Error failure:Failure fail:Fail missing:Missing bug:Bug'],
  ['purple', 'help-circle', 'question:Question help:Help faq:FAQ'], ['purple', 'list', 'example:Example'],
  ['gray', 'quote', 'quote:Quote cite:Cite'],
] as const) {
  for (const pair of pairs.split(' ')) {
    const [kind, label] = pair.split(':');
    CALLOUT_KINDS[kind] = { label, family, icon };
  }
}
const CALLOUT_HEAD = /^ {0,3}>[ \t]*\[!([a-zA-Z][a-zA-Z0-9_-]*)\]([+-]?)[ \t]*(.*)$/u;

export const coreRenderer: RendererObject = {
  html({ text }) {
    return escapeHtml(text);
  },
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens ?? []);
    const raw = typeof href === 'string' ? href.trim() : '';
    if (!isSafeHref(raw)) return text;
    const targetRel = isHttpImageUrl(raw) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${escapeHtml(raw)}"${title ? ` title="${escapeHtml(title)}"` : ''}${targetRel}>${text}</a>`;
  },
  image({ href, title, text }) {
    const rawHref = typeof href === 'string' ? href.trim() : '';
    const rawAlt = typeof text === 'string' ? text : '';
    const sized = /^(.*)\|(\d+)(?:x\d+)?$/u.exec(rawAlt.trim());
    const w = sized ? Number.parseInt(sized[2], 10) : 0;
    const hasW = Number.isSafeInteger(w) && w >= 1;
    const alt = (hasW ? (sized as RegExpExecArray)[1] : rawAlt).trim().replace(/\\([\\`*_{}[\]()#+\-.!|>~])/gu, '$1');
    if (!isHttpImageUrl(rawHref)) return escapeHtml(alt);
    return `<img src="${escapeHtml(rawHref)}" alt="${escapeHtml(alt)}"${title ? ` title="${escapeHtml(title)}"` : ''}${hasW ? ` width="${w}"` : ''} loading="lazy" decoding="async">`;
  },
};

export const coreExtensions: TokenizerAndRendererExtension[] = [
  regexInlineExt('dshSessionWire', '@[', /^@\[([^\]\n]+)\]\(dsh-session:[^)\s]+\)/u, (m) => {
    const label = escapeHtml(m[1]);
    return `<span data-dci-wire="${label}">${label}</span>`;
  }),
  {
    name: 'dciFootnoteRef', level: 'inline', start: startAt('[^'),
    tokenizer(src: string): Tokens.Generic | undefined {
      const m = /^\[\^([^\]\s]+)\]/u.exec(src);
      const number = m && footnoteState ? footnoteState.numbers.get(m[1]) : undefined;
      if (!m || !footnoteState || number === undefined) return undefined;
      const refIndex = (footnoteState.shownRefs.get(number) ?? 0) + 1;
      footnoteState.shownRefs.set(number, refIndex);
      return { type: 'dciFootnoteRef', raw: m[0], number, refIndex } as FootnoteRefToken;
    },
    renderer(token: Tokens.Generic): string {
      const { number, refIndex } = token as FootnoteRefToken;
      const p = footnoteState?.prefix ?? '';
      const refId = refIndex === 1 ? `${p}fnref-${number}` : `${p}fnref-${number}-${refIndex}`;
      return `<sup class="dci-md-fnref"><a href="#${p}fn-${number}" id="${refId}" data-dci-fn="ref">${number}</a></sup>`;
    },
  },
  {
    name: 'dciHighlight', level: 'inline', start: startAt('=='), childTokens: ['tokens'],
    tokenizer(this: TokenizerThis, src: string): Tokens.Generic | undefined {
      const m = /^==(?=\S)([^\n]*?\S)==/u.exec(src);
      return m ? ({ type: 'dciHighlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1], []) } as HighlightToken) : undefined;
    },
    renderer(this: RendererThis, token: Tokens.Generic): string {
      return `<mark class="dci-md-mark">${this.parser.parseInline((token as HighlightToken).tokens ?? [])}</mark>`;
    },
  },
  regexInlineExt('dciCommentInline', '%%', /^%%[^\n]*?%%/u, () => ''),
  {
    name: 'dciCommentBlock', level: 'block', start: (src) => /^ {0,3}%%/mu.exec(src)?.index,
    tokenizer(src: string): Tokens.Generic | undefined {
      const open = /^ {0,3}%%/u.exec(src);
      const nl = open ? src.indexOf('\n') : -1;
      if (!open || nl < 0 || src.slice(open[0].length, nl).includes('%%')) return undefined;
      const closeAt = src.indexOf('%%', nl + 1);
      if (closeAt < 0) return undefined;
      const trailing = /^[ \t]*(?:\n|$)/u.exec(src.slice(closeAt + 2));
      return { type: 'dciCommentBlock', raw: src.slice(0, closeAt + 2 + (trailing ? trailing[0].length : 0)) };
    },
    renderer: () => '',
  },
  regexInlineExt('dciWikilink', '[[', /^\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/u, (m) => {
    const target = m[1].trim();
    return `<button type="button" class="dci-md-wikilink" data-dci-wikilink="${escapeHtml(target)}" title="${escapeHtml(`[[${target}]]`)}">${escapeHtml((m[2] ?? '').trim() || target)}</button>`;
  }, (m) => m[1].trim() !== ''),
  regexInlineExt('dciEmbed', '![[', /^!\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/u, (m) => {
    const target = m[1].trim();
    return `<span class="dci-md-embed" title="${escapeHtml(target)}">${escapeHtml((m[2] ?? '').trim() || target)}</span>`;
  }, (m) => m[1].trim() !== ''),
  {
    name: 'dciCallout', level: 'block', childTokens: ['tokens', 'titleTokens'],
    tokenizer(this: TokenizerThis, src: string): Tokens.Generic | undefined {
      const firstNl = src.indexOf('\n');
      const head = CALLOUT_HEAD.exec(firstNl < 0 ? src : src.slice(0, firstNl));
      if (!head) return undefined;
      const bodyLines: string[] = [];
      let end = firstNl < 0 ? src.length : firstNl + 1;
      for (let pos = end; firstNl >= 0 && pos < src.length; ) {
        const nl = src.indexOf('\n', pos);
        const line = nl < 0 ? src.slice(pos) : src.slice(pos, nl);
        if (!/^ {0,3}>/u.test(line)) break;
        bodyLines.push(line.replace(/^ {0,3}>[ \t]?/u, ''));
        end = nl < 0 ? src.length : nl + 1;
        if (nl < 0) break;
        pos = end;
      }
      const title = head[3].trim();
      const titleTokens = title ? this.lexer.inlineTokens(title, []) : [];
      const prevTop = this.lexer.state.top;
      this.lexer.state.top = true;
      let tokens: Token[];
      try { tokens = this.lexer.blockTokens(bodyLines.join('\n'), []); } finally { this.lexer.state.top = prevTop; }
      return { type: 'dciCallout', raw: src.slice(0, end), kind: head[1].toLowerCase(), fold: head[2], titleTokens, tokens } as CalloutToken;
    },
    renderer(this: RendererThis, token: Tokens.Generic): string {
      const c = token as CalloutToken;
      const meta = CALLOUT_KINDS[c.kind] ?? { label: c.kind ? c.kind[0].toUpperCase() + c.kind.slice(1) : 'Note', family: 'blue' as const, icon: 'info' };
      const labelHtml = (c.titleTokens?.length ? this.parser.parseInline(c.titleTokens) : '') || escapeHtml(meta.label);
      const body = this.parser.parse(c.tokens ?? []);
      const head = `<span class="dci-md-callout-icon" data-icon="${meta.icon}"></span><span class="dci-md-callout-label">${labelHtml}</span>`;
      const attrs = `class="dci-md-callout" data-callout="${escapeHtml(c.kind)}" data-family="${meta.family}"`;
      return c.fold === '-' || c.fold === '+'
        ? `<details ${attrs}${c.fold === '+' ? ' open' : ''}><summary class="dci-md-callout-head">${head}<span class="dci-md-callout-chevron"></span></summary><div class="dci-md-callout-body">${body}</div></details>\n`
        : `<div ${attrs}><div class="dci-md-callout-head">${head}</div><div class="dci-md-callout-body">${body}</div></div>\n`;
    },
  },
];

export const coreMarkedOptions: MarkedExtension = { gfm: true, breaks: true, extensions: coreExtensions, renderer: coreRenderer };
