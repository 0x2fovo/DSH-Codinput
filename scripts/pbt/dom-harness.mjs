/** JSDOM + Real React 18 + Real DOMPurify + Real KaTeX + CM6 PBT Harness. */
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import {
  fc,
  PBT_DOM_RUNS,
  PBT_RUNS,
  removeTempModule,
  resolveClientEntry,
  rootDir,
  writeTempModule,
} from './harness.mjs';

export { fc, PBT_RUNS, PBT_DOM_RUNS };

const PRIMITIVES_STUB = `
import * as React from 'react';
export function Tooltip({ label, children }) {
  const text = typeof label === 'function' ? label() : (label ?? '');
  if (React.isValidElement(children)) {
    const extra = { 'data-primitive': 'Tooltip' };
    if (children.props['aria-label'] == null && text) extra['aria-label'] = text;
    return React.cloneElement(children, extra);
  }
  return React.createElement('span', { 'data-primitive': 'Tooltip', 'aria-label': text || undefined }, children ?? null);
}
export function ImageLightbox({ src, alt, labels, onClose }) {
  return React.createElement(
    'div',
    { role: 'dialog', 'aria-label': labels?.dialog ?? 'Image preview', 'data-primitive': 'ImageLightbox' },
    React.createElement('img', { src, alt }),
    React.createElement('button', { type: 'button', 'aria-label': labels?.close ?? 'Close', onClick: onClose }),
  );
}
export function IconPlusOutlineMedium(props) {
  return React.createElement('span', { 'data-primitive': 'IconPlusOutlineMedium', className: props?.className, 'aria-hidden': 'true' });
}
export function IconTriangleRightFillRegular(props) {
  return React.createElement('span', { 'data-primitive': 'IconTriangleRightFillRegular', className: props?.className, 'aria-hidden': 'true' });
}
export function IconChevronDownOutlineRegular(props) {
  return React.createElement('span', { 'data-primitive': 'IconChevronDownOutlineRegular', className: props?.className, 'aria-hidden': 'true' });
}
`;

const DEFAULT_DOM_STUBS = {
  '@deepseek-ai/dsh-client-ui-primitives': PRIMITIVES_STUB,
  'virtual:katex-css': 'export default "/* katex-css */";',
  mermaid: 'export default { initialize() {}, setParseErrorHandler() {}, render: async () => ({ svg: "<svg></svg>" }) };',
};

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function emptyRect() {
  return {
    left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0,
    toJSON() { return this; },
  };
}

/**
 * Mock layout dimensions (`offsetWidth`, `offsetHeight`, `clientWidth`, `clientHeight`, `getBoundingClientRect`)
 * on a JSDOM element (useful for BUG-29, BUG-35, BUG-39).
 */
export function mockElementBox(el, box = {}) {
  const left = box.left ?? 0;
  const top = box.top ?? 0;
  const width = box.width ?? box.offsetWidth ?? 0;
  const height = box.height ?? box.offsetHeight ?? 0;
  const right = box.right ?? (left + width);
  const bottom = box.bottom ?? (top + height);
  const offsetWidth = box.offsetWidth ?? width;
  const offsetHeight = box.offsetHeight ?? height;
  const clientWidth = box.clientWidth ?? width;
  const clientHeight = box.clientHeight ?? height;

  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => offsetWidth });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => offsetHeight });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => clientWidth });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight });
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left, top, right, bottom, width, height, x: left, y: top, toJSON() { return this; } }),
  });
  return el;
}

/**
 * Mock scroll metrics (`scrollHeight`, `clientHeight`, writable `scrollTop`) on a JSDOM element
 * (useful for BUG-38).
 */
export function mockScrollMetrics(el, metrics = {}) {
  let scrollHeight = metrics.scrollHeight ?? 0;
  let clientHeight = metrics.clientHeight ?? 0;
  let scrollTop = metrics.scrollTop ?? 0;

  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => scrollHeight,
    set: (v) => { scrollHeight = Number(v) || 0; },
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => clientHeight,
    set: (v) => { clientHeight = Number(v) || 0; },
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (v) => { scrollTop = Number(v) || 0; },
  });
  return el;
}

/**
 * Boot an isolated JSDOM environment + browser shims BEFORE compiling and importing
 * a single-React-instance esbuild bundle with real `react`, `react-dom`, `dompurify`, and `katex`.
 */
