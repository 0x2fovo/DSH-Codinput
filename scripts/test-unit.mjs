/**
 * 零外部依赖单元测试套件（Node 内置 node:test + esbuild 内存编译被测 TS 模块）。
 *
 * 覆盖核心纯逻辑、状态机、Markdown 管线、UI 几何/可访问性纯函数与构建插件：
 * - hotkey / triggers / prefs / slotEntry / sideinput & barinject / submission
 * - markdown（index, extensions, math, mermaid, code, sanitize, heavy-shared, user-chips）
 * - overlay-host / float3d / float-dock / float-flip / cm / attachments / fonts / i18n
 * - scripts/build.mjs 插件工厂（createKatexCssPlugin / createCssMinifyPlugin）
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createCssMinifyPlugin, createKatexCssPlugin } from './build.mjs';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));

// ---- 最小浏览器环境桩（仅用于纯模块加载与纯逻辑单测） ----
function installBrowserStubs() {
  const storage = new Map();
  let throwOnSet = false;
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => {
      if (throwOnSet) throw new Error('QuotaExceededError');
      storage.set(String(k), String(v));
    },
    removeItem: (k) => storage.delete(String(k)),
    clear: () => storage.clear(),
  };
  const listeners = new Map();
  const win = {
    localStorage,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent: (event) => {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
    },
    setTimeout,
    clearTimeout,
  };
  globalThis.window = win;
  return {
    storage,
    setThrowOnSet: (v) => {
      throwOnSet = v;
    },
  };
}

const env = installBrowserStubs();

// ---- 内存编译单测入口（零临时文件，带 inline sourcemap） ----
const entrySource = `
export * as hotkey from './src/client/hotkey.ts';
export * as triggers from './src/client/triggers.ts';
export * as prefs from './src/client/prefs.ts';
export * as i18n from './src/client/i18n.ts';
export * as services from './src/client/services.ts';
export * as sideinput from './src/client/sideinput.ts';
export * as barinject from './src/client/barinject.ts';
export * as float3d from './src/client/float3d.ts';
export * as floatDock from './src/client/float-dock.ts';
export * as floatFlip from './src/client/float-flip.ts';
export * as slotEntry from './src/client/components/slotEntry.tsx';
export * as overlayHost from './src/client/components/overlay-host.ts';
export * as submission from './src/client/submission.ts';
export * as userMsgMd from './src/client/components/UserMessageMarkdown.tsx';
export * as md from './src/client/markdown/index.ts';
export * as mdExt from './src/client/markdown/extensions.ts';
export * as mdMath from './src/client/markdown/math.ts';
export * as mdMermaid from './src/client/markdown/mermaid.ts';
export * as mdCode from './src/client/markdown/code.ts';
export * as mdSanitize from './src/client/markdown/sanitize.ts';
export * as mdHeavyShared from './src/client/markdown/heavy-shared.ts';
export * as mdUserChips from './src/client/markdown/user-chips.ts';
export * as attachments from './src/client/attachments.ts';
export * as cm from './src/client/cm.ts';
export * as fonts from './src/client/fonts.ts';
export { EditorState } from '@codemirror/state';
`;

const built = await build({
  stdin: { contents: entrySource, resolveDir: rootDir, loader: 'ts' },
  write: false,
  bundle: true,
  sourcemap: 'inline',
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  jsx: 'automatic',
  plugins: [
    {
      name: 'stub-host-and-browser-deps',
      setup(api) {
        api.onResolve(
          { filter: /^(react(?:\/jsx-runtime)?|react-dom|@deepseek-ai\/dsh-client-ui-primitives|dompurify|virtual:katex-css|mermaid)$/ },
          (args) => ({ path: args.path, namespace: 'stub' }),
        );
        api.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
          if (args.path === 'react-dom') {
            return { contents: 'export const createPortal = (el) => el;', loader: 'js' };
          }
          if (args.path === 'dompurify') {
            // Node 无 DOM：桩模块透传（B5 的原始 HTML 转义与协议过滤在 marked 渲染层验证）。
            return {
              contents: 'export default { isSupported: true, sanitize: (html) => html };',
              loader: 'js',
            };
          }
          if (args.path === 'virtual:katex-css') {
            return { contents: 'export default "";', loader: 'js' };
          }
          if (args.path === 'mermaid') {
            return {
              contents: 'export default { initialize() {}, render: async () => ({ svg: "<svg></svg>" }) };',
              loader: 'js',
            };
          }
          return {
            contents: `
              export const createElement = (...a) => ({ $$stub: true, a });
              export const memo = (c) => c;
              export const useCallback = (fn) => fn;
              export const useEffect = () => {};
              export const useLayoutEffect = () => {};
              export const useMemo = (fn) => fn();
              export const useRef = (v) => ({ current: v });
              export const useState = (v) => [typeof v === 'function' ? v() : v, () => {}];
              export const useSyncExternalStore = (_s, get) => get();
              export class Component { constructor(p) { this.props = p; } }
              export const jsx = () => null;
              export const jsxs = () => null;
              export const Fragment = Symbol('fragment');
              export const ImageLightbox = () => null;
              export const Tooltip = ({ children }) => children ?? null;
            `,
            loader: 'js',
          };
        });
      },
    },
  ],
});

const code = Buffer.from(built.outputFiles[0].contents).toString('base64');
const mod = await import(`data:text/javascript;base64,${code}`);

// ---------- 1. hotkey & triggers ----------
describe('hotkey', () => {
  it('validates, normalizes & formats standard combos', () => {
    const { isValidHotkey, normalizeHotkey, formatCombo } = mod.hotkey;
    assert.equal(isValidHotkey('mod+enter'), true);
    assert.equal(isValidHotkey('ctrl+shift+k'), true);
    assert.equal(isValidHotkey('mod+ctrl+enter'), false);
    assert.equal(isValidHotkey('ctrl+ctrl+a'), false);
    assert.equal(isValidHotkey('ctrl+'), false);
    assert.equal(isValidHotkey(''), false);
    assert.equal(normalizeHotkey('Shift+Ctrl+Enter'), 'ctrl+shift+enter');
    assert.equal(formatCombo('ctrl+shift+enter'), 'Ctrl + Shift + Enter');
    assert.equal(formatCombo('mod+enter'), 'Ctrl/Cmd + Enter');
  });

  it('matches events & detects conflicts (including mod vs ctrl/meta)', () => {
    const { matchEvent, hotkeysConflict, comboFromEvent } = mod.hotkey;
    assert.equal(
      matchEvent('mod+enter', { key: 'Enter', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
      true,
    );
    assert.equal(
      matchEvent('mod+enter', { key: 'Enter', ctrlKey: false, altKey: false, shiftKey: false, metaKey: true }),
      true,
    );
    assert.equal(
      matchEvent('mod+enter', { key: 'Enter', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }),
      false,
    );
    assert.equal(hotkeysConflict('mod+enter', 'ctrl+enter'), true);
    assert.equal(hotkeysConflict('mod+enter', 'meta+enter'), true);
    assert.equal(hotkeysConflict('mod+enter', 'shift+enter'), false);
    assert.equal(hotkeysConflict('enter', 'enter'), true);
    assert.equal(comboFromEvent({ key: 'Shift', ctrlKey: false, altKey: false, shiftKey: true, metaKey: false }), null);
    assert.equal(
      comboFromEvent({ key: ' ', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
      'ctrl+space',
    );
  });

  it('handles + / Ctrl++, ignored special keys & case-insensitive formatCombo', () => {
    const { isValidHotkey, comboFromEvent, matchEvent, formatCombo } = mod.hotkey;
    assert.equal(isValidHotkey('ctrl+plus'), true);
    assert.equal(
      comboFromEvent({ key: '+', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
      'ctrl+plus',
    );
    assert.equal(
      matchEvent('ctrl+plus', { key: '+', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
      true,
    );
    assert.equal(formatCombo('ctrl+plus'), 'Ctrl + +');
    assert.equal(formatCombo('CTRL+ARROWUP'), 'Ctrl + ↑');
    assert.equal(formatCombo('Shift+Backspace'), 'Shift + Backspace');
    assert.equal(formatCombo('Mod+Delete'), 'Ctrl/Cmd + Delete');

    for (const ignored of ['AltGraph', 'OS', 'CapsLock', 'Dead', 'Process', 'Unidentified']) {
      assert.equal(
        comboFromEvent({ key: ignored, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }),
        null,
        `expected ${ignored} to be ignored`,
      );
    }
  });
});

describe('triggers', () => {
  it('arbitrateForMenu ignores Ctrl/Meta/Alt combos and routes unmodified menu keys', () => {
    const { arbitrateForMenu, openCommandMenu } = mod.triggers;
    const calls = [];
    const triggers = {
      menu: { getSnapshot: () => ({ open: true }) },
      arbitrate: (key, composing) => {
        calls.push([key, composing]);
        return 'consumed';
      },
      toggleSource: (source, hit) => {
        calls.push([source, hit]);
      },
    };
    const makeKey = (key, mods = {}) => ({
      key,
      ctrlKey: Boolean(mods.ctrlKey),
      metaKey: Boolean(mods.metaKey),
      altKey: Boolean(mods.altKey),
    });

    assert.equal(arbitrateForMenu(triggers, makeKey('Enter', { ctrlKey: true }), false), false);
    assert.equal(arbitrateForMenu(triggers, makeKey('Enter', { metaKey: true }), false), false);
    assert.equal(arbitrateForMenu(triggers, makeKey('ArrowUp', { altKey: true }), false), false);
    assert.equal(calls.length, 0);

    assert.equal(arbitrateForMenu(triggers, makeKey('Enter'), false), true);
    assert.deepEqual(calls[0], ['enter', false]);

    // openCommandMenu clamps negative and over-length caret to [0, draft.length]
    const keyboard = {
      snapshot: { draft: 'hello', draftRev: 7 },
      dismissPopup: () => {},
    };
    openCommandMenu(triggers, keyboard, -10);
    assert.deepEqual(calls[1], [
      'command',
      { trigger: '/', query: '', quoted: false, position: 'leading', span: { start: 0, end: 0, draftRev: 7 } },
    ]);
    openCommandMenu(triggers, keyboard, 999);
    assert.deepEqual(calls[2], [
      'command',
      { trigger: '/', query: '', quoted: false, position: 'inline', span: { start: 5, end: 5, draftRev: 7 } },
    ]);
  });
});

// ---------- 2. prefs ----------
describe('prefs', () => {
  beforeEach(() => {
    env.storage.clear();
    env.setThrowOnSet(false);
    mod.prefs.resetPrefsCache();
  });

  it('keeps cache reference stability, invalidates on external storage sync & survives write failures', () => {
    const { loadPrefs, savePrefs, syncPrefsFromStorage } = mod.prefs;

    const p1 = loadPrefs();
    const p2 = loadPrefs();
    assert.equal(p1, p2, 'repeated loadPrefs() should return identical cached reference');
    assert.equal(p1.enabled, true);

    env.storage.set('dsh-codinput.prefs.v3', JSON.stringify({ ...p1, mode: 'float', floatX: 88 }));
    syncPrefsFromStorage();
    const p3 = loadPrefs();
    assert.equal(p3.mode, 'float');
    assert.equal(p3.floatX, 88);
    assert.equal(loadPrefs(), p3);

    env.setThrowOnSet(true);
    const p4 = savePrefs({ lineNumbers: false });
    assert.equal(p4.lineNumbers, false);
    assert.equal(loadPrefs().lineNumbers, false);
  });

  it('migrates v2 -> v3, repairs shift-enter & resolves hotkey conflicts', () => {
    const { loadPrefs, resetPrefsCache, DEFAULT_PREFS, normalizePrefs, BODY_HEIGHT_MIN } = mod.prefs;

    env.storage.set(
      'dsh-codinput.prefs.v2',
      JSON.stringify({
        sendKey: 'enter',
        floating: true,
        lineBreakHotkey: 'shift-enter',
        fontLigatures: true,
        unknownJunk: 123,
      }),
    );
    resetPrefsCache();
    const migrated = loadPrefs();
    assert.equal(migrated.sendHotkey, 'enter');
    assert.equal(migrated.lineBreakHotkey, 'shift+enter');
    assert.equal(migrated.mode, 'float');
    assert.equal(env.storage.has('dsh-codinput.prefs.v2'), false, 'v2 should be removed after v3 write');
    const persisted = JSON.parse(env.storage.get('dsh-codinput.prefs.v3'));
    assert.equal('sendKey' in persisted, false);
    assert.equal('fontLigatures' in persisted, false);
    assert.equal('unknownJunk' in persisted, false);

    env.storage.set(
      'dsh-codinput.prefs.v3',
      JSON.stringify({ sendHotkey: 'mod+enter', lineBreakHotkey: 'ctrl+enter' }),
    );
    resetPrefsCache();
    const resolved = loadPrefs();
    assert.equal(resolved.sendHotkey, DEFAULT_PREFS.sendHotkey);
    assert.equal(resolved.lineBreakHotkey, DEFAULT_PREFS.lineBreakHotkey);

    assert.equal(BODY_HEIGHT_MIN, 30);
    assert.equal(normalizePrefs({ composerBodyHeight: 10 }).composerBodyHeight, BODY_HEIGHT_MIN);
    assert.equal(normalizePrefs({ composerBodyHeight: 30 }).composerBodyHeight, 30);
    assert.equal(normalizePrefs({ composerBodyHeight: 0 }).composerBodyHeight, null);
    assert.equal(normalizePrefs({ composerBodyHeight: null }).composerBodyHeight, null);
  });

  it('defaults float3d to false, persists booleans & rejects dirty values', () => {
    const { loadPrefs, savePrefs, resetPrefsCache, DEFAULT_PREFS } = mod.prefs;
    assert.equal(DEFAULT_PREFS.float3d, false);
    assert.equal(loadPrefs().float3d, false);

    const on = savePrefs({ float3d: true });
    assert.equal(on.float3d, true);
    assert.equal(loadPrefs().float3d, true);

    env.storage.set('dsh-codinput.prefs.v3', JSON.stringify({ float3d: 'yes' }));
    resetPrefsCache();
    assert.equal(loadPrefs().float3d, false, 'non-boolean float3d must fall back to false');
  });

  it('clamps fontSize & sanitizes fontFamily CSS injection', () => {
    const { normalizePrefs, DEFAULT_PREFS, FONT_SIZE_MIN, FONT_SIZE_MAX } = mod.prefs;
    assert.equal(DEFAULT_PREFS.fontSize, 13);
    assert.equal(normalizePrefs({ fontSize: 5 }).fontSize, FONT_SIZE_MIN);
    assert.equal(normalizePrefs({ fontSize: 99 }).fontSize, FONT_SIZE_MAX);
    assert.equal(normalizePrefs({ fontSize: 15.6 }).fontSize, 16);
    assert.equal(normalizePrefs({ fontSize: Number.NaN }).fontSize, 13);
    assert.equal(normalizePrefs({ fontSize: '16' }).fontSize, 13);
    assert.equal(normalizePrefs({ fontFamily: ';;;' }).fontFamily, DEFAULT_PREFS.fontFamily);
    assert.equal(normalizePrefs({ fontFamily: 'Fira Code; color: red' }).fontFamily, 'Fira Code color: red');
  });
});

// ---------- 3. slotEntry ----------
describe('slotEntry', () => {
  it('listRows preserves multiple id-less entries, dedupes defined ids & skips bad components', () => {
    const { listRows, isRenderableComponent, kitFromBarProps } = mod.slotEntry;
    const A = () => null;
    const B = () => null;
    const C = () => null;
    const D = () => null;
    const rows = listRows([
      { component: A, options: { order: 20 } },
      { component: B, options: { order: 10 } },
      { component: C, options: { id: 'dup', order: 5 } },
      { component: D, options: { id: 'dup', order: 1 } },
      { component: { notRenderable: true }, options: { id: 'bad' } },
    ]);
    assert.deepEqual(
      rows.map((r) => r.component),
      [C, B, A],
      'both id-less entries A and B must survive, duplicate id keeps first, bad component skipped',
    );
    assert.equal(isRenderableComponent(A), true);
    assert.equal(isRenderableComponent({ $$typeof: Symbol.for('react.memo') }), true);
    assert.equal(isRenderableComponent({ $$typeof: Symbol.for('react.element') }), false);

    // kitFromBarProps omits rc.3 bar-only props (variant/disabled/occurrence/retry/registerFileIntake) + caller extras
    const kit = kitFromBarProps(
      {
        variant: 'composer',
        disabled: true,
        occurrence: 'main',
        retry: () => {},
        registerFileIntake: () => () => {},
        sessionId: 's1',
        useTabInfo: () => {},
      },
      ['useTabInfo'],
    );
    assert.deepEqual(kit, { sessionId: 's1' });
  });

  it('entryInjectProps invalidates on generation change, retries failures & bypasses null-token cache', () => {
    const { entryInjectProps, entryInjectFailed } = mod.slotEntry;
    const { stash } = mod.services;

    let binding = undefined;
    let calls = 0;
    let shouldFail = true;
    stash.sessions = {
      binding: (sid) => (sid === 's1' ? binding : undefined),
      scope: () => undefined,
    };
    const entry = {
      inject: (sid) => {
        calls += 1;
        if (shouldFail) throw new Error('transient');
        return { sid, gen: binding?.gen ?? null };
      },
    };

    // binding 为 undefined (token === null) 时不缓存：每次重调用直到会话绑定就绪
    shouldFail = false;
    assert.deepEqual(entryInjectProps(entry, 's1'), { sid: 's1', gen: null });
    assert.deepEqual(entryInjectProps(entry, 's1'), { sid: 's1', gen: null });
    assert.equal(calls, 2);

    // 绑定就绪（gen=1）且失败：同代缓存失败结果，不重复调用
    binding = { gen: 1 };
    shouldFail = true;
    assert.equal(entryInjectFailed(entry, 's1'), true);
    assert.equal(entryInjectProps(entry, 's1'), null);
    assert.equal(calls, 3);

    // 会话绑定换代：重新 inject 并恢复成功
    binding = { gen: 2 };
    shouldFail = false;
    assert.equal(entryInjectFailed(entry, 's1'), false);
    assert.deepEqual(entryInjectProps(entry, 's1'), { sid: 's1', gen: 2 });
    assert.equal(calls, 4);

    // 再次换代（模拟 A -> B -> A）：拿到新代 props
    binding = { gen: 3 };
    assert.deepEqual(entryInjectProps(entry, 's1'), { sid: 's1', gen: 3 });
    assert.equal(calls, 5);
  });

  it('snapshotHookFor keeps subscribe stable & honors selector/eq memoization', () => {
    const { snapshotHookFor } = mod.slotEntry;
    const raw = { a: 1, b: 2 };
    const source = {
      getSnapshot: () => raw,
      subscribe: () => () => {},
    };
    const hook = snapshotHookFor(source);
    assert.equal(typeof hook, 'function');
    assert.equal(snapshotHookFor(source), hook);
    const eq = (x, y) => x.a === y.a;
    const sel = (s) => ({ a: s.a });
    assert.deepEqual(hook(sel, eq), { a: 1 });
  });
});

// ---------- 4. markdown ----------
describe('markdown', () => {
  it('renders footnotes, Obsidian extensions, code highlighting & B5 XSS/spoofing defense', () => {
    const { extractFootnotes } = mod.mdExt;
    const { renderMarkdown } = mod.md;
    const { renderCodeBlock } = mod.mdCode;

    const plain = extractFootnotes('hello\nworld');
    assert.equal(plain.text, 'hello\nworld');
    assert.equal(plain.definitions.length, 0);

    const fn = extractFootnotes(
      'See[^b] then[^a].\n\n```md\n[^c]: ignored\n```\n\n[^a]: First\n[^b]: Second\n  cont\n[^unused]: Drop',
    );
    assert.deepEqual(
      fn.definitions.map((d) => [d.id, d.number, d.body]),
      [
        ['b', 1, 'Second\ncont'],
        ['a', 2, 'First'],
      ],
    );

    const sample = [
      '> [!tip]+ Heads up',
      '> ==mark== and %%hidden%%',
      '',
      '%%',
      'multiline comment',
      '%%',
      '',
      '[[Note|Alias]] ![[pic.png]] @[MySession](dsh-session:abc) ![img|240](https://example.com/a.png)',
    ].join('\n');
    const html = renderMarkdown(sample);
    assert.match(html, /<details class="dci-md-callout" data-callout="tip" data-family="green" open>/);
    assert.match(html, /class="dci-md-callout-chevron"/);
    assert.match(html, /<mark class="dci-md-mark">mark<\/mark>/);
    assert.equal(html.includes('hidden'), false);
    assert.equal(html.includes('multiline comment'), false);
    assert.match(html, /data-dci-wikilink="Note"/);
    assert.match(html, /class="dci-md-embed"/);
    assert.match(html, /data-dci-wire="MySession"/);
    assert.match(html, /width="240"/);

    const hostile =
      '<span data-dci-wire="spoof">x</span> <script>alert(1)</script> [click](javascript:alert(1)) ![](data:image/svg+xml,<svg/>)';
    const safeHtml = renderMarkdown(hostile);
    assert.equal(safeHtml.includes('<span data-dci-wire'), false);
    assert.equal(safeHtml.includes('<script>'), false);
    assert.equal(safeHtml.includes('javascript:'), false);
    assert.equal(safeHtml.includes('<img'), false);

    const tsBlock = renderCodeBlock({ type: 'code', raw: '', text: 'const x = 1;', lang: 'ts' });
    assert.match(tsBlock, /class="hljs language-ts"/);
    assert.match(tsBlock, /<span class="hljs-keyword">const<\/span>/);
    const vueBlock = renderCodeBlock({ type: 'code', raw: '', text: '<template><div/></template>', lang: 'vue' });
    assert.match(vueBlock, /class="hljs language-xml"/);
    const mermaidBlock = renderCodeBlock({ type: 'code', raw: '', text: 'graph TD; A-->B;', lang: 'mermaid' });
    assert.match(mermaidBlock, /data-dci-md-mermaid="/);
    assert.match(mermaidBlock, /data-dci-md-state="pending"/);
  });

  it('extensions: handles CRLF footnotes, [!constructor], multi-backtick masking, callout inline title, image alt _ & link rel', () => {
    const { extractFootnotes } = mod.mdExt;
    const { renderMarkdown } = mod.md;

    const crlf = 'See[^b] then[^a].\r\n\r\n[^a]: First\r\n[^b]: Second\r\n  cont\r\n';
    const fn = extractFootnotes(crlf);
    assert.equal(fn.text.includes('\r'), false);
    assert.deepEqual(
      fn.definitions.map((d) => [d.id, d.number, d.body]),
      [
        ['b', 1, 'Second\ncont'],
        ['a', 2, 'First'],
      ],
    );
    const fnHtml = renderMarkdown(crlf);
    assert.match(fnHtml, /<span class="dci-md-fnnum">1\.<\/span>/);
    assert.match(fnHtml, /<span class="dci-md-fnnum">2\.<\/span>/);

    // multi-backtick & %%...%% masking + info string with backtick is not a fence
    const masked = extractFootnotes(
      '```js`inline`\n[^a]\n``code [^b]`` %%comment [^c]%% real[^d]\n\n[^a]: ok\n[^b]: no\n[^c]: no\n[^d]: yes',
    );
    assert.deepEqual(
      masked.definitions.map((d) => d.id),
      ['a', 'd'],
    );

    // > [!constructor] / toString / valueOf never hit Object.prototype
    const protoCallout = renderMarkdown('> [!constructor]\n> safe\n\n> [!toString] Custom\n> ok');
    assert.match(protoCallout, /data-callout="constructor"/);
    assert.match(protoCallout, /Constructor/);
    assert.match(protoCallout, /Custom/);

    // callout inline title & collapsible chevron
    const inlineTitle = renderMarkdown('>  [!note]- **Bold** `title`\n> body');
    assert.match(inlineTitle, /<strong>Bold<\/strong> <code>title<\/code>/);
    assert.match(inlineTitle, /class="dci-md-callout-chevron"/);

    // image alt preserves _ / * / ~ / ` and width >= 1
    const imgAlt = renderMarkdown('![my_pic*1~2|200](https://example.com/a.png) ![zero|0](https://example.com/b.png)');
    assert.match(imgAlt, /alt="my_pic\*1~2"/);
    assert.match(imgAlt, /width="200"/);
    assert.equal(imgAlt.includes('width="0"'), false);

    // rel="noopener noreferrer" only on https?:// external links
    const links = renderMarkdown('[mail](mailto:a@b.com) [ext](https://example.com)');
    assert.equal(/mailto:a@b\.com"[^>]*rel=/.test(links), false);
    assert.match(links, /https:\/\/example\.com"[^>]*target="_blank" rel="noopener noreferrer"/);
  });

  it('math: supports single-line/multi-line $$, $a\\\\$, skips $5 and $10 & falls back on invalid TeX', () => {
    const { mathMarkedExtensions, activateMath } = mod.mdMath;
    const { renderMarkdown, registerMarkdownExtension } = mod.md;
    const off = registerMarkdownExtension({
      name: 'unit-math',
      marked: { extensions: mathMarkedExtensions },
      allowAttrs: ['data-dci-md-math', 'data-dci-md-display'],
    });
    try {
      const single = renderMarkdown('$$a$$ + $$b$$');
      const matches = [...single.matchAll(/data-dci-md-math="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(matches.length >= 1, true);
      assert.match(renderMarkdown('$$a$$\n\n$$b$$'), /data-dci-md-display="1"[\s\S]*data-dci-md-display="1"/);

      const multi = renderMarkdown('$$\na + b\n$$');
      assert.match(multi, /data-dci-md-display="1"/);

      const backslash = renderMarkdown('Look $a\\\\$ end');
      assert.match(backslash, /data-dci-md-display="0"/);

      const currency = renderMarkdown('Cost is $5 and $10 today');
      assert.equal(currency.includes('data-dci-md-math'), false);

      // KaTeX error fallback on invalid TeX
      const fakeNode = {
        classes: new Set(),
        attrs: new Map([
          ['data-dci-md-math', mod.mdHeavyShared.encodeBase64Utf8('\\definitelyInvalidCommand')],
          ['data-dci-md-display', '0'],
        ]),
        innerHTML: '',
        textContent: '',
        classList: {
          contains(c) {
            return fakeNode.classes.has(c);
          },
          add(c) {
            fakeNode.classes.add(c);
          },
        },
        getAttribute(k) {
          return fakeNode.attrs.get(k) ?? null;
        },
        setAttribute(k, v) {
          fakeNode.attrs.set(k, v);
        },
      };
      activateMath({ querySelectorAll: () => [fakeNode] });
      assert.equal(fakeNode.classes.has('dci-md-math-error'), true);
      assert.equal(fakeNode.textContent, '\\definitelyInvalidCommand');
      assert.ok((fakeNode.attrs.get('title') ?? '').length > 0);
    } finally {
      off();
    }
  });

  it('mermaid: parses %/4-8 hex colors, detects theme, renders placeholder & disposes cleanly', () => {
    const { parseCssColor, detectHostTheme, renderMermaidBlock, disposeMermaid } = mod.mdMermaid;

    assert.deepEqual(parseCssColor('#abc'), { r: 170, g: 187, b: 204 });
    assert.deepEqual(parseCssColor('#f0a8'), { r: 255, g: 0, b: 170 });
    assert.deepEqual(parseCssColor('#11223344'), { r: 17, g: 34, b: 51 });
    assert.deepEqual(parseCssColor('rgb(100% 50% 0%)'), { r: 255, g: 127.5, b: 0 });
    assert.deepEqual(parseCssColor('rgba(100%, 0%, 50%, 0.5)'), { r: 255, g: 0, b: 127.5 });
    assert.equal(parseCssColor('not-a-color'), null);

    const prevDoc = globalThis.document;
    try {
      globalThis.document = {
        documentElement: {
          getAttribute: (name) => (name === 'data-theme' ? 'dark' : null),
          classList: { contains: () => false },
        },
      };
      assert.equal(detectHostTheme(), 'dark');
      globalThis.document.documentElement.getAttribute = () => 'light';
      assert.equal(detectHostTheme(), 'default');
    } finally {
      globalThis.document = prevDoc;
    }

    const block = renderMermaidBlock('graph TD\nA-->B');
    assert.match(block, /data-dci-md-mermaid="/);
    assert.match(block, /data-dci-md-state="pending"/);
    assert.match(block, /graph TD\nA--&gt;B/);
    disposeMermaid();
  });

  it('mermaid: detectHostTheme falls back to CSS luminance & matchMedia', () => {
    const { detectHostTheme } = mod.mdMermaid;
    const prevDoc = globalThis.document;
    const prevGetComputedStyle = globalThis.window.getComputedStyle;
    const prevMatchMedia = globalThis.matchMedia;
    try {
      globalThis.document = {
        documentElement: {
          getAttribute: () => null,
          classList: { contains: () => false },
        },
      };
      globalThis.window.getComputedStyle = () => ({
        getPropertyValue: () => '#f8fafc',
      });
      globalThis.getComputedStyle = globalThis.window.getComputedStyle;
      assert.equal(detectHostTheme(), 'dark');

      globalThis.window.getComputedStyle = () => ({
        getPropertyValue: () => 'rgb(10%, 10%, 10%)',
      });
      globalThis.getComputedStyle = globalThis.window.getComputedStyle;
      assert.equal(detectHostTheme(), 'default');

      globalThis.window.getComputedStyle = () => ({ getPropertyValue: () => '' });
      globalThis.getComputedStyle = globalThis.window.getComputedStyle;
      globalThis.matchMedia = () => ({ matches: true });
      assert.equal(detectHostTheme(), 'dark');
    } finally {
      globalThis.document = prevDoc;
      globalThis.window.getComputedStyle = prevGetComputedStyle;
      delete globalThis.getComputedStyle;
      globalThis.matchMedia = prevMatchMedia;
    }
  });

  it('code: guards constructor alias, removes objective-c & omits empty language class', () => {
    const { resolveHighlightLanguage, renderCodeBlock } = mod.mdCode;
    assert.equal(resolveHighlightLanguage('constructor'), '');
    assert.equal(resolveHighlightLanguage('toString'), '');
    assert.equal(resolveHighlightLanguage('objective-c'), '');
    assert.equal(resolveHighlightLanguage('ts'), 'ts');

    const unknownBlock = renderCodeBlock({ type: 'code', raw: '', text: 'plain', lang: 'unknown_lang' });
    assert.match(unknownBlock, /<pre class="dci-md-pre"><code>plain<\/code><\/pre>/);
    assert.equal(unknownBlock.includes('class=""'), false);
    assert.equal(unknownBlock.includes('hljs '), false);
  });

  it('heavy-shared: roundtrips UTF-8 base64 & validates language class tokens', () => {
    const { encodeBase64Utf8, decodeBase64Utf8, safeLanguageClass } = mod.mdHeavyShared;

    const sample = `Hello 世界 🚀 ${'x'.repeat(40_000)}`;
    const encoded = encodeBase64Utf8(sample);
    assert.equal(decodeBase64Utf8(encoded), sample);
    assert.equal(decodeBase64Utf8('!!!not-base64!!!'), '');
    assert.equal(safeLanguageClass('TypeScript'), 'typescript');
    assert.equal(safeLanguageClass('bad lang!'), '');
  });

  it('sanitize: validates safe URLs & escapes HTML entities', () => {
    const { isSafeHref, isHttpImageUrl, escapeHtml } = mod.mdSanitize;

    assert.equal(isSafeHref('https://example.com'), true);
    assert.equal(isSafeHref('mailto:user@example.com'), true);
    assert.equal(isSafeHref('#fn-1'), true);
    assert.equal(isSafeHref('javascript:alert(1)'), false);
    assert.equal(isSafeHref('https:relative'), false);
    assert.equal(isHttpImageUrl('http://example.com/a.png'), true);
    assert.equal(isHttpImageUrl('data:image/png;base64,AA=='), false);
    assert.equal(escapeHtml(`<a href="x&y">'z'</a>`), '&lt;a href=&quot;x&amp;y&quot;&gt;&#39;z&#39;&lt;/a&gt;');
  });

  it('user-chips: enforces word boundaries, skips empty labels & resolves file/folder/slash ranges', () => {
    const { sessionLabelRanges, genericTokenRanges } = mod.mdUserChips;

    assert.deepEqual(sessionLabelRanges('email@Plan user@Plan @Planner @Plan ok (@Plan)', ['Plan', '']), [
      { start: 30, end: 35, kind: 'session', label: '@Plan', display: 'Plan', clickable: false },
      { start: 40, end: 45, kind: 'session', label: '@Plan', display: 'Plan', clickable: false },
    ]);
    assert.deepEqual(genericTokenRanges('run /skill1 /unknown @"my dir/a.ts" @src/', ['skill1']), [
      { start: 4, end: 11, kind: 'slash', label: '/skill1', display: '/skill1', clickable: true },
      { start: 21, end: 35, kind: 'file', label: '@"my dir/a.ts"', display: 'a.ts', clickable: true },
      { start: 36, end: 41, kind: 'folder', label: '@src/', display: 'src', clickable: true },
    ]);
  });
});

// ---------- 5. overlay-host ----------
describe('overlay-host', () => {
  it('buildCandidates & choosePlacement place overlay in best fitting of four directions', () => {
    const { buildCandidates, choosePlacement } = mod.overlayHost;
    const vp = { vw: 1200, vh: 800 };
    const natural = { wide: 240, side: 240, wideWidth: 500, sideWidth: 320, cap: 400 };

    // 卡片在底部：上方空间充足 → top
    const bottomCard = { left: 350, top: 620, right: 850, bottom: 760, width: 500, height: 140 };
    assert.equal(buildCandidates(bottomCard, natural, vp).length, 4);
    const placedTop = choosePlacement(bottomCard, natural, vp);
    assert.equal(placedTop.side, 'top');
    assert.equal(placedTop.maxHeight, 240);

    // 卡片在顶部：下方空间充足 → bottom
    const topCard = { left: 350, top: 20, right: 850, bottom: 160, width: 500, height: 140 };
    const placedBottom = choosePlacement(topCard, natural, vp);
    assert.equal(placedBottom.side, 'bottom');

    // 上下都不够、右侧宽敞 → right
    const tallCard = { left: 60, top: 40, right: 560, bottom: 760, width: 500, height: 720 };
    const placedRight = choosePlacement(tallCard, natural, vp);
    assert.equal(placedRight.side, 'right');
    assert.ok(placedRight.left >= 560);

    // 卡片贴右且左侧宽敞 → left
    const rightCard = { left: 640, top: 40, right: 1140, bottom: 760, width: 500, height: 720 };
    const placedLeft = choosePlacement(rightCard, natural, vp);
    assert.equal(placedLeft.side, 'left');
    assert.ok(placedLeft.left + placedLeft.width <= 640);
  });
});

// ---------- 6. sideinput & barinject ----------
describe('sideinput & barinject', () => {
  it('handles owner election & identity-guarded cleanup', () => {
    const { claimSidebarInput, isSidebarCarryOwner, isSidebarInputCarried } = mod.sideinput;
    const { setBarInjected, getBarInjected, clearBarInjected } = mod.barinject;

    const c1 = claimSidebarInput('sA', { visible: false, expanded: true });
    const c2 = claimSidebarInput('sA', { visible: true, expanded: true });
    assert.equal(isSidebarInputCarried('sA'), true);
    assert.equal(isSidebarCarryOwner('sA', c2.token), true, 'visible pane should win ownership');
    assert.equal(isSidebarCarryOwner('sA', c1.token), false);
    c2.release();
    assert.equal(isSidebarCarryOwner('sA', c1.token), true);
    c1.release();
    assert.equal(isSidebarInputCarried('sA'), false);

    const f1 = { occurrence: 'main' };
    const f2 = { occurrence: 'embedded' };
    setBarInjected('sA', f1);
    setBarInjected('sA', f2);
    clearBarInjected('sA', f1);
    assert.equal(getBarInjected('sA'), f2);
    clearBarInjected('sA', f2);
    assert.equal(getBarInjected('sA'), undefined);
  });
});

// ---------- 7. float3d, float-dock & float-flip ----------
describe('float3d, float-dock & float-flip', () => {
  it('float3d: spherical wrap symmetry, drag inertia, spring settle & reduced-motion snap', () => {
    const {
      MAX_SPHERE_ROT_X,
      MAX_SPHERE_ROT_Y,
      MAX_INERTIA_ROT_X,
      MAX_INERTIA_ROT_Y,
      DRAG_LIFT_Z,
      computeSphericalTarget,
      computeDragInertia,
      createFloat3dState,
      recordDragVelocity,
      stepFloat3dSpring,
      poseFromState,
    } = mod.float3d;
    const vp = { vw: 1440, vh: 900 };

    const center = computeSphericalTarget({ x: 360, y: 330, w: 720, h: 240 }, vp);
    assert.equal(center.rotX, 0);
    assert.equal(center.rotY, 0);
    assert.equal(center.z, 0);

    const left = computeSphericalTarget({ x: 12, y: 330, w: 720, h: 240 }, vp);
    const right = computeSphericalTarget({ x: 708, y: 330, w: 720, h: 240 }, vp);
    assert.ok(left.rotY > 0 && left.rotY < MAX_SPHERE_ROT_Y);
    assert.ok(Math.abs(left.rotY + right.rotY) < 1e-9);
    assert.ok(left.z > 0 && Math.abs(left.z - right.z) < 1e-9);

    const top = computeSphericalTarget({ x: 360, y: 12, w: 720, h: 240 }, vp);
    const bottom = computeSphericalTarget({ x: 360, y: 648, w: 720, h: 240 }, vp);
    assert.ok(top.rotX < 0 && top.rotX > -MAX_SPHERE_ROT_X);
    assert.ok(Math.abs(top.rotX + bottom.rotX) < 1e-9);

    const inertia = computeDragInertia(1800, 1800);
    assert.ok(inertia.rotY > 0 && inertia.rotY < MAX_INERTIA_ROT_Y);
    assert.ok(inertia.rotX < 0 && inertia.rotX > -MAX_INERTIA_ROT_X);
    const extreme = computeDragInertia(1e6, -1e6);
    assert.ok(extreme.rotY <= MAX_INERTIA_ROT_Y && extreme.rotX <= MAX_INERTIA_ROT_X);

    const box = { x: 708, y: 12, w: 720, h: 240 };
    const state = createFloat3dState({ dragging: true });
    recordDragVelocity(state, 40, -20, 0.016);
    for (let i = 0; i < 20; i += 1) {
      assert.equal(stepFloat3dSpring(state, box, vp, 1 / 60, false), false);
    }
    assert.ok(state.lift > 0.5 && state.z > DRAG_LIFT_Z * 0.5);

    state.dragging = false;
    let settled = false;
    for (let i = 0; i < 240; i += 1) {
      if (stepFloat3dSpring(state, box, vp, 1 / 60, false)) {
        settled = true;
        break;
      }
    }
    assert.equal(settled, true);
    const resting = computeSphericalTarget(box, vp);
    assert.ok(Math.abs(state.rotX - resting.rotX) < 1e-6);
    assert.ok(Math.abs(state.rotY - resting.rotY) < 1e-6);
    assert.equal(state.lift, 0);

    const poseRight = poseFromState(state, box, vp);
    assert.ok(poseRight.shadowX > 0);
    assert.ok(poseRight.rimX > 0);
    assert.ok(poseRight.glareX >= 8 && poseRight.glareX <= 92);

    const rmState = createFloat3dState({ dragging: true });
    recordDragVelocity(rmState, 80, 80, 0.016);
    const rmSettled = stepFloat3dSpring(rmState, box, vp, 1 / 60, true);
    assert.equal(rmSettled, true);
    assert.equal(rmState.lift, 0);
    assert.equal(rmState.rotX, resting.rotX);
    assert.equal(rmState.rotY, resting.rotY);
  });

  it('float3d: parseCssTransformPlane, parseTransformOrigin & projective unprojectFloat3dPoint', () => {
    const { parseCssTransformPlane, parseTransformOrigin, unprojectFloat3dPoint } = mod.float3d;

    assert.equal(parseCssTransformPlane(''), null);
    assert.equal(parseCssTransformPlane('none'), null);
    assert.equal(parseCssTransformPlane('matrix(1, 0, 0, 1, 0, 0)'), null);
    assert.equal(parseCssTransformPlane('matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)'), null);
    assert.equal(parseCssTransformPlane('matrix(1, 2)'), null);
    assert.equal(parseCssTransformPlane('matrix3d(1, NaN, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)'), null);

    const m2d = parseCssTransformPlane('matrix(0.985, 0, 0, 0.985, 10, -20)');
    assert.deepEqual(m2d, { m11: 0.985, m12: 0, m14: 0, m21: 0, m22: 0.985, m24: 0, m41: 10, m42: -20, m44: 1 });

    assert.deepEqual(parseTransformOrigin('360px 120px', 720, 240), { x: 360, y: 120 });
    assert.deepEqual(parseTransformOrigin('360px 120px 0px', 720, 240), { x: 360, y: 120 });
    assert.deepEqual(parseTransformOrigin('50% 25%', 720, 240), { x: 360, y: 60 });
    assert.deepEqual(parseTransformOrigin('auto', 720, 240), { x: 360, y: 120 });

    const mul4 = (A, B) => {
      const out = new Array(16).fill(0);
      for (let col = 0; col < 4; col += 1) {
        for (let row = 0; row < 4; row += 1) {
          let sum = 0;
          for (let k = 0; k < 4; k += 1) sum += A[k * 4 + row] * B[col * 4 + k];
          out[col * 4 + row] = sum;
        }
      }
      return out;
    };
    const make3dCss = (d, tz, rxDeg, ryDeg) => {
      const rx = (rxDeg * Math.PI) / 180;
      const ry = (ryDeg * Math.PI) / 180;
      const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / d, 0, 0, 0, 1];
      const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, tz, 1];
      const Rx = [1, 0, 0, 0, 0, Math.cos(rx), Math.sin(rx), 0, 0, -Math.sin(rx), Math.cos(rx), 0, 0, 0, 0, 1];
      const Ry = [Math.cos(ry), 0, -Math.sin(ry), 0, 0, 1, 0, 0, Math.sin(ry), 0, Math.cos(ry), 0, 0, 0, 0, 1];
      const M = mul4(mul4(P, T), mul4(Rx, Ry));
      return { M, css: `matrix3d(${M.map((n) => n.toExponential(12)).join(', ')})` };
    };

    const originX = 500;
    const originY = 300;
    for (const [rx, ry, tz] of [
      [7.5, 9.5, 8],
      [-12, 15, 32],
    ]) {
      const { M, css } = make3dCss(1150, tz, rx, ry);
      const plane = parseCssTransformPlane(css);
      assert.ok(plane !== null);
      for (const u of [-320, -100, 0, 180, 320]) {
        for (const v of [-140, -40, 0, 60, 140]) {
          const xp = M[0] * u + M[4] * v + M[12];
          const yp = M[1] * u + M[5] * v + M[13];
          const wp = M[3] * u + M[7] * v + M[15];
          const screenX = originX + xp / wp;
          const screenY = originY + yp / wp;
          const back = unprojectFloat3dPoint(screenX, screenY, originX, originY, plane);
          assert.ok(back !== null);
          assert.ok(Math.abs(back.x - (originX + u)) < 1e-6);
          assert.ok(Math.abs(back.y - (originY + v)) < 1e-6);
        }
      }
    }

    assert.equal(
      unprojectFloat3dPoint(100, 100, 0, 0, { m11: 0, m12: 0, m14: 0, m21: 0, m22: 0, m24: 0, m41: 0, m42: 0, m44: 1 }),
      null,
    );
    assert.equal(
      unprojectFloat3dPoint(100, 100, 0, 0, { m11: 1, m12: 0, m14: 0, m21: 0, m22: 1, m24: 0, m41: 0, m42: 0, m44: -1 }),
      null,
    );
  });

  it('float-dock: dock zone bounds, visual box clamping, 0x0/non-finite guards & release outcomes', () => {
    const {
      computeDockZone,
      isPointInDockZone,
      computeDockVisualBox,
      resolveDockHintPhase,
      resolveReleaseOutcome,
    } = mod.floatDock;

    const seat = { left: 260, right: 1180, top: 820, bottom: 884 };
    const zone = computeDockZone(seat, 1440, 900);
    assert.deepEqual(zone, { left: 220, right: 1220, top: 600, bottom: 900 });
    assert.equal(isPointInDockZone(720, 750, zone), true);
    assert.equal(isPointInDockZone(720, 500, zone), false);
    assert.equal(isPointInDockZone(100, 750, zone), false);

    const visual = computeDockVisualBox(seat, zone, 1440, 900);
    assert.equal(visual.width, 760);
    assert.equal(visual.left, 340);
    assert.ok(visual.top >= 12 && visual.top + visual.height <= 900 - 12);

    const visualAboveStats = computeDockVisualBox(seat, zone, 1440, 900, 868);
    assert.equal(visualAboveStats.top + visualAboveStats.height, 866);
    assert.ok(visualAboveStats.top < visual.top);
    const visualAboveWrappedStats = computeDockVisualBox(seat, zone, 1440, 900, 840);
    assert.equal(visualAboveWrappedStats.top + visualAboveWrappedStats.height, 838);

    const narrow = computeDockVisualBox(null, computeDockZone(null, 320, 500), 320, 500);
    assert.equal(narrow.left, 12);
    assert.equal(narrow.width, 296);

    // 0x0 seat & non-finite guards
    const zeroSeatZone = computeDockZone({ left: 0, right: 0, top: 0, bottom: 0 }, Number.NaN, Number.POSITIVE_INFINITY);
    assert.ok(Number.isFinite(zeroSeatZone.left) && Number.isFinite(zeroSeatZone.bottom));
    const zeroBox = computeDockVisualBox({ left: 0, right: 0, top: 0, bottom: 0 }, zeroSeatZone, 800, 600, Number.NaN);
    assert.ok(zeroBox.width > 0 && Number.isFinite(zeroBox.left) && Number.isFinite(zeroBox.top));
    const nanSeatZone = computeDockZone({ left: Number.NaN, right: Number.NaN, top: 0, bottom: Number.NaN }, 1000, 800);
    assert.deepEqual(nanSeatZone, { left: -40, right: 1040, top: 500, bottom: 800 });

    assert.equal(resolveDockHintPhase(false, true, false), 'pulling');
    assert.equal(resolveDockHintPhase(false, false, true), 'idle');
    assert.equal(resolveDockHintPhase(false, true, true), 'armed');
    assert.equal(resolveDockHintPhase(true, true, true), 'armed');
    assert.equal(resolveDockHintPhase(true, false, true), 'idle');

    assert.equal(resolveReleaseOutcome(false, false), 'enter-float');
    assert.equal(resolveReleaseOutcome(false, true), 'cancel-detach');
    assert.equal(resolveReleaseOutcome(true, true), 'dock');
    assert.equal(resolveReleaseOutcome(true, false), 'move-float');
  });

  it('float-flip: delta filtering, adaptive duration, seat scale & dock card magnetic delta', () => {
    const {
      computeFlipDelta,
      computeFlipDuration,
      computeSeatEnterScale,
      computeDockCardDelta,
    } = mod.floatFlip;
    assert.equal(computeFlipDelta(500, 672), -172);
    assert.equal(computeFlipDelta(672, 500), 172);
    assert.equal(computeFlipDelta(500, 501), 0);
    assert.equal(computeFlipDelta(100, 900), 0);
    assert.equal(computeFlipDelta(100, 700, 900), -600);
    assert.equal(computeFlipDelta(Number.NaN, 500), 0);

    const dSmall = computeFlipDuration(25);
    const dMed = computeFlipDuration(150);
    const dLarge = computeFlipDuration(500);
    assert.ok(dSmall >= 240 && dSmall <= dMed && dMed <= dLarge && dLarge <= 380);
    assert.equal(computeFlipDuration(0), 260);
    assert.equal(computeFlipDuration(Number.NaN), 260);

    assert.ok(Math.abs(computeSeatEnterScale(30, 180) - 30 / 180) < 1e-6);
    assert.equal(computeSeatEnterScale(0, 180), 0.02);
    assert.equal(computeSeatEnterScale(180, 30), 1);
    assert.equal(computeSeatEnterScale(180, 181), 1);
    assert.equal(computeSeatEnterScale(Number.NaN, 180), 1);

    const dock = computeDockCardDelta(
      { left: 320, top: 480, width: 700, height: 150 },
      { left: 340, top: 600, width: 760, height: 150 },
    );
    assert.ok(dock !== null);
    assert.equal(dock.dx, -50);
    assert.equal(dock.dy, -120);
    assert.ok(dock.scale >= 0.92 && dock.scale <= 1);

    const belowSeat = computeDockCardDelta(
      { left: 340, top: 680, width: 820, height: 150 },
      { left: 340, top: 600, width: 760, height: 150 },
    );
    assert.deepEqual(belowSeat, { dx: 30, dy: 0, scale: 1 });

    const clamped = computeDockCardDelta(
      { left: 0, top: 0, width: 360, height: 140 },
      { left: 800, top: 700, width: 900, height: 150 },
    );
    assert.ok(clamped !== null);
    assert.equal(clamped.dx, -320);
    assert.equal(clamped.dy, -280);
    assert.equal(clamped.scale, 0.92);

    assert.equal(
      computeDockCardDelta(
        { left: 340, top: 600, width: 760, height: 150 },
        { left: 340.3, top: 600.2, width: 760, height: 150 },
      ),
      null,
    );
  });
});

// ---------- 8. cm & attachments ----------
describe('cm & attachments', () => {
  it('dragHasFiles & EditorView drop handler blocks file drops without stopping propagation', () => {
    const { dragHasFiles } = mod.attachments;
    const { createEditorExtensions } = mod.cm;
    const { EditorState } = mod;

    assert.equal(dragHasFiles(null), false);
    assert.equal(dragHasFiles({ types: ['text/plain'] }), false);
    assert.equal(dragHasFiles({ types: ['Files'] }), true);
    assert.equal(dragHasFiles({ types: ['Files', 'text/html', 'text/plain'] }), true);

    const extensions = createEditorExtensions({
      lineNumbers: false,
      fontFamily: 'monospace',
      placeholder: '',
      editable: true,
    });
    EditorState.create({ doc: 'draft:', extensions });
    const dropHandlers = extensions
      .flat(Infinity)
      .map((ext) => ext?.domEventHandlers?.drop)
      .filter((fn) => typeof fn === 'function');
    assert.ok(dropHandlers.length >= 1);

    const runDrop = (dataTransfer) => {
      let stopped = 0;
      const event = {
        dataTransfer,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          stopped += 1;
        },
      };
      const handled = dropHandlers.some((fn) => fn(event, null) === true);
      return { handled, stopped };
    };

    assert.deepEqual(runDrop({ types: ['Files'] }), { handled: true, stopped: 0 });
    assert.deepEqual(runDrop({ types: ['Files', 'text/html', 'text/plain'] }), { handled: true, stopped: 0 });
    assert.deepEqual(runDrop({ types: ['text/plain'] }), { handled: false, stopped: 0 });
    assert.deepEqual(runDrop(null), { handled: false, stopped: 0 });
  });

  it('WeakMap isolates concurrent multi-view hooks & guards stale cleanup', () => {
    const { createEditorExtensions, setEditorHooks, clearEditorHooks } = mod.cm;
    const extensions = createEditorExtensions({
      lineNumbers: false,
      fontFamily: 'monospace',
      placeholder: '',
      editable: true,
    });
    const keydownHandlers = extensions
      .flat(Infinity)
      .map((ext) => ext?.domEventHandlers?.keydown)
      .filter((fn) => typeof fn === 'function');
    assert.ok(keydownHandlers.length >= 1);
    const dispatchKeydown = (view, event) => keydownHandlers.some((fn) => fn(event, view) === true);

    const view1 = { id: 1 };
    const view2 = { id: 2 };
    const hits = [];
    const h1 = {
      onKeydown: () => {
        hits.push('v1');
        return true;
      },
      onLocalChange: () => {},
      onCaret: () => {},
      onCompositionChange: () => {},
      onFocusChange: () => {},
    };
    const h1New = { ...h1, onKeydown: () => { hits.push('v1-new'); return true; } };
    const h2 = { ...h1, onKeydown: () => { hits.push('v2'); return true; } };

    setEditorHooks(view1, h1);
    setEditorHooks(view2, h2);
    assert.equal(dispatchKeydown(view1, {}), true);
    assert.equal(dispatchKeydown(view2, {}), true);
    assert.deepEqual(hits, ['v1', 'v2']);

    // 视图1 替换新 hooks 后，旧 hooks 的卸载清理不得误删新 hooks，也不影响视图2
    setEditorHooks(view1, h1New);
    clearEditorHooks(view1, h1);
    assert.equal(dispatchKeydown(view1, {}), true);
    assert.deepEqual(hits, ['v1', 'v2', 'v1-new']);

    clearEditorHooks(view1, h1New);
    assert.equal(dispatchKeydown(view1, {}), false);
    assert.equal(dispatchKeydown(view2, {}), true);
    clearEditorHooks(view2, h2);
  });

  it('installEditor3dCompat flattens measure, unprojects coords, guards nesting & cleans up', () => {
    const { installEditor3dCompat } = mod.cm;
    const prevGetComputedStyle = globalThis.window.getComputedStyle;
    try {
      let float3dActive = true;
      const surfaceListeners = new Map();
      const stage = {
        style: { transform: '' },
        offsetWidth: 720,
        offsetHeight: 240,
        getBoundingClientRect() {
          return this.style.transform === 'none'
            ? { left: 100, top: 80, width: 720, height: 240 }
            : { left: 95, top: 75, width: 730, height: 250 };
        },
        closest(sel) {
          if (sel === '.dci-float[data-float-3d="true"]') return float3dActive ? {} : null;
          return null;
        },
      };
      const surface = {
        addEventListener(type, fn) {
          if (!surfaceListeners.has(type)) surfaceListeners.set(type, new Set());
          surfaceListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          surfaceListeners.get(type)?.delete(fn);
        },
      };
      const host = {
        isConnected: true,
        closest(sel) {
          if (sel === '.dci-float-stage') return stage;
          if (sel === '.dci-float .dci-surface') return surface;
          return null;
        },
      };

      globalThis.window.getComputedStyle = () => ({ transform: 'matrix(2, 0, 0, 2, 0, 0)', transformOrigin: '360px 120px' });

      let measureCount = 0;
      let requestMeasureCount = 0;
      const seenTransformsInMeasure = [];
      const seenCoords = [];
      const origMeasure = function () {
        measureCount += 1;
        seenTransformsInMeasure.push(stage.style.transform);
      };
      const origPosAtCoords = function (coords) {
        seenCoords.push({ fn: 'posAtCoords', x: coords.x, y: coords.y, transform: stage.style.transform });
        return 42;
      };
      const origPosAndSideAtCoords = function (coords) {
        this.measure(false);
        seenCoords.push({ fn: 'posAndSideAtCoords', x: coords.x, y: coords.y, transform: stage.style.transform });
        return { pos: 42, assoc: 1 };
      };
      const origMoveVertically = function (start) {
        seenTransformsInMeasure.push(`moveV:${stage.style.transform}`);
        return start;
      };
      const origMoveToLineBoundary = function (start) {
        this.posAtCoords({ x: 500, y: 240 });
        return start;
      };

      const view = {
        measure: origMeasure,
        posAtCoords: origPosAtCoords,
        posAndSideAtCoords: origPosAndSideAtCoords,
        moveVertically: origMoveVertically,
        moveToLineBoundary: origMoveToLineBoundary,
        requestMeasure: () => {
          requestMeasureCount += 1;
        },
      };

      const dispose = installEditor3dCompat(view, host);
      view.measure();
      assert.equal(measureCount, 1);
      assert.equal(seenTransformsInMeasure[0], 'none');
      assert.equal(stage.style.transform, '');

      dispose();
      const throwingOrigMeasure = function () {
        assert.equal(stage.style.transform, 'none');
        throw new Error('boom');
      };
      const viewThrow = { ...view, measure: throwingOrigMeasure };
      const disposeThrow = installEditor3dCompat(viewThrow, host);
      assert.throws(() => viewThrow.measure(), /boom/);
      assert.equal(stage.style.transform, '');
      disposeThrow();

      view.measure = origMeasure;
      const dispose2 = installEditor3dCompat(view, host);
      assert.equal(view.posAtCoords({ x: 560, y: 240 }), 42);
      assert.deepEqual(seenCoords.at(-1), { fn: 'posAtCoords', x: 510, y: 220, transform: 'none' });
      assert.equal(stage.style.transform, '');

      assert.deepEqual(view.posAndSideAtCoords({ x: 560, y: 240 }), { pos: 42, assoc: 1 });
      assert.deepEqual(seenCoords.at(-1), { fn: 'posAndSideAtCoords', x: 510, y: 220, transform: 'none' });
      assert.equal(stage.style.transform, '');

      view.moveVertically('sel', true);
      assert.equal(seenTransformsInMeasure.at(-1), 'moveV:none');
      assert.equal(stage.style.transform, '');

      view.moveToLineBoundary('sel', true);
      assert.deepEqual(seenCoords.at(-1), { fn: 'posAtCoords', x: 500, y: 240, transform: 'none' });
      assert.equal(stage.style.transform, '');

      float3dActive = false;
      stage.style.transform = 'untouched';
      view.posAtCoords({ x: 560, y: 240 });
      assert.deepEqual(seenCoords.at(-1), { fn: 'posAtCoords', x: 560, y: 240, transform: 'untouched' });
      assert.equal(stage.style.transform, 'untouched');
      float3dActive = true;
      stage.style.transform = '';

      for (const fn of surfaceListeners.get('animationend') ?? []) {
        fn({ animationName: 'other-anim' });
        fn({ animationName: 'dci-detach-pop' });
      }
      assert.equal(requestMeasureCount, 1);

      dispose2();
      assert.equal(surfaceListeners.get('animationend').size, 0);
      assert.equal(view.measure, origMeasure);
      assert.equal(view.posAtCoords, origPosAtCoords);
      assert.equal(view.posAndSideAtCoords, origPosAndSideAtCoords);
      assert.equal(view.moveVertically, origMoveVertically);
      assert.equal(view.moveToLineBoundary, origMoveToLineBoundary);
    } finally {
      globalThis.window.getComputedStyle = prevGetComputedStyle;
    }
  });
});

// ---------- 9. userTextMarkdownRule ----------
describe('userTextMarkdownRule', () => {
  it('matches user bubble text, tracks facts & skips QueueDock/Goal inputs', () => {
    const { USER_TEXT_MARKDOWN_ID, userTextMarkdownRule } = mod.userMsgMd;
    const rule = userTextMarkdownRule();
    assert.equal(rule.id, USER_TEXT_MARKDOWN_ID);
    assert.ok(rule.order < -10);

    const makeCtx = (facts) => {
      const reads = [];
      return {
        reads,
        context: {
          read(key) {
            reads.push(key);
            return facts[key];
          },
        },
      };
    };

    const normal = makeCtx({ sessionLabels: ['Session A', '', 42, 'Session B'], skillNames: ['commit', '', null] });
    const text = '# Hello\n\n@Session A /commit';
    assert.deepEqual(rule.match(text, 0, normal.context), {
      id: USER_TEXT_MARKDOWN_ID,
      start: 0,
      end: text.length,
      data: { sessionLabels: ['Session A', 'Session B'], skillNames: ['commit'] },
    });
    assert.ok(normal.reads.includes('sessionLabels') && normal.reads.includes('skillNames'));

    assert.equal(rule.match(text, 1, makeCtx({}).context), undefined);
    assert.equal(rule.match('', 0, makeCtx({}).context), undefined);
    assert.equal(rule.match(text, 0, makeCtx({ collapseWhitespace: true }).context), undefined);
    assert.equal(rule.match(text, 0, makeCtx({ trimWhitespace: true }).context), undefined);
    assert.equal(rule.match(text, 0, makeCtx({ commands: [{ start: 0, end: 5, name: 'goal' }] }).context), undefined);
  });
});

// ---------- 10. submission ----------
describe('submission', () => {
  it('resolves steer/queue mode & reads host busyEnter observable safely', () => {
    const { findBusyEnterSource, normalizeBusyEnter, resolveSubmitMode } = mod.submission;

    assert.equal(normalizeBusyEnter('steer'), 'steer');
    assert.equal(normalizeBusyEnter('queue'), 'queue');
    assert.equal(normalizeBusyEnter(undefined), 'queue');
    assert.equal(normalizeBusyEnter('invalid'), 'queue');

    assert.equal(resolveSubmitMode('steer', true, true), 'steer');
    assert.equal(resolveSubmitMode('queue', true, true), 'queue');
    assert.equal(resolveSubmitMode('steer', false, true), 'queue');
    assert.equal(resolveSubmitMode('steer', true, false), 'queue');

    const barObs = { getSnapshot: () => 'steer', subscribe: () => () => {} };
    const settingsObs = { getSnapshot: () => 'queue', subscribe: () => () => {} };
    const codinputEntry = {
      registrant: 'dsh-codinput',
      options: { priority: -1, registrant: 'dsh-codinput' },
      inject: () => ({ hooks: { busyEnter: { getSnapshot: () => 'queue', subscribe: () => () => {} } } }),
    };
    const brokenEntry = {
      options: { priority: 0 },
      inject: () => {
        throw new Error('session required');
      },
    };
    const officialBarEntry = {
      options: { priority: 0 },
      inject: (sid) => (sid === undefined ? { hooks: { busyEnter: barObs } } : {}),
    };
    const settingsEntry = {
      options: { id: 'composer-enter' },
      inject: () => ({ hooks: { busyEnter: settingsObs } }),
    };

    assert.equal(findBusyEnterSource([codinputEntry, brokenEntry, officialBarEntry], [settingsEntry]), barObs);
    assert.equal(findBusyEnterSource([codinputEntry, brokenEntry], [settingsEntry]), settingsObs);
    assert.equal(findBusyEnterSource([codinputEntry, brokenEntry], []), null);
  });
});

// ---------- 11. fonts & i18n ----------
describe('fonts & i18n', () => {
  it('fonts: sanitizes CSS font-family, preserves , monospace on truncation & derives file names', () => {
    const {
      DEFAULT_FONT_FALLBACK,
      DEFAULT_FONT_FAMILY,
      sanitizeFontInput,
      splitFontStack,
      formatFontFamilyName,
      buildFontStack,
      extractPrimaryFont,
      deriveFontNameFromFile,
    } = mod.fonts;

    assert.equal(sanitizeFontInput('  Fira Code ; } <script> \n '), 'Fira Code script');
    assert.equal(sanitizeFontInput('   ;;;  '), '');
    assert.equal(sanitizeFontInput('A'.repeat(300)), '');

    assert.deepEqual(splitFontStack(`'JetBrains Mono', "Fira Code", monospace`), [
      `'JetBrains Mono'`,
      `"Fira Code"`,
      'monospace',
    ]);

    assert.equal(formatFontFamilyName('Fira Code'), `'Fira Code'`);
    assert.equal(formatFontFamilyName('0xProto'), `'0xProto'`);
    assert.equal(formatFontFamilyName('Iosevka'), 'Iosevka');
    assert.equal(formatFontFamilyName('MONOSPACE'), 'monospace');
    assert.equal(formatFontFamilyName('微软雅黑'), `'微软雅黑'`);

    assert.equal(buildFontStack(''), DEFAULT_FONT_FAMILY);
    assert.equal(buildFontStack('Fira Code'), `'Fira Code', ${DEFAULT_FONT_FALLBACK}`);
    assert.equal(
      buildFontStack('Fira Code, "LXGW WenKai Mono", monospace'),
      `'Fira Code', 'LXGW WenKai Mono', monospace`,
    );
    assert.equal(
      buildFontStack('Iosevka, iosevka, monospace, ui-monospace'),
      'Iosevka, monospace, ui-monospace',
    );
    assert.ok(buildFontStack(`${'A'.repeat(240)}`).length <= 256);

    const truncatedWithMono = buildFontStack(`${'A'.repeat(240)}, ${'B'.repeat(30)}, monospace`);
    assert.ok(truncatedWithMono.length <= 256);
    assert.ok(truncatedWithMono.endsWith(', monospace'));

    assert.equal(extractPrimaryFont(DEFAULT_FONT_FAMILY), 'JetBrains Mono');
    assert.equal(extractPrimaryFont(DEFAULT_FONT_FALLBACK), '');
    assert.equal(extractPrimaryFont(`"Sarasa Mono SC", monospace`), 'Sarasa Mono SC');

    assert.equal(deriveFontNameFromFile('C:\\fonts\\MapleMono-NF_CN-Regular.woff2'), 'MapleMono NF CN Regular');
    assert.equal(deriveFontNameFromFile('0xProto.otf'), '0xProto');
    assert.equal(deriveFontNameFromFile('.ttf'), 'Custom Font');
  });

  it('fonts: FontImportError produces typed codes & localized error messages', async () => {
    const { importCustomFontFile, FontImportError } = mod.fonts;
    const { installI18n } = mod.i18n;
    const offZh = installI18n({
      register: () => () => {},
      bind: () => (k) => k,
      getSnapshot: () => ({ active: 'zh' }),
      subscribe: () => () => {},
    });
    await assert.rejects(
      () => importCustomFontFile({ name: 'bad.exe', size: 10 }),
      (err) => err instanceof FontImportError && err.code === 'unsupported-format' && err.message.includes('仅支持'),
    );
    await assert.rejects(
      () => importCustomFontFile({ name: 'empty.woff2', size: 0 }),
      (err) => err instanceof FontImportError && err.code === 'invalid-size' && err.message.includes('1 B'),
    );
    offZh?.();
  });

  it('i18n: maintains ZH/EN key parity, interpolates params & cleanly switches locales', () => {
    const src = readFileSync(resolve(rootDir, 'src/client/i18n.ts'), 'utf8');
    const extractKeys = (name, endRe) => {
      const m = new RegExp(`const ${name}[^=]*= \\{([\\s\\S]*?)\\n${endRe}`).exec(src);
      assert.ok(m, `missing ${name} dictionary`);
      return [...m[1].matchAll(/^\s*'([^']+)':/gm)].map((x) => x[1]);
    };
    const zhKeys = extractKeys('ZH', '\\} as const;');
    const enKeys = extractKeys('EN', '\\};');
    assert.deepEqual(zhKeys, enKeys);

    const { installI18n, subscribeI18n, t, tOptional } = mod.i18n;
    const subs = [];
    let active = 'zh';
    let unsubs = 0;
    const off1 = installI18n({
      register: () => () => {
        unsubs += 1;
      },
      bind: () => (k) => k,
      getSnapshot: () => ({ active }),
      subscribe: (fn) => {
        subs.push(fn);
        return () => {
          unsubs += 1;
        };
      },
    });
    assert.equal(t('tool.context', { percent: 42 }), '上下文已用 42%');
    assert.equal(tOptional('nonexistent.key'), undefined);

    let emits = 0;
    const unsub = subscribeI18n(() => {
      emits += 1;
    });
    subs[0](); // same locale -> no emit
    assert.equal(emits, 0);
    active = 'en';
    subs[0](); // changed locale -> emits once
    assert.equal(emits, 1);
    assert.equal(t('tool.context', { percent: 42 }), '42% context used');
    unsub();

    // Re-invoking installI18n cleans up prior registration & subscription
    const off2 = installI18n({
      register: () => () => {},
      bind: () => (k) => k,
      getSnapshot: () => ({ active: 'zh' }),
      subscribe: () => () => {},
    });
    assert.equal(unsubs, 3);
    off2?.();
    off1?.();
  });
});

// ---------- 12. scripts/build.mjs plugin factories ----------
describe('build plugins', () => {
  it('createKatexCssPlugin inlines woff2 fonts into virtual:katex-css', async () => {
    const out = await build({
      stdin: {
        contents: `import css from 'virtual:katex-css'; export default css;`,
        resolveDir: rootDir,
        loader: 'js',
      },
      bundle: true,
      write: false,
      format: 'esm',
      plugins: [createKatexCssPlugin()],
    });
    const text = out.outputFiles[0].text;
    assert.ok(text.includes('.katex'));
    assert.ok(text.includes('data:font/woff2;base64,'));
    assert.equal(/url\(["']?fonts\//.test(text), false);
  });

  it('createCssMinifyPlugin minifies static CSS template modules', async () => {
    const raw = readFileSync(resolve(rootDir, 'src/client/markdown/styles.ts'), 'utf8');
    const out = await build({
      entryPoints: [resolve(rootDir, 'src/client/markdown/styles.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      plugins: [createCssMinifyPlugin({ minify: true })],
    });
    const text = out.outputFiles[0].text;
    assert.ok(text.length < raw.length);
    assert.equal(text.includes('===== A.'), false);
    assert.ok(text.includes('.dci-preview'));
  });

  it('createCssMinifyPlugin leaves sources untouched when minify=false', async () => {
    const out = await build({
      entryPoints: [resolve(rootDir, 'src/client/markdown/styles.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      plugins: [createCssMinifyPlugin({ minify: false })],
    });
    assert.ok(out.outputFiles[0].text.includes('.dci-preview'));
  });
});
