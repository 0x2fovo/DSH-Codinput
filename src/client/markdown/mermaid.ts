/**
 * 扩展渲染：Mermaid 图表（异步渲染为 SVG；全内置、离线；仅内置 13 种常用图类型）。
 *
 * 契约分工：
 * - marked 侧（`renderMermaidBlock`）只产出占位 div：源码 base64 进
 *   `data-dci-md-mermaid`，内部先放一份「源码 + mermaid 标签」的可读降级内容；
 * - `activateMermaid`（基础渲染 `activateMarkdown` 调用，DOM 就绪后）：
 *   懒加载 mermaid → IntersectionObserver 可见时排队渲染 → `mermaid.render` →
 *   DOMPurify(SVG profile，经 `./sanitize`) 净化 → 替换 innerHTML。
 * - 主题跟随：全局单实例引用计数观察者 + 逐节点 `data-dci-md-theme` 记录。
 *   即使页面同时挂载多条含 Mermaid 的用户消息与预览面板，也只挂一个
 *   `MutationObserver` 和一个 `matchMedia` 监听，且切换浅/深色时每个节点按
 *   自身已渲染主题判定重绘，绝不因全局 `activeTheme` 先翻转而漏绘其它根。
 */

import { t } from '../i18n';
import { decodeBase64Utf8, encodeBase64Utf8, escapeHtml } from './heavy-shared';
import { sanitizeSvg } from './sanitize';

type MermaidModule = typeof import('mermaid');
type MermaidApi = MermaidModule['default'];
type MermaidRenderResult = Awaited<ReturnType<MermaidApi['render']>>;
type MermaidTheme = 'default' | 'dark';

/* ---------- marked 侧：占位元素 ---------- */

/** ```mermaid 代码块 → 占位容器（源码 base64 保存在属性里，等 activate 渲染）。 */
export function renderMermaidBlock(source: string): string {
  const encoded = encodeBase64Utf8(source);
  return [
    '<div class="dci-md-mermaid" data-dci-md-mermaid="',
    encoded,
    '" data-dci-md-state="pending">',
    '<div class="dci-md-mermaid-pending">',
    '<div class="dci-md-mermaid-badge">mermaid</div>',
    `<pre class="dci-md-pre"><code>${escapeHtml(source)}</code></pre>`,
    '</div>',
    '</div>\n',
  ].join('');
}

/* ---------- 懒加载 / 配置 ---------- */

let mermaidPromise: Promise<MermaidApi> | null = null;
let activeTheme: MermaidTheme | null = null;
let parseErrorSilenced = false;
let renderSeq = 0;
let queue: Promise<void> = Promise.resolve();

/** 首次需要时 import('mermaid')（esbuild 打包成单文件内的惰性模块初始化）。 */
function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
      .then((module) => module.default)
      .catch((error) => {
        mermaidPromise = null;
        throw error;
      });
  }
  return mermaidPromise;
}

/** 串行队列：mermaid 内部有执行队列，这里再串一层避免并发 render 互相踩临时容器。 */
function enqueue(task: () => Promise<void>): void {
  queue = queue.then(task, task).catch(() => {
    // 单个图表失败已在 renderInto 内回退，队列本身不因异常中断。
  });
}

function nextRenderId(): string {
  renderSeq += 1;
  return `dci-md-mermaid-${renderSeq.toString(36)}`;
}

/** 让 mermaid 的 parse 错误静默（错误由我们自己的回退块呈现，不污染 console）。 */
function silenceParseErrors(api: MermaidApi): void {
  if (parseErrorSilenced) return;
  parseErrorSilenced = true;
  try {
    api.setParseErrorHandler?.(() => {});
  } catch {
    // 旧版本没有该 API 时忽略。
  }
}

async function ensureMermaid(theme: MermaidTheme): Promise<MermaidApi> {
  const api = await loadMermaid();
  silenceParseErrors(api);
  if (activeTheme !== theme) {
    api.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme,
      logLevel: 'fatal',
      fontFamily: 'inherit',
      // mermaid 12 起 `flowchart.htmlLabels` 已废弃：必须用全局 htmlLabels:false
      // 才会输出 SVG `<text>` 标签（DOMPurify SVG 净化禁止 foreignObject）。
      htmlLabels: false,
      flowchart: { useMaxWidth: true },
      sequence: { useMaxWidth: true },
      class: { useMaxWidth: true },
      state: { useMaxWidth: true },
      er: { useMaxWidth: true },
      gantt: { useMaxWidth: true },
      pie: { useMaxWidth: true },
      journey: { useMaxWidth: true },
      gitGraph: { useMaxWidth: true },
      mindmap: { useMaxWidth: true },
      timeline: { useMaxWidth: true },
    });
    activeTheme = theme;
  }
  return api;
}

