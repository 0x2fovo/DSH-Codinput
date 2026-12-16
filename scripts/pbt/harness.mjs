/** Pure / Node-side PBT compilation & mock storage harness (fast-check + esbuild). */
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as fc from 'fast-check';

export { fc };
export const PBT_RUNS = Number(process.env.PBT_RUNS) || 100;
export const PBT_DOM_RUNS = Number(process.env.PBT_DOM_RUNS) || 35;

export const rootDir = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const rootPkgUrl = pathToFileURL(join(rootDir, 'package.json')).href;

const tempBundlePaths = new Set();
let tempBundleSeq = 0;
let exitHookRegistered = false;

function cleanupTempBundles() {
  for (const filePath of [...tempBundlePaths]) {
    tempBundlePaths.delete(filePath);
    try {
      rmSync(filePath, { force: true });
    } catch {
      // Ignore cleanup errors on exit
    }
  }
}

export function writeTempModule(contents, prefix = 'dsh-pbt') {
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('exit', cleanupTempBundles);
  }
  const filePath = join(
    tmpdir(),
    `${prefix}-${process.pid}-${++tempBundleSeq}-${randomUUID().slice(0, 8)}.mjs`,
  );
  writeFileSync(filePath, contents);
  tempBundlePaths.add(filePath);
  return { path: filePath, url: pathToFileURL(filePath).href };
}

export function removeTempModule(filePath) {
  if (!filePath) return;
  tempBundlePaths.delete(filePath);
  try {
    rmSync(filePath, { force: true });
  } catch {
    // Ignore cleanup errors
  }
}

export const DEFAULT_PURE_STUBS = Object.freeze({
  react: [
    'export const createElement = (...a) => ({ $$stub: true, a }), memo = (c) => c, forwardRef = (c) => c, lazy = (f) => f;',
    'export const createContext = (v) => ({ Provider: ({ children }) => children ?? null, _currentValue: v });',
    'export const useContext = (ctx) => ctx?._currentValue;',
    'export const useCallback = (fn) => fn, useEffect = () => {}, useLayoutEffect = () => {};',
    'export const useMemo = (fn) => fn(), useRef = (v) => ({ current: v }), useId = () => ":pbt:";',
    'export const useState = (v) => [typeof v === "function" ? v() : v, () => {}];',
    'export const useReducer = (r, init, initFn) => [initFn ? initFn(init) : init, () => {}];',
    'export const useSyncExternalStore = (_s, g) => g();',
    'export class Component { constructor(p) { this.props = p; } }',
    'export const Fragment = Symbol("fragment");',
    'export const isValidElement = (v) => Boolean(v && typeof v === "object" && "$$stub" in v);',
    'export const cloneElement = (el, p) => ({ ...el, props: { ...el?.props, ...p } });',
    'export const Children = { toArray: (c) => (Array.isArray(c) ? c : c == null ? [] : [c]) };',
    'export const act = async (fn) => await fn();',
  ].join('\n'),
  'react/jsx-runtime': 'export const jsx = () => null, jsxs = () => null, Fragment = Symbol("fragment");',
  'react-dom': 'export const createPortal = (el) => el, flushSync = (fn) => fn();',
  'react-dom/client': 'export const createRoot = () => ({ render() {}, unmount() {} });',
  '@deepseek-ai/dsh-client-ui-primitives': [
    'export const ImageLightbox = () => null;',
    'export const Tooltip = ({ children }) => children ?? null;',
    'export const IconPlusOutlineMedium = () => null;',
    'export const IconTriangleRightFillRegular = () => null;',
    'export const IconChevronDownOutlineRegular = () => null;',
  ].join('\n'),
  dompurify: 'export default { isSupported: true, sanitize: (html) => html };',
  'virtual:katex-css': 'export default "";',
  mermaid: 'export default { initialize() {}, setParseErrorHandler() {}, render: async () => ({ svg: "<svg></svg>" }) };',
});

export function resolveClientEntry(entryRelPath) {
  if (isAbsolute(entryRelPath)) return entryRelPath;
  const direct = resolve(rootDir, entryRelPath);
  if (existsSync(direct)) return direct;
  const inClient = resolve(rootDir, 'src', 'client', entryRelPath);
  if (existsSync(inClient)) return inClient;
  return direct;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createHarnessResolvePlugin({ stubs, externalPackages }) {
  const stubKeys = Object.keys(stubs);
  const extKeys = [...externalPackages].filter((s) => !s.startsWith('node:'));

  return {
    name: 'pbt-harness-resolve',
    setup(api) {
      if (stubKeys.length > 0) {
        const stubRe = new RegExp(`^(?:${stubKeys.map(escapeRegExp).join('|')})$`);
        api.onResolve({ filter: stubRe }, (args) => ({ path: args.path, namespace: 'pbt-stub' }));
        api.onLoad({ filter: /.*/, namespace: 'pbt-stub' }, (args) => ({
          contents: stubs[args.path] ?? '',
          loader: 'js',
          resolveDir: rootDir,
        }));
      }
      if (extKeys.length > 0) {
        const extRe = new RegExp(`^(?:${extKeys.map(escapeRegExp).join('|')})$`);
        api.onResolve({ filter: extRe }, (args) => ({ path: args.path, namespace: 'pbt-cjs-bridge' }));
        api.onLoad({ filter: /.*/, namespace: 'pbt-cjs-bridge' }, (args) => {
          const req = createRequire(rootPkgUrl);
          const resolved = req(args.path);
          const namedExports = resolved && (typeof resolved === 'object' || typeof resolved === 'function')
            ? Object.keys(resolved).filter((k) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) && k !== 'default')
            : [];
          const lines = [
            `import { createRequire as __pbtCreateRequire } from 'node:module';`,
            `const __req = __pbtCreateRequire(${JSON.stringify(rootPkgUrl)});`,
            `const __mod = __req(${JSON.stringify(args.path)});`,
            `export default __mod?.default ?? __mod;`,
            ...namedExports.map((k) => `export const ${k} = __mod[${JSON.stringify(k)}];`),
          ];
          return { contents: lines.join('\n'), loader: 'js' };
        });
      }
    },
  };
}

