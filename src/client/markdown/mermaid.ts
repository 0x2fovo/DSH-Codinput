/** Mermaid 图表：marked 占位、可见区懒渲染、DOMPurify SVG 净化与单实例全局主题跟随。 */
import { t } from '../i18n';
import { decodeBase64Utf8, encodeBase64Utf8, escapeHtml } from './heavy-shared';
import { sanitizeSvg } from './sanitize';

type MermaidApi = (typeof import('mermaid'))['default'];
type MermaidTheme = 'default' | 'dark';
interface Rgb { r: number; g: number; b: number }

export const renderMermaidBlock = (source: string): string =>
  `<div class="dci-md-mermaid" data-dci-md-mermaid="${encodeBase64Utf8(source)}" data-dci-md-state="pending">` +
  `<div class="dci-md-mermaid-pending"><div class="dci-md-mermaid-badge">mermaid</div>` +
  `<pre class="dci-md-pre"><code>${escapeHtml(source)}</code></pre></div></div>\n`;

let mermaidPromise: Promise<MermaidApi> | null = null;
let activeTheme: MermaidTheme | null = null;
let parseErrorSilenced = false;
let renderSeq = 0;
let queue: Promise<void> = Promise.resolve();
const MAX_WIDTH_CONFIG = Object.fromEntries(
  'flowchart sequence class state er gantt pie journey gitGraph mindmap timeline'.split(' ').map((k) => [k, { useMaxWidth: true }]),
);
interface CachedMermaidSvg { svg: string; id: string }
const SVG_CACHE_MAX = 32;
const svgCache = new Map<string, CachedMermaidSvg>();
const svgCacheKey = (theme: MermaidTheme, source: string): string => `${theme}\0${source}`;
function getCachedMermaidEntry(source: string, theme: MermaidTheme): CachedMermaidSvg | undefined {
  const key = svgCacheKey(theme, source);
  const hit = svgCache.get(key);
  if (hit !== undefined) {
    svgCache.delete(key);
    svgCache.set(key, hit);
  }
  return hit;
}
export function getCachedMermaidSvg(source: string, theme: MermaidTheme = detectHostTheme()): string | undefined {
  return getCachedMermaidEntry(source, theme)?.svg;
}
function putCachedMermaidSvg(theme: MermaidTheme, source: string, svg: string, id: string): void {
  const key = svgCacheKey(theme, source);
  svgCache.delete(key);
  svgCache.set(key, { svg, id });
  if (svgCache.size > SVG_CACHE_MAX) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
}
const enqueue = (task: () => Promise<void>): void => { queue = queue.then(task, task).catch(() => {}); };

async function ensureMermaid(theme: MermaidTheme): Promise<MermaidApi> {
  mermaidPromise ??= import('mermaid').then((m) => m.default).catch((err) => { mermaidPromise = null; throw err; });
  const api = await mermaidPromise;
  if (!parseErrorSilenced) {
    parseErrorSilenced = true;
    try { api.setParseErrorHandler?.(() => {}); } catch { /* ignore */ }
  }
  if (activeTheme !== theme) {
    api.initialize({
      startOnLoad: false, securityLevel: 'strict', theme, logLevel: 'fatal',
      fontFamily: 'inherit', htmlLabels: false, ...MAX_WIDTH_CONFIG,
    });
    activeTheme = theme;
  }
  return api;
}

export function parseCssColor(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/u.exec(text);
  if (hex) {
    const raw = hex[1];
    const full = raw.length <= 4 ? raw.slice(0, 3).split('').map((c) => c + c).join('') : raw.slice(0, 6);
    return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
  }
  const rgb = /^rgba?\(([^)]+)\)$/u.exec(text);
  const parts = rgb ? rgb[1].split(/[,/\s]+/u).filter(Boolean) : [];
  if (parts.length < 3) return null;
  const ch = parts.slice(0, 3).map((part) => {
    const num = Number.parseFloat(part);
    return Number.isFinite(num) ? Math.max(0, Math.min(255, part.endsWith('%') ? (num / 100) * 255 : num)) : NaN;
  });
  return ch.every(Number.isFinite) ? { r: ch[0], g: ch[1], b: ch[2] } : null;
}

