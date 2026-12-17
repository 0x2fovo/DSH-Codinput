/**
 * CodeMirror 6 integration: ShadowRoot isolation, WeakMap per-view hooks,
 * compartments, LRU caches across mode switches, and 3D transform compat.
 */
import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  highlightActiveLine, highlightActiveLineGutter, lineNumbers, dropCursor,
  placeholder as cmPlaceholder, EditorView, keymap,
} from '@codemirror/view';
import { Annotation, Compartment, EditorState, type Extension, type StateEffect, type Text } from '@codemirror/state';
import { loadPrefs, subscribePrefs } from './prefs';
import { dragHasFiles } from './attachments';
import { parseCssTransformPlane, parseTransformOrigin, unprojectFloat3dPoint } from './float3d';
import { livePreviewExtension, livePreviewStyles } from './markdown/live-preview';

const EDITOR_SHADOW_CSS = `:host { display: flex; flex-direction: column; position: relative; min-height: 0; box-sizing: border-box; }
.dci-cm-mount { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.dci-pos {
  position: absolute; right: 10px; bottom: 4px; font-size: 11px; opacity: 0.75;
  color: var(--dsw-alias-label-caption, currentColor); pointer-events: none;
  font-variant-numeric: tabular-nums; z-index: 3; contain: layout style;
}
@supports not selector(::-webkit-scrollbar) {
  .cm-scroller { scrollbar-width: thin; scrollbar-color: var(--dsh-scrollbar-thumb, color-mix(in srgb, currentColor 18%, transparent)) transparent; }
}
::-webkit-scrollbar { width: var(--dsh-scrollbar-width, 5px); height: var(--dsh-scrollbar-width, 5px); }
::-webkit-scrollbar-track { margin-block: var(--dsh-scrollbar-track-margin, 0px); background: transparent; }
::-webkit-scrollbar-thumb {
  border: var(--dsh-scrollbar-thumb-border, 0px) solid transparent; border-radius: 999px; corner-shape: round;
  background: var(--dsh-scrollbar-thumb, color-mix(in srgb, currentColor 18%, transparent)); background-clip: content-box;
}
::-webkit-scrollbar-thumb:hover { background-color: var(--dsh-scrollbar-thumb-hover, color-mix(in srgb, currentColor 26%, transparent)); }
::-webkit-scrollbar-corner { background: transparent; }
${livePreviewStyles}`;

export interface EditorShadowMount { readonly shadow: ShadowRoot; readonly mount: HTMLDivElement; readonly posEl: HTMLDivElement }
export interface EditorAppearanceOptions {
  lineNumbers: boolean; fontFamily: string; fontSize?: number; placeholder: string;
  livePreview?: boolean; previewMono?: boolean; ligatures?: boolean;
}
export interface EditorOptions extends EditorAppearanceOptions { editable: boolean }
export interface EditorSnapshot { readonly state: EditorState; readonly scrollTop: number }
export interface DetachedHostDraft { readonly published: string; readonly stale: string; readonly at: number }
export interface EditorHooks {
  onKeydown(view: EditorView, event: KeyboardEvent): boolean;
  onKeyup?(view: EditorView, event: KeyboardEvent): void;
  onLocalChange(doc: Text): void;
  onCaret(doc: Text, docChanged: boolean, caret: number): void;
  onCompositionChange(composing: boolean): void;
  onFocusChange(focused: boolean): void;
}

let sharedShadowSheet: CSSStyleSheet | null | undefined;
function getSharedShadowSheet(): CSSStyleSheet | null {
  if (sharedShadowSheet !== undefined) return sharedShadowSheet;
  try {
    if (typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(EDITOR_SHADOW_CSS);
      return (sharedShadowSheet = sheet);
    }
  } catch { /* fall back to inline <style> */ }
  return (sharedShadowSheet = null);
}

/** Attach or reuse open ShadowRoot to isolate CM DOM from host :has() stylesheets. */
export function ensureEditorShadow(host: HTMLDivElement): EditorShadowMount {
  let shadow = host.shadowRoot;
  if (!shadow) {
    shadow = host.attachShadow({ mode: 'open' });
    const sheet = getSharedShadowSheet();
    if (sheet && 'adoptedStyleSheets' in shadow) shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    else shadow.appendChild(Object.assign(document.createElement('style'), { textContent: EDITOR_SHADOW_CSS }));
  }
  const getOrAdd = (cls: string, textContent = ''): HTMLDivElement =>
    shadow.querySelector<HTMLDivElement>(`.${cls}`) ??
    shadow.appendChild(Object.assign(document.createElement('div'), { className: cls, textContent }));
  return { shadow, mount: getOrAdd('dci-cm-mount'), posEl: getOrAdd('dci-pos', '1, 1') };
}

