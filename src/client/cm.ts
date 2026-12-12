/** CodeMirror 6 集成：行号（可关）、当前行与行号高亮（常开）、软换行、撤销历史、Tab 缩进。 */

import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  dropCursor,
  placeholder as cmPlaceholder,
  EditorView,
  keymap,
} from '@codemirror/view';
import { Annotation, Compartment, EditorState, type Extension, type StateEffect, type Text } from '@codemirror/state';
import { loadPrefs, subscribePrefs } from './prefs';
import { dragHasFiles } from './attachments';
import { parseCssTransformPlane, parseTransformOrigin, unprojectFloat3dPoint } from './float3d';

/**
 * ShadowRoot 内样式：把 CodeMirror DOM 与宿主 160+ 样式表和 `:has()` 祖先链彻底隔离。
 *
 * 根因：DSH 宿主在 `.wSkVaW_scrollBody` / `[data-files-navigator-row]` / `html` 上挂有
 * 多条 `:has(...)` 规则，Light DOM 下 `.cm-content` 每次增删行都会触发整棵会话树重算样式
 * （2000 节点下每次按键 35ms+）。将编辑器与 `.dci-pos` 迁入 open ShadowRoot 后，
 * `:has()` 失效与 5900+ 宿主规则在阴影边界处截断，仅匹配 CodeMirror 自身 ~15 条规则，
 * 同时通过继承保留全部 `--dsw-*` / `--dsh-*` 主题与滚动条变量。
 */
const EDITOR_SHADOW_CSS = `
:host {
  display: flex;
  flex-direction: column;
  position: relative;
  min-height: 0;
  box-sizing: border-box;
}
.dci-cm-mount {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.dci-pos {
  position: absolute;
  right: 10px;
  bottom: 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-caption, currentColor);
  opacity: 0.75;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
  z-index: 3;
  contain: layout style;
}
@supports not selector(::-webkit-scrollbar) {
  .cm-scroller {
    scrollbar-width: thin;
    scrollbar-color: var(--dsh-scrollbar-thumb, color-mix(in srgb, currentColor 18%, transparent)) transparent;
  }
}
::-webkit-scrollbar {
  width: var(--dsh-scrollbar-width, 5px);
  height: var(--dsh-scrollbar-width, 5px);
}
::-webkit-scrollbar-track {
  margin-block: var(--dsh-scrollbar-track-margin, 0px);
  background: transparent;
}
::-webkit-scrollbar-thumb {
  border: var(--dsh-scrollbar-thumb-border, 0px) solid transparent;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dsh-scrollbar-thumb, color-mix(in srgb, currentColor 18%, transparent));
  background-clip: content-box;
}
::-webkit-scrollbar-thumb:hover {
  background-color: var(--dsh-scrollbar-thumb-hover, color-mix(in srgb, currentColor 26%, transparent));
}
::-webkit-scrollbar-corner {
  background: transparent;
}
`;

export interface EditorShadowMount {
  readonly shadow: ShadowRoot;
  readonly mount: HTMLDivElement;
  readonly posEl: HTMLDivElement;
}

let sharedShadowSheet: CSSStyleSheet | null | undefined = undefined;

function getSharedShadowSheet(): CSSStyleSheet | null {
  if (sharedShadowSheet !== undefined) return sharedShadowSheet;
  try {
    if (typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(EDITOR_SHADOW_CSS);
      sharedShadowSheet = sheet;
      return sheet;
    }
  } catch {
    /* 构造样式表不可用或被 CSP 阻断：回退内联 <style> */
  }
  sharedShadowSheet = null;
  return null;
}