const linCh = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export function detectHostTheme(): MermaidTheme {
  if (typeof document === 'undefined') return 'default';
  const root = document.documentElement;
  const body = document.body;
  if (body?.hasAttribute?.('data-ds-dark-theme')) return 'dark';
  for (const el of [body, root]) {
    if (!el) continue;
    const attr = el.getAttribute?.('data-theme') ?? el.getAttribute?.('data-dsw-theme') ?? el.getAttribute?.('data-color-scheme') ?? '';
    if (/dark/iu.test(attr)) return 'dark';
    if (/light/iu.test(attr)) return 'default';
    if (el.classList?.contains('dark') || el.classList?.contains('theme-dark')) return 'dark';
  }
  for (const el of [body, root]) {
    if (!el) continue;
    try {
      const c = parseCssColor(getComputedStyle(el).getPropertyValue('--dsw-alias-label-primary'));
      if (c) return 0.2126 * linCh(c.r) + 0.7152 * linCh(c.g) + 0.0722 * linCh(c.b) > 0.55 ? 'dark' : 'default';
    } catch { /* fallback */ }
  }
  try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default'; } catch { return 'default'; }
}

const errorMarkup = (source: string, error: unknown): string =>
  `<div class="dci-md-mermaid-error"><div class="dci-md-mermaid-error-head">${escapeHtml(t('md.mermaidError'))}</div>` +
  `<div class="dci-md-mermaid-error-msg">${escapeHtml(error instanceof Error ? error.message : String(error))}</div>` +
  `<pre class="dci-md-pre"><code>${escapeHtml(source)}</code></pre></div>`;

async function renderInto(element: HTMLElement, isCancelled: () => boolean, attempt = 0): Promise<void> {
  if (isCancelled() || !element.isConnected) return;
  const source = decodeBase64Utf8(element.getAttribute('data-dci-md-mermaid') ?? '');
  const id = `dci-md-mermaid-${(++renderSeq).toString(36)}`;
  try {
    if (!source.trim()) throw new Error('empty mermaid source');
    element.setAttribute('data-dci-md-state', 'rendering');
    const theme = detectHostTheme();
    const result = await (await ensureMermaid(theme)).render(id, source);
    if (isCancelled() || !element.isConnected) return;
    if (detectHostTheme() !== theme && attempt < 2) {
      element.setAttribute('data-dci-md-state', 'pending');
      enqueue(() => (isCancelled() ? Promise.resolve() : renderInto(element, isCancelled, attempt + 1)));
      return;
    }
    const svg = sanitizeSvg(result.svg ?? '');
    if (!svg) throw new Error('mermaid: empty svg');
    putCachedMermaidSvg(theme, source, svg, id);
    element.innerHTML = svg;
    element.setAttribute('data-dci-md-theme', theme);
    element.setAttribute('data-dci-md-state', 'rendered');
    try { result.bindFunctions?.(element); } catch { /* ignore */ }
  } catch (error) {
    if (isCancelled() || !element.isConnected) return;
    element.setAttribute('data-dci-md-state', 'error');
    element.innerHTML = errorMarkup(source, error);
  } finally {
    if (typeof document !== 'undefined') {
      for (const cid of [id, `d${id}`]) {
        const node = document.getElementById(cid);
        if (node?.parentElement === document.body) node.remove();
      }
    }
  }
}

const themeSyncCallbacks = new Map<HTMLElement, Set<() => void>>();
let themeObserver: MutationObserver | null = null;
let themeMedia: MediaQueryList | null = null;
let themeMediaHandler: (() => void) | null = null;
let themeTimer = 0;