const lineNumbersComp = new Compartment();
const themeComp = new Compartment();
const placeholderComp = new Compartment();
const editableComp = new Compartment();
const livePreviewComp = new Compartment();
export const externalAnnotation = Annotation.define<boolean>();
const hooksByView = new WeakMap<EditorView, EditorHooks>();

const isLivePreviewActive = (state: EditorState): boolean => {
  const cur = livePreviewComp.get(state);
  return Array.isArray(cur) && cur.length > 0;
};

export const setEditorHooks = (view: EditorView, hooks: EditorHooks): void => { hooksByView.set(view, hooks); };
export const clearEditorHooks = (view: EditorView, hooks: EditorHooks): void => {
  if (hooksByView.get(view) === hooks) hooksByView.delete(view);
};

export function createEditorExtensions(o: EditorOptions): Extension[] {
  return [
    EditorView.domEventHandlers({
      drop: (e) => dragHasFiles(e.dataTransfer),
      keydown: (e, v) => hooksByView.get(v)?.onKeydown(v, e) ?? false,
      keyup: (e, v) => { hooksByView.get(v)?.onKeyup?.(v, e); return false; },
      compositionstart: (_e, v) => { hooksByView.get(v)?.onCompositionChange(true); return false; },
      compositionend: (_e, v) => { hooksByView.get(v)?.onCompositionChange(false); return false; },
      focus: (_e, v) => { hooksByView.get(v)?.onFocusChange(true); return false; },
      blur: (_e, v) => { hooksByView.get(v)?.onFocusChange(false); return false; },
    }),
    history(), dropCursor(), EditorView.lineWrapping, highlightActiveLine(), highlightActiveLineGutter(),
    lineNumbersComp.of(o.lineNumbers ? lineNumbers() : []),
    themeComp.of(baseTheme(o.fontFamily, o.fontSize)),
    placeholderComp.of(cmPlaceholder(o.placeholder)),
    editableComp.of(EditorView.editable.of(o.editable)),
    livePreviewComp.of(o.livePreview ? livePreviewExtension({ previewMono: o.previewMono, ligatures: o.ligatures }) : []),
    keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
    EditorView.updateListener.of((u) => {
      const hooks = hooksByView.get(u.view);
      if (!hooks) return;
      if (u.docChanged && !u.transactions.some((tr) => tr.annotation(externalAnnotation) === true)) hooks.onLocalChange(u.state.doc);
      if (u.docChanged || u.selectionSet) hooks.onCaret(u.state.doc, u.docChanged, u.state.selection.main.head);
    }),
  ];
}

export function applyEditorOptions(view: EditorView, o: EditorAppearanceOptions): void {
  const effects: StateEffect<unknown>[] = [
    lineNumbersComp.reconfigure(o.lineNumbers ? lineNumbers() : []),
    themeComp.reconfigure(baseTheme(o.fontFamily, o.fontSize)),
    placeholderComp.reconfigure(cmPlaceholder(o.placeholder)),
  ];
  if (o.livePreview !== undefined) {
    const p = loadPrefs();
    const previewMono = o.previewMono ?? p.previewMono;
    const ligatures = o.ligatures ?? p.ligatures;
    effects.push(livePreviewComp.reconfigure(o.livePreview ? livePreviewExtension({ previewMono, ligatures }) : []));
  } else if ((o.previewMono !== undefined || o.ligatures !== undefined) && isLivePreviewActive(view.state)) {
    const p = loadPrefs();
    effects.push(livePreviewComp.reconfigure(livePreviewExtension({
      previewMono: o.previewMono ?? p.previewMono,
      ligatures: o.ligatures ?? p.ligatures,
    })));
  }
  view.dispatch({ effects });
}

export function setEditorEditable(view: EditorView, editable: boolean): void {
  view.dispatch({ effects: editableComp.reconfigure(EditorView.editable.of(editable)) });
}