/** 为 `.dci-cm-host` 一次性挂载（或复用）open ShadowRoot 及其编辑器挂点与行列指示器。 */
export function ensureEditorShadow(host: HTMLDivElement): EditorShadowMount {
  let shadow = host.shadowRoot;
  if (!shadow) {
    shadow = host.attachShadow({ mode: 'open' });
    const sheet = getSharedShadowSheet();
    const mount = document.createElement('div');
    mount.className = 'dci-cm-mount';
    const posEl = document.createElement('div');
    posEl.className = 'dci-pos';
    posEl.textContent = '1, 1';
    if (sheet && 'adoptedStyleSheets' in shadow) {
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
      shadow.append(mount, posEl);
    } else {
      const style = document.createElement('style');
      style.textContent = EDITOR_SHADOW_CSS;
      shadow.append(style, mount, posEl);
    }
    return { shadow, mount, posEl };
  }
  let mount = shadow.querySelector<HTMLDivElement>('.dci-cm-mount');
  if (!mount) {
    mount = document.createElement('div');
    mount.className = 'dci-cm-mount';
    shadow.appendChild(mount);
  }
  let posEl = shadow.querySelector<HTMLDivElement>('.dci-pos');
  if (!posEl) {
    posEl = document.createElement('div');
    posEl.className = 'dci-pos';
    posEl.textContent = '1, 1';
    shadow.appendChild(posEl);
  }
  return { shadow, mount, posEl };
}

const lineNumbersCompartment = new Compartment();
const themeCompartment = new Compartment();
const placeholderCompartment = new Compartment();
const editableCompartment = new Compartment();

export interface EditorAppearanceOptions {
  lineNumbers: boolean;
  fontFamily: string;
  fontSize?: number;
  placeholder: string;
}

export interface EditorOptions extends EditorAppearanceOptions {
  editable: boolean;
}

/** 外部灌入（官方草稿回写）标注：本来源的变化不再回写 setDraft。 */
export const externalAnnotation = Annotation.define<boolean>();

export interface EditorHooks {
  /** DOM 级 keydown（先于默认键位表）：返回 true 表示已消费。 */
  onKeydown(view: EditorView, event: KeyboardEvent): boolean;
  /** DOM 级 keyup：用于连按结束后释放高度锁定。 */
  onKeyup?(view: EditorView, event: KeyboardEvent): void;
  /** 本地文档变化（用户输入所致）：传 O(1) 不可变 Text 树，按需才序列化。 */
  onLocalChange(doc: Text): void;
  /** 光标/文档变化后的上报：传 O(1) Text 树与是否改文档标记，热路径零 doc.toString()。 */
  onCaret(doc: Text, docChanged: boolean, caret: number): void;
  onCompositionChange(composing: boolean): void;
  onFocusChange(focused: boolean): void;
}

/**
 * 每个 EditorView 实例绑定的逻辑回调（WeakMap 按视图实例隔离）。
 *
 * 扩展里**不闭包捕获** hooks，而是通过视图实例现取：
 * 1. 跨形态切换会复用 `EditorState`（见 `takeEditorSnapshot`），复用旧 state
 *    的扩展依然能调到当前新挂载的 `EditorView` 对应的 hooks；
 * 2. 支持同页同时挂载多个编辑器实例（如 `occurrence: 'main' | 'embedded'`），
 *    互不覆盖、互不串台；视图销毁后 WeakMap 自动释放引用。
 */
const hooksByView = new WeakMap<EditorView, EditorHooks>();

/** 挂载时绑定（EditorPane 的 effect 负责）。 */
export function setEditorHooks(view: EditorView, hooks: EditorHooks): void {
  hooksByView.set(view, hooks);
}

/** 卸载时按实例身份清理，避免误清其他或后挂载视图的回调。 */
export function clearEditorHooks(view: EditorView, hooks: EditorHooks): void {
  if (hooksByView.get(view) === hooks) hooksByView.delete(view);
}

