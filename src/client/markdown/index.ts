/** 统一 Markdown 渲染管线入口：同步渲染、扩展注册表、激活钩子与点击委派。 */
import { Marked, type MarkedExtension } from 'marked';
import { diagError } from '../diag';
import { copyTextToClipboard } from './heavy-shared';
import { escapeHtml, isHttpImageUrl, sanitizeMarkdown, type SanitizeExtras } from './sanitize';
import { beginFootnoteRender, buildFootnotesHtml, coreMarkedOptions, endFootnoteRender, extractFootnotes } from './extensions';
import { markdownStyles } from './styles';

export { copyTextToClipboard, markdownStyles };
export type MarkdownSurface = 'preview' | 'user-message';
export interface MarkdownRenderContext { surface: MarkdownSurface }
export interface RenderMarkdownOptions { surface?: MarkdownSurface }
export interface MarkdownImageTarget { src: string; alt: string }
export interface MarkdownClickHandlers { onImage?(image: MarkdownImageTarget): void; onWikilink?(target: string): void }
export interface MarkdownExtension {
  name: string;
  marked?: MarkedExtension;
  allowTags?: readonly string[];
  allowAttrs?: readonly string[];
  activate?: (root: HTMLElement, context: MarkdownRenderContext) => void | (() => void);
}

let extensions: MarkdownExtension[] = [];
let parser: Marked = new Marked(coreMarkedOptions);
let sanitizeExtras: SanitizeExtras | undefined;
let renderSeq = 0;

function rebuild(): void {
  const packs: MarkedExtension[] = [coreMarkedOptions];
  const tags: string[] = [];
  const attrs: string[] = [];
  for (const ext of extensions) {
    if (ext.marked) packs.push(ext.marked);
    if (ext.allowTags) tags.push(...ext.allowTags);
    if (ext.allowAttrs) attrs.push(...ext.allowAttrs);
  }
  parser = new Marked(...packs);
  sanitizeExtras = tags.length || attrs.length ? { tags, attrs } : undefined;
}

export function registerMarkdownExtension(extension: MarkdownExtension): () => void {
  if (!extension?.name || typeof extension.name !== 'string') {
    throw new Error('markdown: registerMarkdownExtension requires a non-empty name');
  }
  extensions = [...extensions.filter((item) => item.name !== extension.name), extension];
  rebuild();
  return () => {
    const next = extensions.filter((item) => item !== extension);
    if (next.length !== extensions.length) {
      extensions = next;
      rebuild();
    }
  };
}
function parseSync(markdown: string): string {
  const parsed = parser.parse(markdown, { async: false }) as unknown;
  if (typeof parsed !== 'string') throw new Error('markdown: async marked extensions are not supported by renderMarkdown()');
  return parsed;
}
export function renderMarkdown(text: string, _options: RenderMarkdownOptions = {}): string {
  const source = typeof text === 'string' ? text.replace(/\r\n?/gu, '\n') : '';
  if (!source.trim()) return '';
  try {
    const { text: body, definitions } = extractFootnotes(source);
    beginFootnoteRender({
      prefix: `dci-md-${++renderSeq}-`,
      numbers: new Map(definitions.map((d) => [d.id, d.number] as const)),
      shownRefs: new Map(),
    });
    const html = parseSync(body) + (definitions.length ? buildFootnotesHtml(definitions, parseSync) : '');
    return sanitizeMarkdown(html, sanitizeExtras);
  } catch (error) {
    diagError('markdown.render', error);
    const fallback = `<p>${escapeHtml(source).replace(/\n/gu, '<br>')}</p>`;
    try { return sanitizeMarkdown(fallback, sanitizeExtras); } catch { return fallback; }
  } finally { endFootnoteRender(); }
}
export function activateMarkdown(root: HTMLElement | null, surface: MarkdownSurface = 'preview'): () => void {
  if (!root || !extensions.length) return () => {};
  const ctx: MarkdownRenderContext = { surface };
  const cleanups: (() => void)[] = [];
  for (const ext of extensions) {
    if (typeof ext.activate !== 'function') continue;
    try {
      const off = ext.activate(root, ctx);
      if (typeof off === 'function') cleanups.push(off);
    } catch (error) { diagError('markdown.activate', error); }
  }
  return () => {
    for (const off of cleanups) { try { off(); } catch (error) { diagError('markdown.activate', error); } }
  };
}
const wikilinkTimers = new WeakMap<HTMLElement, number>();
export function handleMarkdownClick(
  event: { target: EventTarget | null; preventDefault?: () => void },
  handlers: MarkdownClickHandlers = {},
): boolean {
  const target = event.target instanceof Element ? event.target : null;
  const root = target?.closest('.dci-md') ?? null;
  if (!root || !target) return false;
  const img = target.closest('img');
  const imgSrc = img && root.contains(img) ? (img.getAttribute('src') ?? '') : '';
  if (img && imgSrc && isHttpImageUrl(imgSrc)) {
    event.preventDefault?.();
    handlers.onImage?.({ src: imgSrc, alt: img.getAttribute('alt') ?? '' });
    return true;
  }
  const el = target.closest('[data-dci-wikilink]');
  const value = el instanceof HTMLElement && root.contains(el) ? (el.getAttribute('data-dci-wikilink') ?? '') : '';
  if (!value || !(el instanceof HTMLElement)) return false;
  event.preventDefault?.();
  void copyTextToClipboard(value).then((ok) => {
    if (!ok || !el.isConnected) return;
    const prev = wikilinkTimers.get(el);
    if (prev !== undefined) window.clearTimeout(prev);
    el.dataset.dciCopied = 'true';
    wikilinkTimers.set(el, window.setTimeout(() => {
      wikilinkTimers.delete(el);
      if (el.isConnected) delete el.dataset.dciCopied;
    }, 900));
    handlers.onWikilink?.(value);
  });
  return true;
}