/* ---------- 主题检测 ---------- */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseCssColor(value: string): Rgb | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/u.exec(text);
  if (hex) {
    const raw = hex[1] as string;
    const full =
      raw.length === 3 || raw.length === 4
        ? raw
            .slice(0, 3)
            .split('')
            .map((char) => char + char)
            .join('')
        : raw.slice(0, 6);
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
    };
  }
  const rgb = /^rgba?\(([^)]+)\)$/u.exec(text);
  if (rgb) {
    const rawParts = (rgb[1] as string).split(/[,/\s]+/u).filter(Boolean);
    if (rawParts.length >= 3) {
      const channels = rawParts.slice(0, 3).map((part) => {
        const num = Number.parseFloat(part);
        if (!Number.isFinite(num)) return NaN;
        const scaled = part.endsWith('%') ? (num / 100) * 255 : num;
        return Math.max(0, Math.min(255, scaled));
      });
      if (channels.every((part) => Number.isFinite(part))) {
        return { r: channels[0] as number, g: channels[1] as number, b: channels[2] as number };
      }
    }
  }
  return null;
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * 宿主浅/深色判定（按可靠性降级）：
 * 1. `<html data-theme|data-dsw-theme|data-color-scheme>`；
 * 2. `<html class="dark|theme-dark">`；
 * 3. `--dsw-alias-label-primary` 的亮度（深色主题下正文色是浅色）；
 * 4. `prefers-color-scheme`。
 */
export function detectHostTheme(): MermaidTheme {
  if (typeof document === 'undefined') return 'default';
  const root = document.documentElement;
  const attr =
    root.getAttribute('data-theme') ??
    root.getAttribute('data-dsw-theme') ??
    root.getAttribute('data-color-scheme') ??
    '';
  if (/dark/iu.test(attr)) return 'dark';
  if (/light/iu.test(attr)) return 'default';
  if (root.classList.contains('dark') || root.classList.contains('theme-dark')) return 'dark';
  try {
    const probe = getComputedStyle(root).getPropertyValue('--dsw-alias-label-primary').trim();
    const color = probe === '' ? null : parseCssColor(probe);
    if (color) return relativeLuminance(color) > 0.55 ? 'dark' : 'default';
  } catch {
    // 取样式失败（离屏/测试环境）继续降级。
  }
  try {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default';
  } catch {
    return 'default';
  }
}

/* ---------- 渲染 ---------- */

function errorMarkup(source: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return [
    '<div class="dci-md-mermaid-error">',
    `<div class="dci-md-mermaid-error-head">${escapeHtml(t('md.mermaidError'))}</div>`,
    `<div class="dci-md-mermaid-error-msg">${escapeHtml(message)}</div>`,
    `<pre class="dci-md-pre"><code>${escapeHtml(source)}</code></pre>`,
    '</div>',
  ].join('');
}

/** mermaid.render 会在 body 里建临时容器；无论成败都清掉本轮 id 的残留节点。 */
function cleanupTempNodes(id: string): void {
  if (typeof document === 'undefined') return;
  for (const candidate of [id, `d${id}`]) {
    const node = document.getElementById(candidate);
    if (node && node.parentElement === document.body) node.remove();
  }
}

async function renderInto(element: HTMLElement, attempt = 0): Promise<void> {
  if (!element.isConnected) return;
  const source = decodeBase64Utf8(element.getAttribute('data-dci-md-mermaid') ?? '');
  if (source.trim() === '') {
    element.setAttribute('data-dci-md-state', 'error');
    element.innerHTML = errorMarkup(source, new Error('empty mermaid source'));
    return;
  }
  element.setAttribute('data-dci-md-state', 'rendering');
  const id = nextRenderId();
  try {
    const theme = detectHostTheme();
    const api = await ensureMermaid(theme);
    const result: MermaidRenderResult = await api.render(id, source);
    if (!element.isConnected) return;
    if (detectHostTheme() !== theme && attempt < 2) {
      element.setAttribute('data-dci-md-state', 'pending');
      enqueue(() => renderInto(element, attempt + 1));
      return;
    }
    const svg = sanitizeSvg(result.svg ?? '');
    if (svg === '') throw new Error('mermaid: empty svg');
    element.innerHTML = svg;
    element.setAttribute('data-dci-md-theme', theme);
    element.setAttribute('data-dci-md-state', 'rendered');
    try {
      result.bindFunctions?.(element);
    } catch {
      // 交互绑定失败不影响静态 SVG 展示。
    }
  } catch (error) {
    if (!element.isConnected) return;
    element.setAttribute('data-dci-md-state', 'error');
    element.innerHTML = errorMarkup(source, error);
  } finally {
    cleanupTempNodes(id);
  }
}

/* ---------- 全局单实例主题跟随（引用计数） ---------- */