function stopThemeWatcher(): void {
  if (themeTimer) window.clearTimeout(themeTimer);
  themeTimer = 0;
  themeObserver?.disconnect();
  themeObserver = null;
  if (themeMedia && themeMediaHandler) themeMedia.removeEventListener?.('change', themeMediaHandler);
  themeMedia = themeMediaHandler = null;
}
function scheduleThemeSync(): void {
  if (themeTimer) return;
  themeTimer = window.setTimeout(() => {
    themeTimer = 0;
    for (const [root, cbs] of themeSyncCallbacks) {
      if (!root.isConnected) themeSyncCallbacks.delete(root);
      else for (const cb of cbs) cb();
    }
    if (!themeSyncCallbacks.size) stopThemeWatcher();
  }, 16);
}
export function disposeMermaid(): void {
  themeSyncCallbacks.clear();
  stopThemeWatcher();
  svgCache.clear();
}
function retainThemeWatcher(root: HTMLElement, onThemeSync: () => void): () => void {
  const wasEmpty = themeSyncCallbacks.size === 0;
  let cbs = themeSyncCallbacks.get(root);
  if (!cbs) themeSyncCallbacks.set(root, (cbs = new Set()));
  cbs.add(onThemeSync);
  if (wasEmpty && typeof document !== 'undefined') {
    if (typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(scheduleThemeSync);
      themeObserver.observe(document.documentElement, {
        attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-dsw-theme', 'data-color-scheme'],
      });
    }
    try {
      themeMedia = matchMedia('(prefers-color-scheme: dark)');
      themeMediaHandler = () => scheduleThemeSync();
      themeMedia.addEventListener?.('change', themeMediaHandler);
    } catch { themeMedia = themeMediaHandler = null; }
  }
  return () => {
    const set = themeSyncCallbacks.get(root);
    set?.delete(onThemeSync);
    if (set?.size === 0) themeSyncCallbacks.delete(root);
    if (!themeSyncCallbacks.size) stopThemeWatcher();
  };
}
export function activateMermaid(root: HTMLElement): (() => void) | undefined {
  const nodes = root.querySelectorAll<HTMLElement>('[data-dci-md-mermaid]');
  if (!nodes.length) return undefined;
  let disposed = false;
  const deferredTimers = new Set<number>();
  const isCancelled = (): boolean => disposed;
  const hydrateCached = (el: HTMLElement, theme: MermaidTheme): boolean => {
    const source = decodeBase64Utf8(el.getAttribute('data-dci-md-mermaid') ?? '');
    const entry = source ? getCachedMermaidEntry(source, theme) : undefined;
    if (!entry) return false;
    const nextId = `dci-md-mermaid-${(++renderSeq).toString(36)}`;
    const html = entry.id && entry.svg.includes(entry.id)
      ? entry.svg.replace(new RegExp(`${entry.id}(?![0-9a-z])`, 'g'), nextId)
      : entry.svg;
    el.innerHTML = html;
    el.setAttribute('data-dci-md-theme', theme);
    el.setAttribute('data-dci-md-state', 'rendered');
    return true;
  };
  const renderNode = (el: HTMLElement): void => {
    if (disposed || el.getAttribute('data-dci-md-state') !== 'pending') return;
    if (hydrateCached(el, detectHostTheme())) return;
    enqueue(() => (disposed ? Promise.resolve() : renderInto(el, isCancelled)));
  };
  const currentTheme = detectHostTheme();
  const pendingNodes: HTMLElement[] = [];
  for (const node of nodes) {
    if (node.getAttribute('data-dci-md-state') === 'pending' && hydrateCached(node, currentTheme)) continue;
    pendingNodes.push(node);
  }
  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        observer?.unobserve(e.target);
        renderNode(e.target as HTMLElement);
      }
    }, { rootMargin: '320px 0px' });
    for (const node of pendingNodes) observer.observe(node);
  } else {
    for (const node of pendingNodes) {
      if (node.isConnected) {
        renderNode(node);
      } else {
        const tid = window.setTimeout(() => {
          deferredTimers.delete(tid);
          if (!disposed) renderNode(node);
        }, 0);
        deferredTimers.add(tid);
      }
    }
  }
  const release = retainThemeWatcher(root, () => {
    if (disposed) return;
    const nextTheme = detectHostTheme();
    for (const node of root.querySelectorAll<HTMLElement>('[data-dci-md-mermaid][data-dci-md-state="rendered"]')) {
      if (node.getAttribute('data-dci-md-theme') === nextTheme) continue;
      if (hydrateCached(node, nextTheme)) continue;
      node.setAttribute('data-dci-md-state', 'pending');
      if (observer) observer.observe(node);
      else renderNode(node);
    }
  });
  return () => {
    disposed = true;
    for (const tid of deferredTimers) window.clearTimeout(tid);
    deferredTimers.clear();
    observer?.disconnect();
    release();
  };
}