/**
 * Compile and import one or more TS/TSX/MJS client modules via esbuild + temp `.mjs` file in `os.tmpdir()`.
 * - Pass a string path (e.g. `'src/client/hotkey.ts'` or `'hotkey.ts'`) to receive its module namespace.
 * - Pass an object `{ alias: path, ... }` to bundle multiple modules together with shared singletons.
 */
export async function compileClientModule(entryRelPath, options = {}) {
  const isMap = typeof entryRelPath === 'object' && entryRelPath !== null && !Array.isArray(entryRelPath);

  if (!isMap && typeof entryRelPath === 'string' && entryRelPath.endsWith('.mjs') && !options.forceCompile && !options.stubs && !options.plugins) {
    const abs = resolveClientEntry(entryRelPath);
    const url = pathToFileURL(abs).href + (options.cacheBust ? `?t=${Date.now()}-${Math.random()}` : '');
    return import(url);
  }

  const realDeps = new Set(options.realDeps ?? []);
  const baseStubs = options.noDefaultStubs ? {} : { ...DEFAULT_PURE_STUBS };
  for (const dep of realDeps) delete baseStubs[dep];
  const stubs = { ...baseStubs, ...(options.stubs ?? {}) };
  const externalPackages = new Set(options.external ?? []);

  const entryPairs = isMap ? Object.entries(entryRelPath) : [['__single', entryRelPath]];
  const stdinLines = entryPairs.map(([alias, rel]) => {
    const abs = resolveClientEntry(rel);
    return isMap
      ? `export * as ${alias} from ${JSON.stringify(abs)};`
      : `export * from ${JSON.stringify(abs)};`;
  });
  if (options.extraExports) stdinLines.push(options.extraExports);

  const singleAbs = !isMap ? resolveClientEntry(entryRelPath) : join(rootDir, 'src', 'client', '__pbt_entry.ts');
  const define = {
    ...(options.define ?? {}),
    ...(isMap ? {} : { 'import.meta.url': JSON.stringify(pathToFileURL(singleAbs).href) }),
  };

  const built = await build({
    stdin: {
      contents: stdinLines.join('\n'),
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
    mainFields: options.mainFields ?? ['module', 'main'],
    define,
    external: ['node:*'],
    plugins: [
      createHarnessResolvePlugin({ stubs, externalPackages }),
      ...(options.plugins ?? []),
    ],
  });

  const code = built.outputFiles[0].contents;
  const { url } = writeTempModule(code, 'dsh-pbt-pure');
  return import(url);
}

/**
 * Install an isolated mock `window` + `localStorage` + StorageEvent dispatcher on `globalThis`.
 */
export function installMockStorageWindow(options = {}) {
  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevStorageEventDesc = Object.getOwnPropertyDescriptor(globalThis, 'StorageEvent');

  const storage = new Map(Object.entries(options.initial ?? {}));
  const listeners = new Map();
  let throwOnSet = Boolean(options.throwOnSet);

  class MockStorageEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.key = init.key ?? null;
      this.newValue = init.newValue ?? null;
      this.oldValue = init.oldValue ?? null;
      this.storageArea = init.storageArea ?? localStorageMock;
      this.url = init.url ?? 'http://localhost/';
    }
  }

  const localStorageMock = {
    getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
    setItem: (k, v) => {
      if (throwOnSet) throw new Error('QuotaExceededError');
      storage.set(String(k), String(v));
    },
    removeItem: (k) => { storage.delete(String(k)); },
    clear: () => { storage.clear(); },
    key: (i) => Array.from(storage.keys())[i] ?? null,
    get length() { return storage.size; },
  };

  const windowMock = {
    localStorage: localStorageMock,
    StorageEvent: MockStorageEvent,
    location: { href: 'http://localhost/' },
    addEventListener: (type, fn) => {
      if (typeof fn !== 'function') return;
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of [...(listeners.get(ev?.type) ?? [])]) fn(ev);
      return true;
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
  };

  Object.defineProperty(globalThis, 'window', { value: windowMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'StorageEvent', { value: MockStorageEvent, configurable: true, writable: true });

  return {
    window: windowMock,
    localStorage: localStorageMock,
    storage,
    setThrowOnSet(v) { throwOnSet = Boolean(v); },
    reset() {
      storage.clear();
      throwOnSet = false;
      listeners.clear();
    },
    dispatchStorageEvent(key, newValue = null, oldValue = null) {
      const ev = new MockStorageEvent('storage', { key, newValue, oldValue });
      windowMock.dispatchEvent(ev);
      return ev;
    },
    restore() {
      const restoreProp = (name, desc) => {
        if (desc) Object.defineProperty(globalThis, name, desc);
        else delete globalThis[name];
      };
      restoreProp('window', prevWindowDesc);
      restoreProp('localStorage', prevStorageDesc);
      restoreProp('StorageEvent', prevStorageEventDesc);
    },
  };
}