const activeRoots = new Map<HTMLElement, number>();
const themeSyncCallbacks = new Map<HTMLElement, Set<() => void>>();
let themeObserver: MutationObserver | null = null;
let themeMedia: MediaQueryList | null = null;
let themeMediaHandler: (() => void) | null = null;
let themeTimer = 0;

function scheduleThemeSync(): void {
  if (themeTimer !== 0) return;
  // 等宿主把 theme 属性/class 全部落定再读 computed style；用 16ms setTimeout
  // 而不是 rAF，保证后台标签页/无头环境下主题切换不丢。
  themeTimer = window.setTimeout(() => {
    themeTimer = 0;
    if (activeRoots.size === 0) return;
    for (const [root] of activeRoots) {
      if (!root.isConnected) {
        activeRoots.delete(root);
        themeSyncCallbacks.delete(root);
        continue;
      }
      const callbacks = themeSyncCallbacks.get(root);
      if (!callbacks) continue;
      for (const cb of callbacks) cb();
    }
    if (activeRoots.size === 0) stopThemeWatcher();
  }, 16);
}

function stopThemeWatcher(): void {
  if (themeTimer !== 0) {
    window.clearTimeout(themeTimer);
    themeTimer = 0;
  }
  themeObserver?.disconnect();
  themeObserver = null;
  if (themeMedia && themeMediaHandler) {
    themeMedia.removeEventListener?.('change', themeMediaHandler);
  }
  themeMedia = null;
  themeMediaHandler = null;
}

/** 插件卸载 / heavy 扩展注销时释放 Mermaid 全局观察器与根集合。 */
export function disposeMermaid(): void {
  activeRoots.clear();
  themeSyncCallbacks.clear();
  stopThemeWatcher();
}

function retainThemeWatcher(root: HTMLElement, onThemeSync: () => void): () => void {
  const wasEmpty = activeRoots.size === 0;
  activeRoots.set(root, (activeRoots.get(root) ?? 0) + 1);
  let callbacks = themeSyncCallbacks.get(root);
  if (!callbacks) {
    callbacks = new Set();
    themeSyncCallbacks.set(root, callbacks);
  }
  callbacks.add(onThemeSync);
  if (wasEmpty && typeof document !== 'undefined') {
    if (typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(scheduleThemeSync);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme', 'data-dsw-theme', 'data-color-scheme'],
      });
    }
    try {
      themeMedia = matchMedia('(prefers-color-scheme: dark)');
      themeMediaHandler = () => scheduleThemeSync();
      themeMedia.addEventListener?.('change', themeMediaHandler);
    } catch {
      themeMedia = null;
      themeMediaHandler = null;
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const rootCallbacks = themeSyncCallbacks.get(root);
    if (rootCallbacks) {
      rootCallbacks.delete(onThemeSync);
      if (rootCallbacks.size === 0) themeSyncCallbacks.delete(root);
    }
    const count = activeRoots.get(root) ?? 0;
    if (count <= 1) activeRoots.delete(root);
    else activeRoots.set(root, count - 1);
    if (activeRoots.size === 0) stopThemeWatcher();
  };
}

/* ---------- 激活期入口 ---------- */

/**
 * innerHTML 落地后的 Mermaid 激活：可见时懒渲染 + 共享主题跟随。
 * 返回 cleanup（组件下次渲染/卸载时调用）：置 disposed、断开 observer 与主题引用。
 */
export function activateMermaid(root: HTMLElement): (() => void) | undefined {
  const nodes = root.querySelectorAll<HTMLElement>('[data-dci-md-mermaid]');
  if (nodes.length === 0) return undefined;
  let disposed = false;
  const renderNode = (element: HTMLElement): void => {
    if (disposed) return;
    if (element.getAttribute('data-dci-md-state') !== 'pending') return;
    enqueue(() => (disposed ? Promise.resolve() : renderInto(element)));
  };

  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer?.unobserve(entry.target);
          renderNode(entry.target as HTMLElement);
        }
      },
      // 提前 320px 开始渲染：滚动接近时 SVG 已就绪，减少可见的高度跳变。
      { rootMargin: '320px 0px' },
    );
    for (const node of nodes) observer.observe(node);
  } else {
    for (const node of nodes) renderNode(node);
  }

  const releaseThemeWatcher = retainThemeWatcher(root, () => {
    if (disposed) return;
    const nextTheme = detectHostTheme();
    for (const node of root.querySelectorAll<HTMLElement>('[data-dci-md-mermaid][data-dci-md-state="rendered"]')) {
      if (node.getAttribute('data-dci-md-theme') === nextTheme) continue;
      node.setAttribute('data-dci-md-state', 'pending');
      if (observer) observer.observe(node);
      else renderNode(node);
    }
  });
  return () => {
    disposed = true;
    observer?.disconnect();
    releaseThemeWatcher();
  };
}