export function setEditorLivePreview(
  view: EditorView,
  enabled: boolean,
  previewMono = loadPrefs().previewMono,
  ligatures = loadPrefs().ligatures,
): void {
  view.dispatch({ effects: livePreviewComp.reconfigure(enabled ? livePreviewExtension({ previewMono, ligatures }) : []) });
}

export function subscribeEditorPrefs(view: EditorView, _placeholder: string): () => void {
  let { lineNumbers: ln, fontFamily: ff, fontSize: fs, previewMono: pm, ligatures: lig } = loadPrefs();
  return subscribePrefs(() => {
    const p = loadPrefs();
    const effects: StateEffect<unknown>[] = [];
    if (p.lineNumbers !== ln) { ln = p.lineNumbers; effects.push(lineNumbersComp.reconfigure(ln ? lineNumbers() : [])); }
    if (p.fontFamily !== ff || p.fontSize !== fs) { ff = p.fontFamily; fs = p.fontSize; effects.push(themeComp.reconfigure(baseTheme(ff, fs))); }
    if (p.previewMono !== pm || p.ligatures !== lig) {
      pm = p.previewMono;
      lig = p.ligatures;
      if (isLivePreviewActive(view.state)) effects.push(livePreviewComp.reconfigure(livePreviewExtension({ previewMono: pm, ligatures: lig })));
    }
    if (effects.length > 0) view.dispatch({ effects });
  });
}

const LITERAL_TEXT = {
  fontVariantLigatures: 'none',
  fontFeatureSettings: '"liga" 0, "calt" 0, "clig" 0, "dlig" 0, "hlig" 0',
} as const;

function baseTheme(fontFamily: string, fontSize = 13): Extension {
  return EditorView.theme({
    '&': { fontSize: `${fontSize}px`, height: '100%', minHeight: '0', flex: '1 1 auto', backgroundColor: 'transparent' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily, lineHeight: '1.6', overflow: 'auto', contain: 'layout style paint', ...LITERAL_TEXT },
    '.cm-content': { caretColor: 'var(--dsw-alias-state-business-primary, currentColor)', padding: '4px 0', ...LITERAL_TEXT },
    '.cm-content::selection, .cm-content ::selection': { backgroundColor: 'color-mix(in srgb, currentColor 15%, transparent)' },
    '.cm-line': { padding: '0 8px', ...LITERAL_TEXT },
    '.cm-dropCursor': { borderLeftColor: 'var(--dsw-alias-state-business-primary, currentColor)' },
    '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'color-mix(in srgb, currentColor 32%, transparent)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'currentColor', fontWeight: 600 },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, currentColor 6%, transparent)' },
    '.cm-lineNumbers .cm-gutterElement': { minWidth: 'calc(3ch + 16px)', padding: '0 6px 0 10px', fontVariantNumeric: 'tabular-nums' },
    '.cm-placeholder': { color: 'color-mix(in srgb, currentColor 38%, transparent)' },
  });
}

export const createEditorState = (extensions: Extension[], doc: string): EditorState => EditorState.create({ doc, extensions });

const CACHE_MAX = 4;
const snapshots = new Map<string, EditorSnapshot>();
const liveDocs = new Map<string, Text | string>();
const activeEditors = new Map<string, number>();
const detachedHosts = new Map<string, DetachedHostDraft>();

