/** Markdown 输出净化（DOMPurify 兜底，HTML 与 Mermaid SVG；B5 禁止内联 style 与通配 data-*）。 */
import * as DOMPurifyModule from 'dompurify';

const DOMPurify = ((DOMPurifyModule as unknown as { default?: unknown }).default ?? DOMPurifyModule) as unknown as {
  sanitize(html: string, options?: Record<string, unknown>): string;
  isSupported?: boolean;
};

const HTML_ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => HTML_ENTITIES[c] as string);

const BASE_TAGS = (
  'p br strong em del mark code pre blockquote ul ol li a img h1 h2 h3 h4 h5 h6 hr ' +
  'table thead tbody tr th td input span div section sup sub small button details summary'
).split(' ');
const BASE_ATTRS = (
  'href src alt title target rel type checked disabled start align colspan rowspan class id width height ' +
  'loading decoding open data-dci-wire data-callout data-family data-icon data-dci-wikilink data-dci-fn data-dci-footnotes'
).split(' ');
const ALLOWED_URI = /^(?:https?:\/\/|mailto:|#)/i;
const NON_URI_ATTRS = BASE_ATTRS.filter((a) => a !== 'href' && a !== 'src');

export const isSafeHref = (href: string): boolean => ALLOWED_URI.test(href.trim());
export const isHttpImageUrl = (url: string): boolean => /^https?:\/\//i.test(url.trim());
export interface SanitizeExtras { tags?: readonly string[]; attrs?: readonly string[] }

function buildOptions(extras?: SanitizeExtras): Record<string, unknown> {
  const extraData = (extras?.attrs ?? []).filter((a) => a.startsWith('data-'));
  return {
    ALLOWED_TAGS: [...new Set([...BASE_TAGS, ...(extras?.tags ?? [])])],
    ALLOWED_ATTR: [...new Set([...BASE_ATTRS, ...(extras?.attrs ?? [])])],
    ADD_URI_SAFE_ATTR: [...new Set([...NON_URI_ATTRS, ...extraData])],
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    ALLOW_DATA_ATTR: false,
    FORBID_ATTR: ['style'],
  };
}

const BASE_OPTIONS = buildOptions();
const extrasCache = new WeakMap<SanitizeExtras, Record<string, unknown>>();
const canPurify = (): boolean => typeof DOMPurify.sanitize === 'function' && DOMPurify.isSupported !== false;
export function sanitizeMarkdown(html: string, extras?: SanitizeExtras): string {
  if (!canPurify()) return `<p>${escapeHtml(html).replace(/\n/g, '<br>')}</p>`;
  let opts = BASE_OPTIONS;
  if (extras) {
    opts = extrasCache.get(extras) ?? buildOptions(extras);
    extrasCache.set(extras, opts);
  }
  return DOMPurify.sanitize(html, opts);
}
const SVG_OPTIONS: Record<string, unknown> = {
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ['script', 'foreignObject', 'image', 'feImage'],
  ALLOW_DATA_ATTR: false,
};
const SVG_UNSAFE_STYLE_ATTRS = new Set([
  'style', 'filter', 'clip-path', 'mask', 'fill', 'stroke', 'marker-start', 'marker-mid', 'marker-end',
]);
const SVG_UNSAFE_STYLE_VALUE = /@import|expression\s*\(|url\(\s*(?!['"]?#)/iu;

function sanitizeSvgCssText(css: string): string {
  const cleaned = css
    .replace(/@import[^;]*(?:;|$)/giu, '')
    .replace(/expression\s*\(/giu, '')
    .replace(/url\(\s*(?!['"]?#)[^)]*\)/giu, 'none');
  const out: string[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const brace = cleaned.indexOf('{', i);
    if (brace < 0) break;
    const prelude = cleaned.slice(i, brace).trim();
    let depth = 1;
    let j = brace + 1;
    while (j < cleaned.length && depth > 0) {
      if (cleaned[j] === '{') depth += 1;
      else if (cleaned[j] === '}') depth -= 1;
      j += 1;
    }
    if (depth !== 0) break;
    const body = cleaned.slice(brace + 1, j - 1);
    if (/^@(?:-\w+-)?keyframes\b/iu.test(prelude)) {
      out.push(`${prelude} {${body}}`);
    } else if (!prelude.startsWith('@')) {
      const scoped = prelude.split(',').map((s) => s.trim()).filter((s) => s.startsWith('#'));
      if (scoped.length > 0) out.push(`${scoped.join(', ')} {${body}}`);
    }
    i = j;
  }
  return out.join('\n');
}

export function sanitizeSvg(svg: string): string {
  if (!canPurify()) return '';
  try {
    const clean = DOMPurify.sanitize(svg, SVG_OPTIONS);
    if (!clean || typeof document === 'undefined' || typeof document.createElement !== 'function') return clean;
    const tpl = document.createElement('template');
    tpl.innerHTML = clean;
    for (const el of tpl.content.querySelectorAll('*')) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'style') {
        el.textContent = sanitizeSvgCssText(el.textContent ?? '');
        continue;
      }
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (name === 'href' || name === 'xlink:href' || name === 'src') {
          const ok = tag === 'use' ? attr.value.trim().startsWith('#') : isSafeHref(attr.value);
          if (!ok) el.removeAttribute(attr.name);
        } else if (SVG_UNSAFE_STYLE_ATTRS.has(name) && SVG_UNSAFE_STYLE_VALUE.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return tpl.innerHTML;
  } catch { return ''; }
}