export function createEditorExtensions(options: EditorOptions): Extension[] {
  return [
    EditorView.domEventHandlers({
      // 文件归附件入口处理；阻止 CM 默认异步 readAsText 入正文，但保留冒泡给官方 document 监听。
      drop: (event) => dragHasFiles(event.dataTransfer),
      keydown: (event, view) => hooksByView.get(view)?.onKeydown(view, event) ?? false,
      keyup: (event, view) => {
        hooksByView.get(view)?.onKeyup?.(view, event);
        return false;
      },
      compositionstart: (_event, view) => {
        hooksByView.get(view)?.onCompositionChange(true);
        return false;
      },
      compositionend: (_event, view) => {
        hooksByView.get(view)?.onCompositionChange(false);
        return false;
      },
      focus: (_event, view) => {
        hooksByView.get(view)?.onFocusChange(true);
        return false;
      },
      blur: (_event, view) => {
        hooksByView.get(view)?.onFocusChange(false);
        return false;
      },
    }),
    history(),
    // 单光标编辑器不启用 drawSelection()：CodeMirror 自绘光标每次按键都会多触发一次
    // 同步 DOM 布局与动画样式重算；原生 caretColor + ::selection 走合成器直绘，零额外 layout。
    dropCursor(),
    EditorView.lineWrapping,
    highlightActiveLine(),
    highlightActiveLineGutter(),
    lineNumbersCompartment.of(options.lineNumbers ? lineNumbers() : []),
    themeCompartment.of(baseTheme(options.fontFamily, options.fontSize)),
    placeholderCompartment.of(cmPlaceholder(options.placeholder)),
    editableCompartment.of(EditorView.editable.of(options.editable)),
    keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
    EditorView.updateListener.of((update) => {
      const hooks = hooksByView.get(update.view);
      if (!hooks) return;
      // 热路径零 doc.toString()：把不可变 Text 树直接交给 EditorPane 按需读取/序列化。
      const doc = update.state.doc;
      if (update.docChanged && !update.transactions.some((tr) => tr.annotation(externalAnnotation) === true)) {
        hooks.onLocalChange(doc);
      }
      if (update.docChanged || update.selectionSet) {
        hooks.onCaret(doc, update.docChanged, update.state.selection.main.head);
      }
    }),
  ];
}

/** 热更新外观偏好（行号 / 字体 / 占位）：不动 editableCompartment，避免意外解锁只读态。 */
export function applyEditorOptions(view: EditorView, options: EditorAppearanceOptions): void {
  view.dispatch({
    effects: [
      lineNumbersCompartment.reconfigure(options.lineNumbers ? lineNumbers() : []),
      themeCompartment.reconfigure(baseTheme(options.fontFamily, options.fontSize)),
      placeholderCompartment.reconfigure(cmPlaceholder(options.placeholder)),
    ],
  });
}

/** busy 阶段软锁 / owner disabled：切换编辑开关（editableCompartment 的唯一写入口）。 */
export function setEditorEditable(view: EditorView, editable: boolean): void {
  view.dispatch({
    effects: editableCompartment.reconfigure(EditorView.editable.of(editable)),
  });
}

/** 偏好（行号/字体/字号）热更新订阅：settings 与编辑器共用 prefs 缓存单源，仅重配变化分舱。 */
export function subscribeEditorPrefs(view: EditorView, _placeholder: string): () => void {
  const initial = loadPrefs();
  let lastLineNumbers = initial.lineNumbers;
  let lastFontFamily = initial.fontFamily;
  let lastFontSize = initial.fontSize;
  return subscribePrefs(() => {
    const prefs = loadPrefs();
    const effects: StateEffect<unknown>[] = [];
    if (prefs.lineNumbers !== lastLineNumbers) {
      lastLineNumbers = prefs.lineNumbers;
      effects.push(lineNumbersCompartment.reconfigure(prefs.lineNumbers ? lineNumbers() : []));
    }
    if (prefs.fontFamily !== lastFontFamily || prefs.fontSize !== lastFontSize) {
      lastFontFamily = prefs.fontFamily;
      lastFontSize = prefs.fontSize;
      effects.push(themeCompartment.reconfigure(baseTheme(prefs.fontFamily, prefs.fontSize)));
    }
    if (effects.length === 0) return;
    view.dispatch({ effects });
  });
}

/**
 * 永远按字面字符渲染：同时关掉 `liga` / `calt`。
 *
 * 连字会把 `->`、`//` 等替换成合并字形，视觉上像「字符消失」；更关键的是
 * DSH 桌面 0.2.2 内置的 Chromium 152 在「`calt` 连字 + 后续任意字符」时会把
 * 连字字形第一格画空（宿主 shaping bug，CSS 层面无法稳定规避）。故本插件不做
 * 连字：编辑器所见即所存，也与预览 / 消息区的纯文本渲染保持一致。
 */