export async function createDomHarness(entries = {}, options = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: options.url ?? 'http://localhost/',
    pretendToBeVisual: false,
  });
  const win = dom.window;
  const doc = win.document;

  // Controllable requestAnimationFrame / cancelAnimationFrame queue
  let rafSeq = 0;
  let rafNow = 0;
  const rafQueue = new Map();
  const requestAnimationFrameShim = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrameShim = (id) => {
    rafQueue.delete(id);
  };
  const flushRaf = (maxPasses = 20) => {
    let executed = 0;
    for (let pass = 0; pass < maxPasses && rafQueue.size > 0; pass += 1) {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      rafNow += 16;
      for (const [, cb] of batch) {
        executed += 1;
        cb(rafNow);
      }
    }
    return executed;
  };

  // PointerEvent shim preserving pointerId, clientX, clientY, button, buttons
  class PointerEventShim extends win.MouseEvent {
    constructor(type, init = {}) {
      super(type, {
        bubbles: init.bubbles ?? true,
        cancelable: init.cancelable ?? true,
        composed: init.composed ?? true,
        view: init.view ?? win,
        detail: init.detail ?? 0,
        screenX: init.screenX ?? 0,
        screenY: init.screenY ?? 0,
        clientX: init.clientX ?? 0,
        clientY: init.clientY ?? 0,
        ctrlKey: init.ctrlKey ?? false,
        altKey: init.altKey ?? false,
        shiftKey: init.shiftKey ?? false,
        metaKey: init.metaKey ?? false,
        button: init.button ?? 0,
        buttons: init.buttons ?? 0,
        relatedTarget: init.relatedTarget ?? null,
      });
      this.pointerId = init.pointerId ?? 1;
      this.width = init.width ?? 1;
      this.height = init.height ?? 1;
      this.pressure = init.pressure ?? (this.buttons ? 0.5 : 0);
      this.tangentialPressure = init.tangentialPressure ?? 0;
      this.tiltX = init.tiltX ?? 0;
      this.tiltY = init.tiltY ?? 0;
      this.twist = init.twist ?? 0;
      this.pointerType = init.pointerType ?? 'mouse';
      this.isPrimary = init.isPrimary ?? true;
    }
  }

  // ResizeObserver & IntersectionObserver stubs
  const resizeObservers = new Set();
  class ResizeObserverStub {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Set();
      resizeObservers.add(this);
    }
    observe(el) { this._targets.add(el); }
    unobserve(el) { this._targets.delete(el); }
    disconnect() { this._targets.clear(); resizeObservers.delete(this); }
  }

  const intersectionObservers = new Set();
  class IntersectionObserverStub {
    constructor(cb, init = {}) {
      this._cb = cb;
      this._init = init;
      this._targets = new Set();
      intersectionObservers.add(this);
    }
    observe(el) { this._targets.add(el); }
    unobserve(el) { this._targets.delete(el); }
    disconnect() { this._targets.clear(); intersectionObservers.delete(this); }
    takeRecords() { return []; }
  }

  // matchMedia stub (configurable)
  let matchMediaPredicate = options.matchMedia ?? (() => false);
  const mediaListeners = new Map();
  const matchMediaShim = (query) => {
    const getMatches = () => Boolean(typeof matchMediaPredicate === 'function' ? matchMediaPredicate(query) : matchMediaPredicate);
    return {
      get matches() { return getMatches(); },
      media: String(query),
      onchange: null,
      addListener(fn) { this.addEventListener('change', fn); },
      removeListener(fn) { this.removeEventListener('change', fn); },
      addEventListener(type, fn) {
        if (type !== 'change' || typeof fn !== 'function') return;
        let set = mediaListeners.get(query);
        if (!set) mediaListeners.set(query, (set = new Set()));
        set.add(fn);
      },
      removeEventListener(type, fn) {
        if (type !== 'change') return;
        mediaListeners.get(query)?.delete(fn);
      },
      dispatchEvent() { return true; },
    };
  };

  // Range geometry & Element scrollIntoView shims (required by CodeMirror 6 in JSDOM)
  if (!win.Range.prototype.getClientRects) {
    win.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, *[Symbol.iterator]() {} });
  }
  if (!win.Range.prototype.getBoundingClientRect) {
    win.Range.prototype.getBoundingClientRect = () => emptyRect();
  }
  if (!win.Element.prototype.scrollIntoView) {
    win.Element.prototype.scrollIntoView = () => {};
  }
  if (!win.HTMLElement.prototype.scrollTo) {
    win.HTMLElement.prototype.scrollTo = function scrollTo(xOrOpts, y) {
      if (typeof xOrOpts === 'object' && xOrOpts !== null) {
        if (typeof xOrOpts.top === 'number') this.scrollTop = xOrOpts.top;
        if (typeof xOrOpts.left === 'number') this.scrollLeft = xOrOpts.left;
      } else {
        if (typeof xOrOpts === 'number') this.scrollLeft = xOrOpts;
        if (typeof y === 'number') this.scrollTop = y;
      }
    };
  }
  if (!win.Element.prototype.setPointerCapture) win.Element.prototype.setPointerCapture = () => {};
  if (!win.Element.prototype.releasePointerCapture) win.Element.prototype.releasePointerCapture = () => {};
  if (!win.Element.prototype.hasPointerCapture) win.Element.prototype.hasPointerCapture = () => false;

  const getComputedStyleShim = (el, pseudo) => win.getComputedStyle(el, pseudo);

  // Wrap MessageChannel BEFORE importing bundle so React 18 scheduler MessagePorts
  // do not keep Node's event loop alive and are explicitly closed on dispose().
  const trackedChannels = new Set();
  const OrigMessageChannel = globalThis.MessageChannel ?? win.MessageChannel;
  const WrappedMessageChannel = typeof OrigMessageChannel === 'function'
    ? class WrappedMessageChannel extends OrigMessageChannel {
        constructor(...args) {
          super(...args);
          this.port1?.unref?.();
          this.port2?.unref?.();
          trackedChannels.add(this);
        }
      }
    : undefined;

  // Attach shims onto JSDOM window
  Object.defineProperties(win, {
    PointerEvent: { value: PointerEventShim, configurable: true, writable: true },
    ResizeObserver: { value: ResizeObserverStub, configurable: true, writable: true },
    IntersectionObserver: { value: IntersectionObserverStub, configurable: true, writable: true },
    requestAnimationFrame: { value: requestAnimationFrameShim, configurable: true, writable: true },
    cancelAnimationFrame: { value: cancelAnimationFrameShim, configurable: true, writable: true },
    matchMedia: { value: matchMediaShim, configurable: true, writable: true },
    ...(WrappedMessageChannel
      ? { MessageChannel: { value: WrappedMessageChannel, configurable: true, writable: true } }
      : {}),
  });

  // Save previous globalThis descriptors and install JSDOM globals BEFORE bundle import
  const globalBindings = {
    window: win,
    document: doc,
    DOMParser: win.DOMParser,
    Node: win.Node,
    Element: win.Element,
    HTMLElement: win.HTMLElement,
    HTMLButtonElement: win.HTMLButtonElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLTextAreaElement: win.HTMLTextAreaElement,
    HTMLStyleElement: win.HTMLStyleElement,
    SVGElement: win.SVGElement,
    Text: win.Text,
    DocumentFragment: win.DocumentFragment,
    ShadowRoot: win.ShadowRoot,
    Event: win.Event,
    KeyboardEvent: win.KeyboardEvent,
    MouseEvent: win.MouseEvent,
    PointerEvent: PointerEventShim,
    CustomEvent: win.CustomEvent,
    StorageEvent: win.StorageEvent,
    FocusEvent: win.FocusEvent,
    InputEvent: win.InputEvent,
    MutationObserver: win.MutationObserver,
    ResizeObserver: ResizeObserverStub,
    IntersectionObserver: IntersectionObserverStub,
    Range: win.Range,
    Selection: win.Selection,
    CSSStyleSheet: win.CSSStyleSheet,
    localStorage: win.localStorage,
    navigator: win.navigator,
    requestAnimationFrame: requestAnimationFrameShim,
    cancelAnimationFrame: cancelAnimationFrameShim,
    getComputedStyle: getComputedStyleShim,
    matchMedia: matchMediaShim,
    ...(WrappedMessageChannel ? { MessageChannel: WrappedMessageChannel } : {}),
    IS_REACT_ACT_ENVIRONMENT: true,
  };

  const prevDescriptors = new Map();
  for (const [key, value] of Object.entries(globalBindings)) {
    prevDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }

  // Build single-React-instance esbuild bundle with real react, react-dom, dompurify, katex
  const stubs = { ...DEFAULT_DOM_STUBS, ...(options.stubs ?? {}) };
  const stubKeys = Object.keys(stubs);
  const stubRe = new RegExp(`^(?:${stubKeys.map(escapeRegExp).join('|')})$`);

  const isSingle = typeof entries === 'string';
  const entryPairs = isSingle
    ? [['__single', entries]]
    : entries && typeof entries === 'object'
      ? Object.entries(entries)
      : [];

  const bundleLines = [
    `import * as ReactNs from 'react';`,
    `import * as ReactDomNs from 'react-dom';`,
    `import { createRoot as __createRoot } from 'react-dom/client';`,
    `import { act as __act } from 'react';`,
    `import { flushSync as __flushSync } from 'react-dom';`,
    `export const React = ReactNs;`,
    `export const ReactDOM = ReactDomNs;`,
    `export const createRoot = __createRoot;`,
    `export const act = __act;`,
    `export const flushSync = __flushSync;`,
    ...entryPairs.map(([alias, rel]) => {
      const abs = resolveClientEntry(rel);
      return `export * as __entry_${alias} from ${JSON.stringify(abs)};`;
    }),
  ];

  let tempMod;
  let ns;
  try {
    const built = await build({
      stdin: {
        contents: bundleLines.join('\n'),
        resolveDir: rootDir,
        loader: 'tsx',
      },
      write: false,
      bundle: true,
      sourcemap: options.sourcemap ?? 'inline',
      format: 'esm',
      platform: 'node',
      target: 'es2022',
      jsx: 'automatic',
      mainFields: ['browser', 'module', 'main'],
      define: {
        'process.env.NODE_ENV': JSON.stringify('test'),
        ...(options.define ?? {}),
      },
      external: ['node:*'],
      plugins: [
        {
          name: 'pbt-dom-stubs',
          setup(api) {
            api.onResolve({ filter: stubRe }, (args) => ({ path: args.path, namespace: 'pbt-dom-stub' }));
            api.onLoad({ filter: /.*/, namespace: 'pbt-dom-stub' }, (args) => ({
              contents: stubs[args.path] ?? '',
              loader: 'jsx',
              resolveDir: rootDir,
            }));
          },
        },
        ...(options.plugins ?? []),
      ],
    });

    tempMod = writeTempModule(built.outputFiles[0].contents, 'dsh-pbt-dom');
    ns = await import(tempMod.url);
  } catch (err) {
    for (const ch of trackedChannels) {
      try { ch.port1?.close?.(); } catch {}
      try { ch.port2?.close?.(); } catch {}
    }
    trackedChannels.clear();
    win.close();
    for (const [key, desc] of prevDescriptors) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
    removeTempModule(tempMod?.path);
    throw err;
  }

  const modules = {};
  for (const [alias] of entryPairs) {
    modules[alias] = ns[`__entry_${alias}`];
  }
  const mod = isSingle ? ns.__entry___single : modules;

  // React root tracking + helpers bound to the bundle's single React instance
  const activeRoots = new Set();

  async function renderReact(element) {
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const root = ns.createRoot(container);
    const entry = { root, container };
    activeRoots.add(entry);
    await ns.act(async () => {
      root.render(element);
    });
    return {
      container,
      root,
      async rerender(nextElement) {
        await ns.act(async () => {
          root.render(nextElement);
        });
      },
      async unmount() {
        if (!activeRoots.has(entry)) return;
        activeRoots.delete(entry);
        await ns.act(async () => {
          root.unmount();
        });
        container.remove();
      },
    };
  }

  async function cleanupAllRoots() {
    for (const entry of [...activeRoots]) {
      activeRoots.delete(entry);
      await ns.act(async () => {
        entry.root.unmount();
      });
      entry.container.remove();
    }
  }

  function setViewport(width, height) {
    Object.defineProperty(win, 'innerWidth', { configurable: true, writable: true, value: width });
    Object.defineProperty(win, 'innerHeight', { configurable: true, writable: true, value: height });
    Object.defineProperty(doc.documentElement, 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(doc.documentElement, 'clientHeight', { configurable: true, get: () => height });
  }

  function setMatchMedia(next) {
    matchMediaPredicate = next;
    for (const [query, fns] of mediaListeners) {
      const matches = Boolean(typeof next === 'function' ? next(query) : next);
      for (const fn of [...fns]) fn({ matches, media: query });
    }
  }

  function triggerResize(target) {
    for (const ro of [...resizeObservers]) {
      const hits = target ? (ro._targets.has(target) ? [target] : []) : [...ro._targets];
      if (hits.length > 0) ro._cb(hits.map((el) => ({ target: el, contentRect: el.getBoundingClientRect?.() ?? emptyRect() })), ro);
    }
  }

  function triggerIntersection(entriesList) {
    for (const io of [...intersectionObservers]) {
      const matched = entriesList.filter((e) => io._targets.has(e.target));
      if (matched.length > 0) io._cb(matched, io);
    }
  }

  async function dispose() {
    await cleanupAllRoots();
    for (const ch of trackedChannels) {
      try { ch.port1?.close?.(); } catch {}
      try { ch.port2?.close?.(); } catch {}
    }
    trackedChannels.clear();
    rafQueue.clear();
    resizeObservers.clear();
    intersectionObservers.clear();
    mediaListeners.clear();
    win.close();
    for (const [key, desc] of prevDescriptors) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
    removeTempModule(tempMod?.path);
  }

  return {
    dom,
    window: win,
    document: doc,
    React: ns.React,
    ReactDOM: ns.ReactDOM,
    createRoot: ns.createRoot,
    act: ns.act,
    flushSync: ns.flushSync,
    mod,
    modules,
    renderReact,
    cleanupAllRoots,
    flushRaf,
    setViewport,
    setMatchMedia,
    triggerResize,
    triggerIntersection,
    mockElementBox,
    mockScrollMetrics,
    dispose,
    restore: dispose,
  };
}