function putLru<V>(cache: Map<string, V>, key: string, value: V): void {
  cache.delete(key); cache.set(key, value);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function takeKey<V>(cache: Map<string, V>, key: string): V | undefined {
  const v = cache.get(key);
  if (v !== undefined) cache.delete(key);
  return v;
}

export const takeEditorSnapshot = (key: string) => takeKey(snapshots, key);
export const rememberEditorDoc = (key: string, doc: Text | string) => putLru(liveDocs, key, doc);
export const readEditorDocRef = (key: string) => liveDocs.get(key);
export const takeDetachedHost = (key: string) => takeKey(detachedHosts, key);
export const rememberDetachedHost = (key: string, published: string, stale: string) =>
  putLru(detachedHosts, key, { published, stale, at: Date.now() });
export const putEditorSnapshot = (key: string, snap: EditorSnapshot) => { putLru(snapshots, key, snap); rememberEditorDoc(key, snap.state.doc); };
export const readEditorDoc = (key: string): string | undefined => {
  const v = liveDocs.get(key);
  return v === undefined ? undefined : typeof v === 'string' ? v : v.toString();
};
export const enterEditor = (key: string): boolean => {
  const count = activeEditors.get(key) ?? 0;
  activeEditors.set(key, count + 1);
  return count > 0;
};
export const leaveEditor = (key: string): void => {
  const count = activeEditors.get(key);
  if (count === undefined) return;
  if (count <= 1) activeEditors.delete(key); else activeEditors.set(key, count - 1);
};
export const resetEditorCaches = (): void => { snapshots.clear(); liveDocs.clear(); activeEditors.clear(); detachedHosts.clear(); };

interface InternalEditorView extends EditorView { measure?(flush?: boolean): void }

/** Flatten .dci-float-stage during CM measure/movement and unproject screen coords for hit testing. */
export function installEditor3dCompat(view: EditorView, host: HTMLElement): () => void {
  const iv = view as InternalEditorView;
  let flatDepth = 0;

  const runFlat = <T>(coords: { x: number; y: number } | null, fn: (m: { x: number; y: number } | null) => T): T => {
    if (flatDepth > 0 || !host.isConnected) return fn(coords);
    const stage = host.closest<HTMLElement>('.dci-float-stage');
    if (!stage?.closest('.dci-float[data-float-3d="true"]')) return fn(coords);
    const cs = window.getComputedStyle(stage);
    const plane = parseCssTransformPlane(cs.transform);
    if (!plane) return fn(coords);
    const originLocal = coords ? parseTransformOrigin(cs.transformOrigin, stage.offsetWidth, stage.offsetHeight) : null;
    const prevTransform = stage.style.transform;
    stage.style.transform = 'none';
    flatDepth += 1;
    try {
      let mapped = coords;
      if (coords && originLocal) {
        const r = stage.getBoundingClientRect();
        const sx = stage.offsetWidth > 0 && Number.isFinite(r.width) ? r.width / stage.offsetWidth : 1;
        const sy = stage.offsetHeight > 0 && Number.isFinite(r.height) ? r.height / stage.offsetHeight : 1;
        mapped = unprojectFloat3dPoint(coords.x, coords.y, r.left + originLocal.x * sx, r.top + originLocal.y * sy, plane) ?? coords;
      }
      return fn(mapped);
    } finally {
      flatDepth -= 1;
      stage.style.transform = prevTransform;
    }
  };

  const restorers: Array<() => void> = [];
  const patch = <K extends keyof InternalEditorView>(
    key: K, wrap: (orig: NonNullable<InternalEditorView[K]>) => InternalEditorView[K],
  ): void => {
    const orig = iv[key];
    if (typeof orig !== 'function') return;
    const hadOwn = Object.prototype.hasOwnProperty.call(iv, key);
    iv[key] = wrap(orig as NonNullable<InternalEditorView[K]>);
    restorers.push(() => { if (hadOwn) iv[key] = orig; else delete iv[key]; });
  };

  patch('measure', (orig) => function (this: InternalEditorView, flush?: boolean) { runFlat(null, () => orig.call(this, flush)); });
  patch('moveVertically', (orig) => function (this: EditorView, s, f, d) { return runFlat(null, () => orig.call(this, s, f, d)); });
  patch('moveToLineBoundary', (orig) => function (this: EditorView, s, f, w) { return runFlat(null, () => orig.call(this, s, f, w)); });
  patch('posAtCoords', (orig) => (function (this: EditorView, c: { x: number; y: number }, p?: boolean) {
    return runFlat(c, (m) => (orig as (c: { x: number; y: number }, p?: boolean) => number | null).call(this, m!, p));
  }) as EditorView['posAtCoords']);
  patch('posAndSideAtCoords', (orig) => (function (this: EditorView, c: { x: number; y: number }, p?: boolean) {
    return runFlat(c, (m) => (orig as (c: { x: number; y: number }, p?: boolean) => { pos: number; assoc: -1 | 1 } | null).call(this, m!, p));
  }) as EditorView['posAndSideAtCoords']);

  const surface = host.closest<HTMLElement>('.dci-float .dci-surface');
  const onAnimEnd = (e: AnimationEvent) => { if (e.animationName === 'dci-detach-pop') view.requestMeasure(); };
  surface?.addEventListener('animationend', onAnimEnd, { passive: true });
  return () => {
    surface?.removeEventListener('animationend', onAnimEnd);
    for (let i = restorers.length - 1; i >= 0; i -= 1) restorers[i]();
  };
}