const LITERAL_TEXT_STYLES = {
  fontVariantLigatures: 'none',
  fontFeatureSettings: '"liga" 0, "calt" 0',
} as const;

function baseTheme(fontFamily: string, fontSize = 13): Extension {
  return EditorView.theme({
    '&': {
      fontSize: `${fontSize}px`,
      height: '100%',
      minHeight: '0',
      flex: '1 1 auto',
      backgroundColor: 'transparent',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily,
      lineHeight: '1.6',
      overflow: 'auto',
      contain: 'layout style paint',
      ...LITERAL_TEXT_STYLES,
    },
    '.cm-content': {
      caretColor: 'var(--dsw-alias-state-business-primary, currentColor)',
      padding: '4px 0',
      ...LITERAL_TEXT_STYLES,
    },
    '.cm-content::selection, .cm-content ::selection': {
      backgroundColor: 'color-mix(in srgb, currentColor 15%, transparent)',
    },
    '.cm-line': { padding: '0 8px' },
    '.cm-dropCursor': {
      borderLeftColor: 'var(--dsw-alias-state-business-primary, currentColor)',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      border: 'none',
      color: 'color-mix(in srgb, currentColor 32%, transparent)',
    },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'currentColor', fontWeight: 600 },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, currentColor 6%, transparent)' },
    // 行号栏定宽（issue #3）：给每个行号元素固定 min-width = 3 位数字 + 左右内边距
    // （10px + 6px = 16px），≤999 行列宽恒定、正文不再随行数进位抖动。
    '.cm-lineNumbers .cm-gutterElement': {
      minWidth: 'calc(3ch + 16px)',
      padding: '0 6px 0 10px',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-placeholder': { color: 'color-mix(in srgb, currentColor 38%, transparent)' },
  });
}

export function createEditorState(extensions: Extension[], doc: string): EditorState {
  return EditorState.create({ doc, extensions });
}

// ---------- 编辑器状态暂存（跨形态 / 跨会话保留撤销历史） ----------

export interface EditorSnapshot {
  readonly state: EditorState;
  readonly scrollTop: number;
}

const CACHE_MAX = 4;
const snapshots = new Map<string, EditorSnapshot>();

/** 取回并移出该键的快照（含撤销历史）；没有则 undefined（新建）。 */
export function takeEditorSnapshot(key: string): EditorSnapshot | undefined {
  const snapshot = snapshots.get(key);
  if (snapshot) snapshots.delete(key);
  return snapshot;
}

/** 从缓存里淘汰最久未使用的键（Map 插入序 ≈ LRU）。 */
function evictOldest<V>(cache: Map<string, V>): void {
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** 卸载时暂存：不清空内容，只把「离开时的编辑器」留给下次挂载。 */
export function putEditorSnapshot(key: string, snapshot: EditorSnapshot): void {
  snapshots.delete(key);
  snapshots.set(key, snapshot);
  evictOldest(snapshots);
  // 快照即「离开时文档」的权威版本：实时镜像同步指向它（见 readEditorDoc）。
  rememberEditorDoc(key, snapshot.state.doc);
}

// ---------- 实时文档镜像（重叠挂载时的文档传递） ----------

const liveDocs = new Map<string, Text | string>();

/** 刷新某键的实时文档（存 O(1) Text 树或字符串，读取时再按需序列化）。 */
export function rememberEditorDoc(key: string, doc: Text | string): void {
  liveDocs.delete(key);
  liveDocs.set(key, doc);
  evictOldest(liveDocs);
}

/** 窥视某键的实时文档字符串（不移除）；没有则 undefined。 */
export function readEditorDoc(key: string): string | undefined {
  const value = liveDocs.get(key);
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : value.toString();
}

/** 窥视某键的实时文档原始引用（O(1)，卸载时按引用判定是否为最新实例）。 */
export function readEditorDocRef(key: string): Text | string | undefined {
  return liveDocs.get(key);
}

// ---------- 同键挂载实例计数（形态切换重叠窗口的判定） ----------

const activeEditors = new Map<string, number>();

/**
 * 挂载登记；返回**此前**是否已有同键实例挂载（true = 处于形态切换重叠窗口）。
 * 与 leaveEditor 成对：mount effect 进入、cleanup 注销。
 */
export function enterEditor(key: string): boolean {
  const count = activeEditors.get(key) ?? 0;
  activeEditors.set(key, count + 1);
  return count > 0;
}

/** 卸载注销。 */
export function leaveEditor(key: string): void {
  const count = activeEditors.get(key);
  if (count === undefined) return;
  if (count <= 1) activeEditors.delete(key);
  else activeEditors.set(key, count - 1);
}

// ---------- 卸载时的宿主草稿读数（区分「滞后回声」与「外部改写」） ----------

export interface DetachedHostDraft {
  /** 离开时 flush 后宿主应持有的草稿。 */
  readonly published: string;
  /** flush 之前宿主（props 投影）的草稿；与 published 不同说明有未同步尾巴。 */
  readonly stale: string;
  /** 记录时刻（ms）：仅在「同一提交内重挂载」的极短窗口内有效。 */
  readonly at: number;
}

const detachedHosts = new Map<string, DetachedHostDraft>();

/** 卸载时记录宿主读数（与快照同键同容量；take 语义 = 只被下一次挂载消费一次）。 */
export function rememberDetachedHost(key: string, published: string, stale: string): void {
  detachedHosts.delete(key);
  detachedHosts.set(key, { published, stale, at: Date.now() });
  evictOldest(detachedHosts);
}

/** 取走上次卸载时的宿主读数（移出，避免旧记录影响更后面的挂载）。 */
export function takeDetachedHost(key: string): DetachedHostDraft | undefined {
  const value = detachedHosts.get(key);
  if (value !== undefined) detachedHosts.delete(key);
  return value;
}

/** 插件卸载或热重载时清空模块级编辑器状态缓存，避免持有已卸载宿主草稿引用。 */
export function resetEditorCaches(): void {
  snapshots.clear();
  liveDocs.clear();
  activeEditors.clear();
  detachedHosts.clear();
}

// ---------- 3D 悬浮与脱出缩放兼容（行号测量 + 指针逆投影） ----------

interface InternalEditorView extends EditorView {
  measure?(flush?: boolean): void;
}

/**
 * 3D 悬浮模式下为 CodeMirror 提供透视变换兼容：
 * - `measure()` / `moveVertically()` / `moveToLineBoundary()` 期间瞬时展平 `.dci-float-stage`
 *   的 CSS 3D 变换，保证 `scaleX/Y === 1` 与行高/行号槽对齐、上下键/行首尾移动不漂移；
 * - `posAtCoords()` / `posAndSideAtCoords()` 先按实时 `matrix3d` 单应逆投影屏幕坐标，
 *   再在展平几何上做精确命中，使点击、框选与拖放光标严格落在所见位置；
 * - 监听 `.dci-surface` 的 `dci-detach-pop` 动画结束事件，补一次重测消除脱出动画末帧残留缩放。
 */
export function installEditor3dCompat(view: EditorView, host: HTMLElement): () => void {
  const internalView = view as InternalEditorView;
  const find3dStage = (): HTMLElement | null => {
    if (!host.isConnected) return null;
    const stage = host.closest<HTMLElement>('.dci-float-stage');
    if (!stage) return null;
    return stage.closest('.dci-float[data-float-3d="true"]') ? stage : null;
  };

  let flatDepth = 0;

  const withFlatStage = <T>(fn: () => T): T => {
    if (flatDepth > 0) return fn();
    const stage = find3dStage();
    if (!stage) return fn();
    const computed = window.getComputedStyle(stage);
    if (parseCssTransformPlane(computed.transform) === null) return fn();
    const prevTransform = stage.style.transform;
    stage.style.transform = 'none';
    flatDepth += 1;
    try {
      return fn();
    } finally {
      flatDepth -= 1;
      stage.style.transform = prevTransform;
    }
  };

  const withUnprojectedCoords = <T>(
    coords: { x: number; y: number },
    fn: (mapped: { x: number; y: number }) => T,
  ): T => {
    if (flatDepth > 0) return fn(coords);
    const stage = find3dStage();
    if (!stage) return fn(coords);
    const computed = window.getComputedStyle(stage);
    const plane = parseCssTransformPlane(computed.transform);
    if (!plane) return fn(coords);
    const originLocal = parseTransformOrigin(computed.transformOrigin, stage.offsetWidth, stage.offsetHeight);
    const prevTransform = stage.style.transform;
    stage.style.transform = 'none';
    flatDepth += 1;
    try {
      const flatRect = stage.getBoundingClientRect();
      const scaleX = stage.offsetWidth > 0 && Number.isFinite(flatRect.width) ? flatRect.width / stage.offsetWidth : 1;
      const scaleY = stage.offsetHeight > 0 && Number.isFinite(flatRect.height) ? flatRect.height / stage.offsetHeight : 1;
      const originX = flatRect.left + originLocal.x * scaleX;
      const originY = flatRect.top + originLocal.y * scaleY;
      const mapped = unprojectFloat3dPoint(coords.x, coords.y, originX, originY, plane) ?? coords;
      return fn(mapped);
    } finally {
      flatDepth -= 1;
      stage.style.transform = prevTransform;
    }
  };

  const restorers: Array<() => void> = [];
  const patchMethod = <K extends keyof InternalEditorView>(
    key: K,
    wrap: (orig: NonNullable<InternalEditorView[K]>) => InternalEditorView[K],
  ): void => {
    const orig = internalView[key];
    if (typeof orig !== 'function') return;
    const hadOwn = Object.prototype.hasOwnProperty.call(internalView, key);
    internalView[key] = wrap(orig as NonNullable<InternalEditorView[K]>);
    restorers.push(() => {
      if (hadOwn) internalView[key] = orig;
      else delete internalView[key];
    });
  };

  patchMethod('measure', (origMeasure) => {
    return function (this: InternalEditorView, flush?: boolean): void {
      withFlatStage(() => origMeasure.call(this, flush));
    };
  });

  patchMethod('posAtCoords', (origPosAtCoords) => {
    return function (this: EditorView, coords: { x: number; y: number }, precise?: boolean) {
      return withUnprojectedCoords(coords, (mapped) =>
        (origPosAtCoords as (c: { x: number; y: number }, p?: boolean) => number | null).call(this, mapped, precise),
      );
    } as EditorView['posAtCoords'];
  });

  patchMethod('posAndSideAtCoords', (origPosAndSideAtCoords) => {
    return function (this: EditorView, coords: { x: number; y: number }, precise?: boolean) {
      return withUnprojectedCoords(coords, (mapped) =>
        (
          origPosAndSideAtCoords as (
            c: { x: number; y: number },
            p?: boolean,
          ) => { pos: number; assoc: -1 | 1 } | null
        ).call(this, mapped, precise),
      );
    } as EditorView['posAndSideAtCoords'];
  });

  patchMethod('moveVertically', (origMoveVertically) => {
    return function (this: EditorView, start, forward, distance) {
      return withFlatStage(() => origMoveVertically.call(this, start, forward, distance));
    };
  });

  patchMethod('moveToLineBoundary', (origMoveToLineBoundary) => {
    return function (this: EditorView, start, forward, includeWrap) {
      return withFlatStage(() => origMoveToLineBoundary.call(this, start, forward, includeWrap));
    };
  });

  const surface = host.closest<HTMLElement>('.dci-float .dci-surface');
  const onAnimationEnd = (event: AnimationEvent): void => {
    if (event.animationName === 'dci-detach-pop') {
      view.requestMeasure();
    }
  };
  surface?.addEventListener('animationend', onAnimationEnd, { passive: true });

  return () => {
    surface?.removeEventListener('animationend', onAnimationEnd);
    for (let i = restorers.length - 1; i >= 0; i -= 1) restorers[i]();
  };
}
