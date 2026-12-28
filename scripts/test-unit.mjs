/** 零外部依赖单元测试套件（node:test + esbuild 内存编译被测 TS 模块）。 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { createCssMinifyPlugin, createKatexCssPlugin } from './build.mjs';

const execFileAsync = promisify(execFile);

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const { equal: eq, deepEqual: deq, ok, match } = assert;
const ke = (key, m = {}) => ({ key, ctrlKey: !!m.c, altKey: !!m.a, shiftKey: !!m.s, metaKey: !!m.m });
const eachEq = (fn, rows) => rows.forEach(([a, exp]) => eq(fn(...(Array.isArray(a) ? a : [a])), exp));
const eachDeq = (fn, rows) => rows.forEach(([a, exp]) => deq(fn(...(Array.isArray(a) ? a : [a])), exp));
const buildMem = (opts) => build({ bundle: true, write: false, format: 'esm', ...opts }).then((o) => o.outputFiles[0].text);

const storage = new Map(), listeners = new Map();
let throwOnSet = false;
globalThis.window = {
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { if (throwOnSet) throw new Error('QuotaExceededError'); storage.set(String(k), String(v)); },
    removeItem: (k) => storage.delete(String(k)), clear: () => storage.clear(),
  },
  addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
  removeEventListener: (t, fn) => listeners.get(t)?.delete(fn),
  dispatchEvent: (ev) => { for (const fn of listeners.get(ev.type) ?? []) fn(ev); },
  setTimeout, clearTimeout,
};
const env = { storage, setThrowOnSet: (v) => { throwOnSet = v; } };

const ENTRY_MODS = [
  ['hotkey', 'hotkey.ts'], ['triggers', 'triggers.ts'], ['prefs', 'prefs.ts'], ['i18n', 'i18n.ts'],
  ['services', 'services.ts'], ['sideinput', 'sideinput.ts'], ['barinject', 'barinject.ts'],
  ['float3d', 'float3d.ts'], ['floatDock', 'float-dock.ts'], ['floatFlip', 'float-flip.ts'],
  ['slotEntry', 'components/slotEntry.tsx'], ['overlayHost', 'components/overlay-host.ts'],
  ['submission', 'submission.ts'], ['userMsgMd', 'components/UserMessageMarkdown.tsx'],
  ['md', 'markdown/index.ts'], ['mdExt', 'markdown/extensions.ts'], ['mdMath', 'markdown/math.ts'],
  ['mdMermaid', 'markdown/mermaid.ts'], ['mdCode', 'markdown/code.ts'], ['mdSanitize', 'markdown/sanitize.ts'],
  ['mdHeavyShared', 'markdown/heavy-shared.ts'], ['mdUserChips', 'markdown/user-chips.ts'], ['mdLive', 'markdown/live-preview.ts'],
  ['attachments', 'attachments.ts'], ['cm', 'cm.ts'], ['fonts', 'fonts.ts'],
];
const STUBS = {
  'react-dom': 'export const createPortal = (el) => el;',
  dompurify: 'export default { isSupported: true, sanitize: (html) => html };',
  'virtual:katex-css': 'export default "";',
  mermaid: 'export default { initialize() {}, render: async () => ({ svg: "<svg></svg>" }) };',
  default: [
    'export const createElement = (...a) => ({ $$stub: true, a }), memo = (c) => c;',
    'export const useCallback = (fn) => fn, useEffect = () => {}, useLayoutEffect = () => {};',
    'export const useMemo = (fn) => fn(), useRef = (v) => ({ current: v });',
    'export const useState = (v) => [typeof v === "function" ? v() : v, () => {}], useSyncExternalStore = (_s, g) => g();',
    'export class Component { constructor(p) { this.props = p; } }',
    'export const jsx = () => null, jsxs = () => null, Fragment = Symbol("fragment");',
    'export const ImageLightbox = () => null, Tooltip = ({ children }) => children ?? null;',
  ].join('\n'),
};
const built = await build({
  stdin: {
    contents: `${ENTRY_MODS.map(([as, p]) => `export * as ${as} from './src/client/${p}';`).join('\n')}\nexport { EditorState, Text } from '@codemirror/state';\nexport { EditorView } from '@codemirror/view';`,
    resolveDir: rootDir, loader: 'ts',
  },
  write: false, bundle: true, sourcemap: 'inline', format: 'esm', platform: 'node', target: 'es2022', jsx: 'automatic',
  plugins: [{
    name: 'stub-host-and-browser-deps',
    setup(api) {
      api.onResolve({ filter: /^(react(?:\/jsx-runtime)?|react-dom|@deepseek-ai\/dsh-client-ui-primitives|dompurify|virtual:katex-css|mermaid)$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
      api.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] ?? STUBS.default, loader: 'js' }));
    },
  }],
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);

describe('hotkey', () => {
  const h = mod.hotkey;
  it('validates, normalizes & formats standard combos', () => {
    eachEq(h.isValidHotkey, [['mod+enter', true], ['ctrl+shift+k', true], ['mod+ctrl+enter', false], ['ctrl+ctrl+a', false], ['ctrl+', false], ['', false]]);
    eq(h.normalizeHotkey('Shift+Ctrl+Enter'), 'ctrl+shift+enter');
    eachEq(h.formatCombo, [['ctrl+shift+enter', 'Ctrl + Shift + Enter'], ['mod+enter', 'Ctrl/Cmd + Enter']]);
  });
  it('matches events & detects conflicts (including mod vs ctrl/meta)', () => {
    eachEq((ev) => h.matchEvent('mod+enter', ev), [[ke('Enter', { c: 1 }), true], [ke('Enter', { m: 1 }), true], [ke('Enter', { c: 1, s: 1 }), false]]);
    eachEq(h.hotkeysConflict, [[['mod+enter', 'ctrl+enter'], true], [['mod+enter', 'meta+enter'], true], [['mod+enter', 'shift+enter'], false], [['enter', 'enter'], true]]);
    eachEq(h.comboFromEvent, [[ke('Shift', { s: 1 }), null], [ke(' ', { c: 1 }), 'ctrl+space']]);
  });
  it('handles + / Ctrl++, ignored special keys & case-insensitive formatCombo', () => {
    deq([h.isValidHotkey('ctrl+plus'), h.comboFromEvent(ke('+', { c: 1 })), h.matchEvent('ctrl+plus', ke('+', { c: 1 }))], [true, 'ctrl+plus', true]);
    eachEq(h.formatCombo, [['ctrl+plus', 'Ctrl + +'], ['CTRL+ARROWUP', 'Ctrl + ↑'], ['Shift+Backspace', 'Shift + Backspace'], ['Mod+Delete', 'Ctrl/Cmd + Delete']]);
    for (const k of ['AltGraph', 'OS', 'CapsLock', 'Dead', 'Process', 'Unidentified']) eq(h.comboFromEvent(ke(k)), null, k);
  });
});

describe('triggers', () => {
  it('arbitrateForMenu ignores Ctrl/Meta/Alt combos and routes unmodified menu keys', () => {
    const { arbitrateForMenu, openCommandMenu } = mod.triggers, calls = [];
    const triggers = {
      menu: { getSnapshot: () => ({ open: true }) },
      arbitrate: (k, comp) => { calls.push([k, comp]); return 'consumed'; },
      toggleSource: (src, hit) => calls.push([src, hit]),
    };
    eachEq((ev) => arbitrateForMenu(triggers, ev, false), [[ke('Enter', { c: 1 }), false], [ke('Enter', { m: 1 }), false], [ke('ArrowUp', { a: 1 }), false]]);
    eq(calls.length, 0);
    eq(arbitrateForMenu(triggers, ke('Enter'), false), true);
    deq(calls[0], ['enter', false]);
    const keyboard = { snapshot: { draft: 'hello', draftRev: 7 }, dismissPopup: () => {} };
    openCommandMenu(triggers, keyboard, -10);
    deq(calls[1], ['command', { trigger: '/', query: '', quoted: false, position: 'leading', span: { start: 0, end: 0, draftRev: 7 } }]);
    openCommandMenu(triggers, keyboard, 999);
    deq(calls[2], ['command', { trigger: '/', query: '', quoted: false, position: 'inline', span: { start: 5, end: 5, draftRev: 7 } }]);
  });
});

describe('prefs', () => {
  const p = mod.prefs;
  beforeEach(() => { env.storage.clear(); env.setThrowOnSet(false); p.resetPrefsCache(); });
  it('keeps cache reference stability, invalidates on external storage sync & survives write failures', () => {
    const p1 = p.loadPrefs();
    deq([p1 === p.loadPrefs(), p1.enabled], [true, true]);
    env.storage.set('dsh-codinput.prefs.v3', JSON.stringify({ ...p1, mode: 'float', floatX: 88 }));
    p.syncPrefsFromStorage();
    const p3 = p.loadPrefs();
    deq([p3.mode, p3.floatX, p.loadPrefs() === p3], ['float', 88, true]);
    env.setThrowOnSet(true);
    deq([p.savePrefs({ lineNumbers: false }).lineNumbers, p.loadPrefs().lineNumbers], [false, false]);
  });
  it('migrates v2 -> v3, repairs shift-enter & resolves hotkey conflicts', () => {
    env.storage.set('dsh-codinput.prefs.v2', JSON.stringify({ sendKey: 'enter', floating: true, lineBreakHotkey: 'shift-enter', fontLigatures: true, unknownJunk: 123 }));
    p.resetPrefsCache();
    const m = p.loadPrefs();
    deq([m.sendHotkey, m.lineBreakHotkey, m.mode, env.storage.has('dsh-codinput.prefs.v2')], ['enter', 'shift+enter', 'float', false]);
    const persisted = JSON.parse(env.storage.get('dsh-codinput.prefs.v3'));
    for (const dead of ['sendKey', 'fontLigatures', 'unknownJunk']) eq(dead in persisted, false);
    env.storage.set('dsh-codinput.prefs.v3', JSON.stringify({ sendHotkey: 'mod+enter', lineBreakHotkey: 'ctrl+enter' }));
    p.resetPrefsCache();
    const res = p.loadPrefs();
    deq([res.sendHotkey, res.lineBreakHotkey, p.BODY_HEIGHT_MIN], [p.DEFAULT_PREFS.sendHotkey, p.DEFAULT_PREFS.lineBreakHotkey, 30]);
    eachEq((h) => p.normalizePrefs({ composerBodyHeight: h }).composerBodyHeight, [[10, p.BODY_HEIGHT_MIN], [30, 30], [0, null], [null, null]]);
  });
  it('defaults float3d to false, persists booleans & rejects dirty values', () => {
    deq([p.DEFAULT_PREFS.float3d, p.loadPrefs().float3d, p.savePrefs({ float3d: true }).float3d, p.loadPrefs().float3d], [false, false, true, true]);
    env.storage.set('dsh-codinput.prefs.v3', JSON.stringify({ float3d: 'yes' }));
    p.resetPrefsCache();
    eq(p.loadPrefs().float3d, false);
  });
  it('clamps fontSize & sanitizes fontFamily CSS injection', () => {
    eq(p.DEFAULT_PREFS.fontSize, 13);
    eachEq((v) => p.normalizePrefs({ fontSize: v }).fontSize, [[5, p.FONT_SIZE_MIN], [99, p.FONT_SIZE_MAX], [15.6, 16], [Number.NaN, 13], ['16', 13]]);
    eachEq((v) => p.normalizePrefs({ fontFamily: v }).fontFamily, [[';;;', p.DEFAULT_PREFS.fontFamily], ['Fira Code; color: red', `'Fira Code color: red', ${mod.fonts.DEFAULT_FONT_FALLBACK}`]]);
  });
});

describe('slotEntry', () => {
  it('listRows preserves multiple id-less entries, dedupes defined ids & skips bad components', () => {
    const { listRows, isRenderableComponent, kitFromBarProps } = mod.slotEntry;
    const [A, B, C, D] = [() => null, () => null, () => null, () => null];
    const rows = listRows([
      { component: A, options: { order: 20 } }, { component: B, options: { order: 10 } },
      { component: C, options: { id: 'dup', order: 5 } }, { component: D, options: { id: 'dup', order: 1 } },
      { component: { notRenderable: true }, options: { id: 'bad' } },
    ]);
    deq(rows.map((r) => r.component), [C, B, A]);
    eachEq(isRenderableComponent, [[A, true], [{ $$typeof: Symbol.for('react.memo') }, true], [{ $$typeof: Symbol.for('react.element') }, false]]);
    deq(kitFromBarProps({ variant: 'composer', disabled: true, occurrence: 'main', retry: () => {}, registerFileIntake: () => () => {}, sessionId: 's1', useTabInfo: () => {} }, ['useTabInfo']), { sessionId: 's1' });
  });
  it('renderChildSlot picks a keyed pane by entryKey, isolates keys, handles inject failures & skips missing/invalid keys', () => {
    const { renderChildSlot, EntryBoundary } = mod.slotEntry;
    const Keyless = () => null, Other = () => null, TeamPane = () => null, IdPane = () => null, FailPane = () => null;
    const entries = [
      null,
      0,
      { component: {}, options: { key: 'agent-team' } },
      { component: Keyless },
      { component: Other, options: { key: 'other' } },
      { component: TeamPane, options: { key: 'agent-team' } },
      { component: IdPane, options: { id: 'custom-id', key: 'with-id' } },
      { component: FailPane, options: { key: 'broken' }, inject: () => { throw new Error('inject boom'); } },
    ];
    const ownerProps = { locked: false, dismiss: () => {} };
    const standard = { useProjection: () => undefined };
    const ctx = { sessionId: 's1', standard };

    const rendered = renderChildSlot('keyed', entries, ownerProps, { entryKey: 'agent-team', fallback: 'fb' }, ctx);
    eq(rendered.a[0], EntryBoundary);
    deq([rendered.a[1].key, rendered.a[1].fallback], ['child:agent-team', 'fb']);
    const child = rendered.a[2];
    eq(child.a[0], TeamPane);
    deq([child.a[1].sessionId, child.a[1].locked, child.a[1].dismiss, child.a[1].useProjection], ['s1', false, ownerProps.dismiss, standard.useProjection]);

    const withId = renderChildSlot('keyed', entries, ownerProps, { entryKey: 'with-id' }, ctx);
    eq(withId.a[1].key, 'child:custom-id');
    eq(withId.a[2].a[0], IdPane);

    eachEq(
      (opts) => renderChildSlot('keyed', entries, ownerProps, opts, ctx),
      [
        [{ entryKey: 'missing', fallback: 'fallback' }, 'fallback'],
        [{ entryKey: 'missing' }, null],
        [{ fallback: 'no-key-fb' }, 'no-key-fb'],
        [{ entryKey: '', fallback: 'empty-key-fb' }, 'empty-key-fb'],
        [undefined, null],
        [{ entryKey: 'broken', fallback: 'inject-fb' }, 'inject-fb'],
        [{ entryKey: 'broken' }, null],
      ],
    );
  });
  it('entryInjectProps invalidates on generation change, retries failures & bypasses null-token cache', () => {
    const { entryInjectProps, entryInjectFailed } = mod.slotEntry;
    let binding = undefined, calls = 0, shouldFail = false;
    mod.services.stash.sessions = { binding: (sid) => (sid === 's1' ? binding : undefined), scope: () => undefined };
    const entry = { inject: (sid) => { calls += 1; if (shouldFail) throw new Error('transient'); return { sid, gen: binding?.gen ?? null }; } };
    deq([entryInjectProps(entry, 's1'), entryInjectProps(entry, 's1'), calls], [{ sid: 's1', gen: null }, { sid: 's1', gen: null }, 2]);
    binding = { gen: 1 }; shouldFail = true;
    deq([entryInjectFailed(entry, 's1'), entryInjectProps(entry, 's1'), calls], [true, null, 3]);
    binding = { gen: 2 }; shouldFail = false;
    deq([entryInjectFailed(entry, 's1'), entryInjectProps(entry, 's1'), calls], [false, { sid: 's1', gen: 2 }, 4]);
    binding = { gen: 3 };
    deq([entryInjectProps(entry, 's1'), calls], [{ sid: 's1', gen: 3 }, 5]);
  });
  it('snapshotHookFor keeps subscribe stable & honors selector/eq memoization', () => {
    const { snapshotHookFor } = mod.slotEntry;
    const source = { getSnapshot: () => ({ a: 1, b: 2 }), subscribe: () => () => {} };
    const hook = snapshotHookFor(source);
    deq([typeof hook, snapshotHookFor(source) === hook, hook((s) => ({ a: s.a }), (x, y) => x.a === y.a)], ['function', true, { a: 1 }]);
  });
});

describe('markdown', () => {
  it('renders footnotes, Obsidian extensions, code highlighting & B5 XSS/spoofing defense', () => {
    const { extractFootnotes } = mod.mdExt, { renderMarkdown } = mod.md, { renderCodeBlock } = mod.mdCode;
    const plain = extractFootnotes('hello\nworld');
    deq([plain.text, plain.definitions.length], ['hello\nworld', 0]);
    const fn = extractFootnotes('See[^b] then[^a].\n\n```md\n[^c]: ignored\n```\n\n[^a]: First\n[^b]: Second\n  cont\n[^unused]: Drop');
    deq(fn.definitions.map((d) => [d.id, d.number, d.body]), [['b', 1, 'Second\ncont'], ['a', 2, 'First']]);
    const html = renderMarkdown([
      '> [!tip]+ Heads up', '> ==mark== and %%hidden%%', '', '%%', 'multiline comment', '%%', '',
      '[[Note|Alias]] ![[pic.png]] @[MySession](dsh-session:abc) ![img|240](https://example.com/a.png)',
    ].join('\n'));
    for (const pat of [
      /<details class="dci-md-callout" data-callout="tip" data-family="green" open>/, /class="dci-md-callout-chevron"/,
      /<mark class="dci-md-mark">mark<\/mark>/, /data-dci-wikilink="Note"/, /class="dci-md-embed"/, /data-dci-wire="MySession"/, /width="240"/,
    ]) match(html, pat);
    eq(html.includes('hidden') || html.includes('multiline comment'), false);
    const safeHtml = renderMarkdown('<span data-dci-wire="spoof">x</span> <script>alert(1)</script> [click](javascript:alert(1)) ![](data:image/svg+xml,<svg/>)');
    for (const bad of ['<span data-dci-wire', '<script>', 'javascript:', '<img']) eq(safeHtml.includes(bad), false);
    const tsBlock = renderCodeBlock({ type: 'code', raw: '', text: 'const x = 1;', lang: 'ts' });
    match(tsBlock, /class="hljs language-ts"/);
    match(tsBlock, /<span class="hljs-keyword">const<\/span>/);
    match(renderCodeBlock({ type: 'code', raw: '', text: '<template><div/></template>', lang: 'vue' }), /class="hljs language-xml"/);
    const merBlock = renderCodeBlock({ type: 'code', raw: '', text: 'graph TD; A-->B;', lang: 'mermaid' });
    match(merBlock, /data-dci-md-mermaid="[\s\S]*data-dci-md-state="pending"/);
  });
  it('extensions: handles CRLF footnotes, [!constructor], multi-backtick masking, callout inline title, image alt _ & link rel', () => {
    const { extractFootnotes } = mod.mdExt, { renderMarkdown } = mod.md;
    const crlf = 'See[^b] then[^a].\r\n\r\n[^a]: First\r\n[^b]: Second\r\n  cont\r\n';
    const fn = extractFootnotes(crlf);
    eq(fn.text.includes('\r'), false);
    deq(fn.definitions.map((d) => [d.id, d.number, d.body]), [['b', 1, 'Second\ncont'], ['a', 2, 'First']]);
    const fnHtml = renderMarkdown(crlf);
    match(fnHtml, /<span class="dci-md-fnnum">1\.<\/span>[\s\S]*<span class="dci-md-fnnum">2\.<\/span>/);
    deq(extractFootnotes('```js`inline`\n[^a]\n``code [^b]`` %%comment [^c]%% real[^d]\n\n[^a]: ok\n[^b]: no\n[^c]: no\n[^d]: yes').definitions.map((d) => d.id), ['a', 'd']);
    const protoCallout = renderMarkdown('> [!constructor]\n> safe\n\n> [!toString] Custom\n> ok');
    for (const pat of [/data-callout="constructor"/, /Constructor/, /Custom/]) match(protoCallout, pat);
    const inlineTitle = renderMarkdown('>  [!note]- **Bold** `title`\n> body');
    match(inlineTitle, /<strong>Bold<\/strong> <code>title<\/code>/);
    match(inlineTitle, /class="dci-md-callout-chevron"/);
    const imgAlt = renderMarkdown('![my_pic*1~2|200](https://example.com/a.png) ![zero|0](https://example.com/b.png)');
    match(imgAlt, /alt="my_pic\*1~2"/);
    match(imgAlt, /width="200"/);
    eq(imgAlt.includes('width="0"'), false);
    const links = renderMarkdown('[mail](mailto:a@b.com) [ext](https://example.com)');
    eq(/mailto:a@b\.com"[^>]*rel=/.test(links), false);
    match(links, /https:\/\/example\.com"[^>]*target="_blank" rel="noopener noreferrer"/);
  });
  it('math: supports single-line/multi-line $$, $a\\\\$, skips $5 and $10 & falls back on invalid TeX', () => {
    const { mathMarkedExtensions, activateMath } = mod.mdMath, { renderMarkdown, registerMarkdownExtension } = mod.md;
    const off = registerMarkdownExtension({ name: 'unit-math', marked: { extensions: mathMarkedExtensions }, allowAttrs: ['data-dci-md-math', 'data-dci-md-display'] });
    try {
      ok([...renderMarkdown('$$a$$ + $$b$$').matchAll(/data-dci-md-math="([^"]+)"/g)].length >= 1);
      match(renderMarkdown('$$a$$\n\n$$b$$'), /data-dci-md-display="1"[\s\S]*data-dci-md-display="1"/);
      match(renderMarkdown('$$\na + b\n$$'), /data-dci-md-display="1"/);
      match(renderMarkdown('Look $a\\\\$ end'), /data-dci-md-display="0"/);
      eq(renderMarkdown('Cost is $5 and $10 today').includes('data-dci-md-math'), false);
      const classes = new Set(), attrs = new Map([['data-dci-md-math', mod.mdHeavyShared.encodeBase64Utf8('\\definitelyInvalidCommand')], ['data-dci-md-display', '0']]);
      const fakeNode = { innerHTML: '', textContent: '', classList: { contains: (c) => classes.has(c), add: (c) => classes.add(c) }, getAttribute: (k) => attrs.get(k) ?? null, setAttribute: (k, v) => attrs.set(k, v) };
      activateMath({ querySelectorAll: () => [fakeNode] });
      deq([classes.has('dci-md-math-error'), fakeNode.textContent, (attrs.get('title') ?? '').length > 0], [true, '\\definitelyInvalidCommand', true]);
    } finally { off(); }
  });
  it('mermaid: parses %/4-8 hex colors, detects theme, renders placeholder & disposes cleanly', () => {
    const { parseCssColor, detectHostTheme, renderMermaidBlock, disposeMermaid } = mod.mdMermaid;
    eachDeq(parseCssColor, [
      ['#abc', { r: 170, g: 187, b: 204 }], ['#f0a8', { r: 255, g: 0, b: 170 }], ['#11223344', { r: 17, g: 34, b: 51 }],
      ['rgb(100% 50% 0%)', { r: 255, g: 127.5, b: 0 }], ['rgba(100%, 0%, 50%, 0.5)', { r: 255, g: 0, b: 127.5 }], ['not-a-color', null],
    ]);
    const prevDoc = globalThis.document;
    try {
      globalThis.document = { documentElement: { getAttribute: (n) => (n === 'data-theme' ? 'dark' : null), classList: { contains: () => false } } };
      eq(detectHostTheme(), 'dark');
      globalThis.document.documentElement.getAttribute = () => 'light';
      eq(detectHostTheme(), 'default');
    } finally { globalThis.document = prevDoc; }
    const block = renderMermaidBlock('graph TD\nA-->B');
    for (const pat of [/data-dci-md-mermaid="/, /data-dci-md-state="pending"/, /graph TD\nA--&gt;B/]) match(block, pat);
    disposeMermaid();
  });
  it('mermaid: detectHostTheme falls back to CSS luminance & matchMedia', () => {
    const { detectHostTheme } = mod.mdMermaid;
    const prevDoc = globalThis.document, prevCs = globalThis.window.getComputedStyle, prevMm = globalThis.matchMedia;
    const setCs = (val) => { globalThis.window.getComputedStyle = globalThis.getComputedStyle = () => ({ getPropertyValue: () => val }); };
    try {
      globalThis.document = { documentElement: { getAttribute: () => null, classList: { contains: () => false } } };
      setCs('#f8fafc'); eq(detectHostTheme(), 'dark');
      setCs('rgb(10%, 10%, 10%)'); eq(detectHostTheme(), 'default');
      setCs(''); globalThis.matchMedia = () => ({ matches: true }); eq(detectHostTheme(), 'dark');
    } finally { globalThis.document = prevDoc; globalThis.window.getComputedStyle = prevCs; delete globalThis.getComputedStyle; globalThis.matchMedia = prevMm; }
  });
  it('mermaid: caches rendered SVGs by theme/source, hydrates synchronously & clears on dispose', async () => {
    const { activateMermaid, getCachedMermaidSvg, disposeMermaid } = mod.mdMermaid;
    const { encodeBase64Utf8 } = mod.mdHeavyShared;
    const prevDoc = globalThis.document;
    const makeMermaidRoot = (src) => {
      const attrs = new Map([['data-dci-md-mermaid', encodeBase64Utf8(src)], ['data-dci-md-state', 'pending']]);
      const node = {
        isConnected: true, innerHTML: '',
        getAttribute: (k) => attrs.get(k) ?? null,
        setAttribute: (k, v) => attrs.set(k, String(v)),
      };
      return {
        node,
        root: {
          isConnected: true,
          querySelectorAll: (sel) => (sel === '[data-dci-md-mermaid]' ? [node] : []),
        },
      };
    };
    try {
      globalThis.document = { documentElement: { getAttribute: (n) => (n === 'data-theme' ? 'dark' : null), classList: { contains: () => false } }, getElementById: () => null };
      disposeMermaid();
      eq(getCachedMermaidSvg('graph TD\nA-->B', 'dark'), undefined);

      const first = makeMermaidRoot('graph TD\nA-->B');
      const off1 = activateMermaid(first.root);
      await new Promise((r) => setTimeout(r, 20));
      eq(first.node.getAttribute('data-dci-md-state'), 'rendered');
      eq(first.node.getAttribute('data-dci-md-theme'), 'dark');
      ok(first.node.innerHTML.includes('<svg>'));
      eq(getCachedMermaidSvg('graph TD\nA-->B', 'dark'), '<svg></svg>');

      // Second & third mounts hydrate synchronously from cache with distinct rewritten IDs
      const second = makeMermaidRoot('graph TD\nA-->B');
      const off2 = activateMermaid(second.root);
      eq(second.node.getAttribute('data-dci-md-state'), 'rendered');
      eq(second.node.getAttribute('data-dci-md-theme'), 'dark');
      eq(second.node.innerHTML, '<svg></svg>');

      off1?.(); off2?.();
      disposeMermaid();
      eq(getCachedMermaidSvg('graph TD\nA-->B', 'dark'), undefined);
    } finally { globalThis.document = prevDoc; disposeMermaid(); }
  });
  it('code: guards constructor alias, removes objective-c & omits empty language class', () => {
    const { resolveHighlightLanguage, renderCodeBlock } = mod.mdCode;
    eachEq(resolveHighlightLanguage, [['constructor', ''], ['toString', ''], ['objective-c', ''], ['ts', 'ts']]);
    const blk = renderCodeBlock({ type: 'code', raw: '', text: 'plain', lang: 'unknown_lang' });
    match(blk, /<pre class="dci-md-pre"><code>plain<\/code><\/pre>/);
    eq(blk.includes('class=""') || blk.includes('hljs '), false);
  });
  it('heavy-shared: roundtrips UTF-8 base64 & validates language class tokens', () => {
    const { encodeBase64Utf8, decodeBase64Utf8, safeLanguageClass } = mod.mdHeavyShared;
    const sample = `Hello 世界 🚀 ${'x'.repeat(40_000)}`;
    deq([decodeBase64Utf8(encodeBase64Utf8(sample)), decodeBase64Utf8('!!!not-base64!!!'), safeLanguageClass('TypeScript'), safeLanguageClass('bad lang!')], [sample, '', 'typescript', '']);
  });
  it('sanitize: validates safe URLs & escapes HTML entities', () => {
    const { isSafeHref, isHttpImageUrl, escapeHtml } = mod.mdSanitize;
    eachEq(isSafeHref, [['https://example.com', true], ['mailto:user@example.com', true], ['#fn-1', true], ['javascript:alert(1)', false], ['https:relative', false]]);
    eachEq(isHttpImageUrl, [['http://example.com/a.png', true], ['data:image/png;base64,AA==', false]]);
    eq(escapeHtml(`<a href="x&y">'z'</a>`), '&lt;a href=&quot;x&amp;y&quot;&gt;&#39;z&#39;&lt;/a&gt;');
  });
  it('user-chips: enforces word boundaries, skips empty labels & resolves file/folder/slash ranges', () => {
    const { sessionLabelRanges, genericTokenRanges } = mod.mdUserChips;
    deq(sessionLabelRanges('email@Plan user@Plan @Planner @Plan ok (@Plan)', ['Plan', '']), [
      { start: 30, end: 35, kind: 'session', label: '@Plan', display: 'Plan', clickable: false },
      { start: 40, end: 45, kind: 'session', label: '@Plan', display: 'Plan', clickable: false },
    ]);
    deq(genericTokenRanges('run /skill1 /unknown @"my dir/a.ts" @src/', ['skill1']), [
      { start: 4, end: 11, kind: 'slash', label: '/skill1', display: '/skill1', clickable: true },
      { start: 21, end: 35, kind: 'file', label: '@"my dir/a.ts"', display: 'a.ts', clickable: true },
      { start: 36, end: 41, kind: 'folder', label: '@src/', display: 'src', clickable: true },
    ]);
  });
  it('live-preview: parses blocks/inlines, guards unsafe links/images, reveals on caret & keeps replace ranges disjoint', () => {
    const { parseLiveMarkdown, buildDecorations, livePreviewExtension, livePreviewStyles } = mod.mdLive;
    const sample = [
      '# **Title** `code`',
      '---',
      '> Quoted ==mark== ~~del~~',
      '- [ ] Todo item $x^2$ and $5',
      '- [x] Done [[Note|Alias]] ![[Embed]] @[Chat](dsh-session:s1)',
      '- Bullet *em* foo_bar_baz ***both***',
      '1. Ordered [ok](https://example.com) [bad](javascript:alert(1)) ![pic|200](https://a.test/x.png) ![xss](data:image/png;base64,AA==)',
      '%%inline%% and `ignore *this* and $y$`',
      '```ts',
      'const a = 1;',
      '```',
      '```mermaid',
      'graph TD',
      'A-->B',
      '```',
      '$$',
      'E = mc^2',
      '$$',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '> [!tip]+ NoteTitle',
      '> Body line',
    ].join('\n');

    const doc = mod.Text.of(sample.split('\n'));
    const parsed = parseLiveMarkdown(doc);
    deq(parsed.blocks.map((b) => b.type), ['code', 'code', 'mathBlock', 'table', 'callout']);
    eq(parsed.blocks[1].lang, 'mermaid');
    deq(parsed.lines.map((l) => l.type), ['heading', 'hr', 'blockquote', 'task', 'task', 'bullet', 'ordered']);
    eq(parsed.lines[3].checked, false);
    eq(parsed.lines[4].checked, true);

    const inlineTypes = new Set(parsed.inlines.map((t) => t.type));
    for (const expected of ['bold', 'inlineCode', 'highlight', 'strike', 'inlineMath', 'wikilink', 'wire', 'italic', 'boldItalic', 'link', 'image', 'commentInline']) {
      ok(inlineTypes.has(expected), `expected inline type ${expected}`);
    }
    const links = parsed.inlines.filter((t) => t.type === 'link');
    eq(links.length, 1);
    eq(links[0].url, 'https://example.com');
    const imgs = parsed.inlines.filter((t) => t.type === 'image');
    eq(imgs.length, 1);
    eq(imgs[0].width, 200);
    // $5 must not be parsed as math; *this* inside `...` must not be parsed as italic; _word_part_ must not italicize
    eq(parsed.inlines.filter((t) => t.type === 'inlineMath').length, 1);
    eq(parsed.inlines.filter((t) => t.type === 'italic').length, 1);

    // StateField + cursor-aware reveal: caret on last line reveals callout source, while caret at 0 collapses blocks
    const stStart = mod.EditorState.create({ doc: sample, selection: { anchor: 0 }, extensions: [livePreviewExtension({ markdownMono: true })] });
    const decosAtStart = buildDecorations(stStart, parsed);
    ok(decosAtStart.size > 0);

    // Adversarial overlapping / malformed syntax never throws across any caret position
    const tricky = '***a** b* `c *d*` **e `f` g** ~~h **i~~** [x](https://a.test) <script>alert(1)</script>\n```\nunclosed';
    for (let pos = 0; pos <= tricky.length; pos += 5) {
      const st = mod.EditorState.create({ doc: tricky, selection: { anchor: pos }, extensions: [livePreviewExtension()] });
      ok(st.doc.length === tricky.length);
    }

    // Regressions from /interrogate: escapes, nested * runs, unmatched backticks, complex links, comment trailing text, table+callout boundary
    const pEsc1 = parseLiveMarkdown(mod.Text.of(['*\\*']));
    eq(pEsc1.inlines.length, 0);
    const pEsc2 = parseLiveMarkdown(mod.Text.of(['*\\*foo*']));
    deq(pEsc2.inlines.map((t) => [t.type, t.from, t.to]), [['italic', 0, 7]]);
    const pEsc3 = parseLiveMarkdown(mod.Text.of(['**\\\\**']));
    deq(pEsc3.inlines.map((t) => [t.type, t.from, t.to]), [['bold', 0, 6]]);

    for (const nested of ['**bold *italic***', '***bold** italic*', '*italic **bold***']) {
      const pn = parseLiveMarkdown(mod.Text.of([nested]));
      const types = new Set(pn.inlines.map((t) => t.type));
      ok(types.has('bold') && types.has('italic'), `expected bold & italic for ${nested}`);
    }

    eq(parseLiveMarkdown(mod.Text.of(['``foo`'])).inlines.length, 0);
    eq(parseLiveMarkdown(mod.Text.of(['```foo``'])).inlines.length, 0);

    const pLinkedImg = parseLiveMarkdown(mod.Text.of(['[![badge](https://example.com/b.svg)](https://example.com)']));
    deq(pLinkedImg.inlines.map((t) => t.type), ['link', 'image']);
    eq(pLinkedImg.inlines[0].url, 'https://example.com');

    const pParenUrl = parseLiveMarkdown(mod.Text.of(['[Rust](https://en.wikipedia.org/wiki/Rust_(programming_language))']));
    eq(pParenUrl.inlines[0].url, 'https://en.wikipedia.org/wiki/Rust_(programming_language)');

    const pFmtLink = parseLiveMarkdown(mod.Text.of(['[**bold** and `code`](https://example.com)']));
    deq(pFmtLink.inlines.map((t) => t.type), ['link', 'inlineCode', 'bold']);

    const pComment = parseLiveMarkdown(mod.Text.of(['%%', 'secret', '%% visible text']));
    eq(pComment.blocks[0].type, 'commentBlock');
    eq(pComment.blocks[0].to, 12);

    const pTableCallout = parseLiveMarkdown(mod.Text.of(['| A | B |', '| --- | --- |', '> [!note] X | Y', '> body']));
    deq(pTableCallout.blocks.map((b) => [b.type, b.startLine, b.endLine]), [['table', 1, 2], ['callout', 3, 4]]);
    // Live Preview must not re-enable ligatures on editable .cm-scroller / .cm-content / .cm-line (Chromium 152 shaping bug),
    // and only enables mono ligatures on isolated .dci-lp-lig mark tokens and static table/callout widgets.
    eq(/\.dci-live-(?:mono|lig)\s+\.cm-(?:scroller|content|line)\b/.test(livePreviewStyles), false);
    ok(livePreviewStyles.includes('.cm-editor.dci-live-preview.dci-live-lig .dci-lp-lig'));
    ok(livePreviewStyles.includes(".dci-lp-block[data-lp-kind='table']") && livePreviewStyles.includes("'calt' 1, 'liga' 1"));

    const ligDoc = 'a -> b == c > d';
    const pLig = parseLiveMarkdown(mod.Text.of([ligDoc]));
    deq(pLig.ligatures, [{ from: 2, to: 4 }, { from: 7, to: 9 }]);
    const collectLigMarks = (src, anchor, opts = { previewMono: true, ligatures: true }) => {
      const extOpts = typeof opts === 'boolean' ? { previewMono: opts, ligatures: opts } : opts;
      const st = mod.EditorState.create({ doc: src, selection: { anchor }, extensions: [livePreviewExtension(extOpts)] });
      const decos = buildDecorations(st, parseLiveMarkdown(st.doc));
      const spans = [];
      decos.between(0, src.length, (from, to, val) => {
        if (val.spec?.class === 'dci-lp-lig') spans.push([from, to]);
      });
      return spans;
    };
    // Caret inside `->` keeps `->` literal while `==` on the same active line still gets `.dci-lp-lig`
    deq(collectLigMarks(ligDoc, 3, true), [[7, 9]]);
    // Caret on `c` renders both `->` and `==` on the same line
    deq(collectLigMarks(ligDoc, 11, true), [[2, 4], [7, 9]]);
    // `ligatures: false` emits no ligature marks even when `previewMono: true`, while `ligatures: true` emits marks even when `previewMono: false`
    deq(collectLigMarks(ligDoc, 11, { previewMono: true, ligatures: false }), []);
    deq(collectLigMarks(ligDoc, 11, { previewMono: false, ligatures: true }), [[2, 4], [7, 9]]);
    // Replaced `==` highlight delimiters do not get `.dci-lp-lig`, while `->` does
    deq(collectLigMarks('==mark== -> x', 13, true), [[9, 11]]);

    // Finding 1: ligatures adjacent to formatting/atomic delimiters stay intact & do not cross syntax boundaries
    deq(collectLigMarks('**->** x', 8), [[2, 4]]);
    deq(collectLigMarks('**a**->b', 8), [[5, 7]]);
    deq(collectLigMarks('$x$==$y$', 8), [[3, 5]]);
    deq(collectLigMarks('%%c%%->y', 8), [[5, 7]]);
    deq(collectLigMarks('**a *->* b**', 12), [[5, 7]]);
    deq(collectLigMarks('x ==a->== y', 4), [[5, 7]]);

    // Finding 2: revealed syntax delimiters, link URLs, and inline math source stay literal
    for (const [doc, anchor] of [['==mark==', 4], ['**bold**', 4], ['~~del~~', 3], ['%%note%%', 4], ['[link](https://a.test/x--y)', 2], ['$a -> b$', 1]]) {
      deq(collectLigMarks(doc, anchor), []);
    }
    deq(collectLigMarks('[a -> b](https://a.test/x--y)', 2), [[3, 5]]);

    // Finding 3: trailing text on closing line of multi-line commentBlock scans ligatures
    deq(collectLigMarks('%%\nhidden\n%% a -> b\nend', 22), [[15, 17]]);

    // Finding 4: backslash-escaped operators do not form ligatures outside inline code
    deq(collectLigMarks('a \\-> b', 0), []);
    deq(collectLigMarks('\\*-> b', 6), [[2, 4]]);
    deq(collectLigMarks('\\\\-> b', 6), [[2, 4]]);
  });
  it('prefs: defaultLive defaults to false, stays mutually exclusive with defaultPreview & normalizes invalid inputs', () => {
    env.storage.clear(); mod.prefs.resetPrefsCache();
    eq(mod.prefs.DEFAULT_PREFS.defaultLive, false);
    eq(mod.prefs.loadPrefs().defaultLive, false);
    mod.prefs.savePrefs({ defaultLive: true });
    deq([mod.prefs.loadPrefs().defaultLive, mod.prefs.loadPrefs().defaultEdit, mod.prefs.loadPrefs().defaultPreview], [true, true, false]);
    mod.prefs.savePrefs({ defaultEdit: false, defaultPreview: true });
    deq([mod.prefs.loadPrefs().defaultLive, mod.prefs.loadPrefs().defaultEdit, mod.prefs.loadPrefs().defaultPreview], [false, false, true]);
    const norm = mod.prefs.normalizePrefs({ defaultLive: true, defaultEdit: false, defaultPreview: true });
    deq([norm.defaultLive, norm.defaultEdit, norm.defaultPreview], [true, true, false]);
    eq(mod.prefs.normalizePrefs({ defaultLive: 'yes' }).defaultLive, false);
    const migFalse = mod.prefs.normalizePrefs({ markdownMono: false });
    deq([migFalse.previewMono, migFalse.userMessageMono, migFalse.ligatures], [false, false, false]);
    const migPartial = mod.prefs.normalizePrefs({ markdownMono: false, ligatures: true });
    deq([migPartial.previewMono, migPartial.userMessageMono, migPartial.ligatures], [false, false, true]);
    env.storage.clear(); mod.prefs.resetPrefsCache();
  });
});

describe('overlay-host', () => {
  it('buildCandidates & choosePlacement place overlay in best fitting of four directions', () => {
    const { buildCandidates, choosePlacement } = mod.overlayHost;
    const vp = { vw: 1200, vh: 800 }, nat = { wide: 240, side: 240, wideWidth: 500, sideWidth: 320, cap: 400 };
    const bottomCard = { left: 350, top: 620, right: 850, bottom: 760, width: 500, height: 140 };
    eq(buildCandidates(bottomCard, nat, vp).length, 4);
    const pTop = choosePlacement(bottomCard, nat, vp);
    deq([pTop.side, pTop.maxHeight], ['top', 240]);
    eq(choosePlacement({ left: 350, top: 20, right: 850, bottom: 160, width: 500, height: 140 }, nat, vp).side, 'bottom');
    const pRight = choosePlacement({ left: 60, top: 40, right: 560, bottom: 760, width: 500, height: 720 }, nat, vp);
    const pLeft = choosePlacement({ left: 640, top: 40, right: 1140, bottom: 760, width: 500, height: 720 }, nat, vp);
    ok(pRight.side === 'right' && pRight.left >= 560 && pLeft.side === 'left' && pLeft.left + pLeft.width <= 640);
  });
});

describe('sideinput & barinject', () => {
  it('handles owner election & identity-guarded cleanup', () => {
    const { claimSidebarInput, isSidebarCarryOwner, isSidebarInputCarried } = mod.sideinput;
    const { setBarInjected, getBarInjected, clearBarInjected } = mod.barinject;
    const c1 = claimSidebarInput('sA', { visible: false, expanded: true }), c2 = claimSidebarInput('sA', { visible: true, expanded: true });
    deq([isSidebarInputCarried('sA'), isSidebarCarryOwner('sA', c2.token), isSidebarCarryOwner('sA', c1.token)], [true, true, false]);
    c2.release(); eq(isSidebarCarryOwner('sA', c1.token), true);
    c1.release(); eq(isSidebarInputCarried('sA'), false);
    const f1 = { occurrence: 'main' }, f2 = { occurrence: 'embedded' };
    setBarInjected('sA', f1); setBarInjected('sA', f2); clearBarInjected('sA', f1);
    eq(getBarInjected('sA'), f2);
    clearBarInjected('sA', f2); eq(getBarInjected('sA'), undefined);
  });
  it('extractOfficialBarInject reads shadowed official bar inject face safely', () => {
    const { extractOfficialBarInject } = mod.barinject;
    const retry = () => {};
    const resumeQueue = async () => {};
    const registerFileIntake = () => () => {};
    const stopShortcut = { getSnapshot: () => ['Escape'], subscribe: () => () => {} };
    const entries = [
      { registrant: 'dsh-codinput', options: { priority: -1 }, inject: () => ({ retry: () => {} }) },
      { registrant: 'official', options: { priority: 0 }, inject: (sid) => ({ retry, resumeQueue, registerFileIntake, hooks: { stopShortcut }, sid }) },
    ];
    const got = extractOfficialBarInject(entries, 's1');
    ok(got !== null);
    deq([got.retry, got.resumeQueue, got.registerFileIntake, got.stopShortcut], [retry, resumeQueue, registerFileIntake, stopShortcut]);
    eq(extractOfficialBarInject([{ registrant: 'official', inject: () => { throw new Error('boom'); } }], 's1'), null);
    eq(extractOfficialBarInject([{ registrant: 'dsh-codinput', inject: () => ({ retry }) }], 's1'), null);
  });
});

describe('float3d, float-dock & float-flip', () => {
  it('float3d: spherical wrap symmetry, drag inertia, spring settle & reduced-motion snap', () => {
    const f = mod.float3d, vp = { vw: 1440, vh: 900 };
    const c = f.computeSphericalTarget({ x: 360, y: 330, w: 720, h: 240 }, vp);
    const l = f.computeSphericalTarget({ x: 12, y: 330, w: 720, h: 240 }, vp);
    const r = f.computeSphericalTarget({ x: 708, y: 330, w: 720, h: 240 }, vp);
    const t = f.computeSphericalTarget({ x: 360, y: 12, w: 720, h: 240 }, vp);
    const b = f.computeSphericalTarget({ x: 360, y: 648, w: 720, h: 240 }, vp);
    deq([c.rotX, c.rotY, c.z], [0, 0, 0]);
    ok(l.rotY > 0 && l.rotY < f.MAX_SPHERE_ROT_Y && Math.abs(l.rotY + r.rotY) < 1e-9 && l.z > 0 && Math.abs(l.z - r.z) < 1e-9);
    ok(t.rotX < 0 && t.rotX > -f.MAX_SPHERE_ROT_X && Math.abs(t.rotX + b.rotX) < 1e-9);
    const inertia = f.computeDragInertia(1800, 1800), extreme = f.computeDragInertia(1e6, -1e6);
    ok(inertia.rotY > 0 && inertia.rotY < f.MAX_INERTIA_ROT_Y && inertia.rotX < 0 && inertia.rotX > -f.MAX_INERTIA_ROT_X);
    ok(extreme.rotY <= f.MAX_INERTIA_ROT_Y && extreme.rotX <= f.MAX_INERTIA_ROT_X);

    const box = { x: 708, y: 12, w: 720, h: 240 }, state = f.createFloat3dState({ dragging: true });
    f.recordDragVelocity(state, 40, -20, 0.016);
    for (let i = 0; i < 20; i += 1) eq(f.stepFloat3dSpring(state, box, vp, 1 / 60, false), false);
    ok(state.lift > 0.5 && state.z > f.DRAG_LIFT_Z * 0.5);
    state.dragging = false;
    let settled = false;
    for (let i = 0; i < 240 && !settled; i += 1) settled = f.stepFloat3dSpring(state, box, vp, 1 / 60, false);
    const resting = f.computeSphericalTarget(box, vp), pose = f.poseFromState(state, box, vp);
    ok(settled && Math.abs(state.rotX - resting.rotX) < 1e-6 && Math.abs(state.rotY - resting.rotY) < 1e-6 && state.lift === 0);
    ok(pose.shadowX > 0 && pose.rimX > 0 && pose.glareX >= 8 && pose.glareX <= 92);

    const rm = f.createFloat3dState({ dragging: true });
    f.recordDragVelocity(rm, 80, 80, 0.016);
    eq(f.stepFloat3dSpring(rm, box, vp, 1 / 60, true), true);
    deq([rm.lift, rm.rotX, rm.rotY], [0, resting.rotX, resting.rotY]);
  });
  it('float3d: parseCssTransformPlane, parseTransformOrigin & projective unprojectFloat3dPoint', () => {
    const { parseCssTransformPlane, parseTransformOrigin, unprojectFloat3dPoint } = mod.float3d;
    eachEq(parseCssTransformPlane, [
      ['', null], ['none', null], ['matrix(1, 0, 0, 1, 0, 0)', null], ['matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)', null],
      ['matrix(1, 2)', null], ['matrix3d(1, NaN, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)', null],
    ]);
    deq(parseCssTransformPlane('matrix(0.985, 0, 0, 0.985, 10, -20)'), { m11: 0.985, m12: 0, m14: 0, m21: 0, m22: 0.985, m24: 0, m41: 10, m42: -20, m44: 1 });
    eachDeq((orig) => parseTransformOrigin(orig, 720, 240), [['360px 120px', { x: 360, y: 120 }], ['360px 120px 0px', { x: 360, y: 120 }], ['50% 25%', { x: 360, y: 60 }], ['auto', { x: 360, y: 120 }]]);
    const mul4 = (A, B) => Array.from({ length: 16 }, (_, i) => {
      const r = i % 4, c = (i - r) / 4;
      return A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3];
    });
    for (const [rxDeg, ryDeg, tz] of [[7.5, 9.5, 8], [-12, 15, 32]]) {
      const rx = (rxDeg * Math.PI) / 180, ry = (ryDeg * Math.PI) / 180;
      const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / 1150, 0, 0, 0, 1];
      const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, tz, 1];
      const Rx = [1, 0, 0, 0, 0, Math.cos(rx), Math.sin(rx), 0, 0, -Math.sin(rx), Math.cos(rx), 0, 0, 0, 0, 1];
      const Ry = [Math.cos(ry), 0, -Math.sin(ry), 0, 0, 1, 0, 0, Math.sin(ry), 0, Math.cos(ry), 0, 0, 0, 0, 1];
      const M = mul4(mul4(P, T), mul4(Rx, Ry));
      const plane = parseCssTransformPlane(`matrix3d(${M.map((n) => n.toExponential(12)).join(', ')})`);
      ok(plane !== null);
      for (const u of [-320, -100, 0, 180, 320]) {
        for (const v of [-140, -40, 0, 60, 140]) {
          const wp = M[3] * u + M[7] * v + M[15];
          const back = unprojectFloat3dPoint(500 + (M[0] * u + M[4] * v + M[12]) / wp, 300 + (M[1] * u + M[5] * v + M[13]) / wp, 500, 300, plane);
          ok(back !== null && Math.abs(back.x - (500 + u)) < 1e-6 && Math.abs(back.y - (300 + v)) < 1e-6);
        }
      }
    }
    eq(unprojectFloat3dPoint(100, 100, 0, 0, { m11: 0, m12: 0, m14: 0, m21: 0, m22: 0, m24: 0, m41: 0, m42: 0, m44: 1 }), null);
    eq(unprojectFloat3dPoint(100, 100, 0, 0, { m11: 1, m12: 0, m14: 0, m21: 0, m22: 1, m24: 0, m41: 0, m42: 0, m44: -1 }), null);
  });
  it('float-dock: dock zone bounds, visual box clamping, 0x0/non-finite guards & release outcomes', () => {
    const { computeDockZone, isPointInDockZone, computeDockVisualBox, resolveDockHintPhase, resolveReleaseOutcome } = mod.floatDock;
    const seat = { left: 260, right: 1180, top: 820, bottom: 884 }, zone = computeDockZone(seat, 1440, 900);
    deq(zone, { left: 220, right: 1220, top: 600, bottom: 900 });
    eachEq((x, y) => isPointInDockZone(x, y, zone), [[[720, 750], true], [[720, 500], false], [[100, 750], false]]);
    const visual = computeDockVisualBox(seat, zone, 1440, 900);
    const aboveStats = computeDockVisualBox(seat, zone, 1440, 900, 868);
    const wrapped = computeDockVisualBox(seat, zone, 1440, 900, 840);
    const narrow = computeDockVisualBox(null, computeDockZone(null, 320, 500), 320, 500);
    deq([visual.width, visual.left, aboveStats.top + aboveStats.height, wrapped.top + wrapped.height, narrow.left, narrow.width], [760, 340, 866, 838, 12, 296]);
    ok(visual.top >= 12 && visual.top + visual.height <= 888 && aboveStats.top < visual.top);
    for (const fw of [25.5, 99.5]) {
      const fBox = computeDockVisualBox(null, computeDockZone(null, fw, 0), fw, 0);
      ok(fBox.left >= 12 && fBox.left + fBox.width <= Math.max(13, fw - 12));
    }
    const zZone = computeDockZone({ left: 0, right: 0, top: 0, bottom: 0 }, Number.NaN, Number.POSITIVE_INFINITY);
    const zBox = computeDockVisualBox({ left: 0, right: 0, top: 0, bottom: 0 }, zZone, 800, 600, Number.NaN);
    ok(Number.isFinite(zZone.left) && Number.isFinite(zZone.bottom) && zBox.width > 0 && Number.isFinite(zBox.left) && Number.isFinite(zBox.top));
    deq(computeDockZone({ left: Number.NaN, right: Number.NaN, top: 0, bottom: Number.NaN }, 1000, 800), { left: -40, right: 1040, top: 500, bottom: 800 });
    eachEq(resolveDockHintPhase, [[[false, true, false], 'pulling'], [[false, false, true], 'idle'], [[false, true, true], 'armed'], [[true, true, true], 'armed'], [[true, false, true], 'idle']]);
    eachEq(resolveReleaseOutcome, [[[false, false], 'enter-float'], [[false, true], 'cancel-detach'], [[true, true], 'dock'], [[true, false], 'move-float']]);
  });
  it('float-flip: delta filtering, adaptive duration, seat scale & dock card magnetic delta', () => {
    const { computeFlipDelta, computeFlipDuration, computeSeatEnterScale, computeDockCardDelta } = mod.floatFlip;
    eachEq(computeFlipDelta, [[[500, 672], -172], [[672, 500], 172], [[500, 501], 0], [[100, 900], 0], [[100, 700, 900], -600], [[Number.NaN, 500], 0]]);
    const [dS, dM, dL] = [25, 150, 500].map(computeFlipDuration);
    ok(dS >= 240 && dS <= dM && dM <= dL && dL <= 380);
    eachEq(computeFlipDuration, [[0, 260], [Number.NaN, 260]]);
    ok(Math.abs(computeSeatEnterScale(30, 180) - 30 / 180) < 1e-6);
    eachEq(computeSeatEnterScale, [[[0, 180], 0.02], [[180, 30], 1], [[180, 181], 1], [[Number.NaN, 180], 1]]);
    const dock = computeDockCardDelta({ left: 320, top: 480, width: 700, height: 150 }, { left: 340, top: 600, width: 760, height: 150 });
    ok(dock !== null && dock.dx === -50 && dock.dy === -120 && dock.scale >= 0.92 && dock.scale <= 1);
    deq(computeDockCardDelta({ left: 340, top: 680, width: 820, height: 150 }, { left: 340, top: 600, width: 760, height: 150 }), { dx: 30, dy: 0, scale: 1 });
    deq(computeDockCardDelta({ left: 0, top: 0, width: 360, height: 140 }, { left: 800, top: 700, width: 900, height: 150 }), { dx: -320, dy: -280, scale: 0.92 });
    eq(computeDockCardDelta({ left: 340, top: 600, width: 760, height: 150 }, { left: 340.3, top: 600.2, width: 760, height: 150 }), null);
  });
});

describe('cm & attachments', () => {
  const mkExts = () => mod.cm.createEditorExtensions({ lineNumbers: false, fontFamily: 'monospace', placeholder: '', editable: true });
  it('dragHasFiles & EditorView drop handler blocks file drops without stopping propagation', () => {
    eachEq(mod.attachments.dragHasFiles, [[null, false], [{ types: ['text/plain'] }, false], [{ types: ['Files'] }, true], [{ types: ['Files', 'text/html', 'text/plain'] }, true]]);
    const exts = mkExts();
    mod.EditorState.create({ doc: 'draft:', extensions: exts });
    const drops = exts.flat(Infinity).map((e) => e?.domEventHandlers?.drop).filter((fn) => typeof fn === 'function');
    ok(drops.length >= 1);
    const runDrop = (dataTransfer) => {
      let stopped = 0;
      const ev = { dataTransfer, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped += 1; } };
      return { handled: drops.some((fn) => fn(ev, null) === true), stopped };
    };
    eachDeq(runDrop, [
      [{ types: ['Files'] }, { handled: true, stopped: 0 }],
      [{ types: ['Files', 'text/html', 'text/plain'] }, { handled: true, stopped: 0 }],
      [{ types: ['text/plain'] }, { handled: false, stopped: 0 }],
      [null, { handled: false, stopped: 0 }],
    ]);
  });
  it('WeakMap isolates concurrent multi-view hooks & guards stale cleanup', () => {
    const { setEditorHooks, clearEditorHooks } = mod.cm;
    const keydowns = mkExts().flat(Infinity).map((e) => e?.domEventHandlers?.keydown).filter((fn) => typeof fn === 'function');
    ok(keydowns.length >= 1);
    const dispatch = (view) => keydowns.some((fn) => fn({}, view) === true);
    const view1 = { id: 1 }, view2 = { id: 2 }, hits = [];
    const mkHook = (tag) => ({ onKeydown: () => { hits.push(tag); return true; }, onLocalChange: () => {}, onCaret: () => {}, onCompositionChange: () => {}, onFocusChange: () => {} });
    const h1 = mkHook('v1'), h1New = mkHook('v1-new'), h2 = mkHook('v2');
    setEditorHooks(view1, h1); setEditorHooks(view2, h2);
    deq([dispatch(view1), dispatch(view2), hits], [true, true, ['v1', 'v2']]);
    setEditorHooks(view1, h1New); clearEditorHooks(view1, h1);
    deq([dispatch(view1), hits], [true, ['v1', 'v2', 'v1-new']]);
    clearEditorHooks(view1, h1New);
    deq([dispatch(view1), dispatch(view2)], [false, true]);
    clearEditorHooks(view2, h2);
  });
  it('addFilesToDraft passes uploadImages=true for ordinary sessions and false for subagents', () => {
    const { addFilesToDraft } = mod.attachments;
    const { stash } = mod.services;
    const prevConv = stash.conversation, prevSess = stash.sessions;
    const calls = [];
    let subagent = null;
    try {
      stash.sessions = { binding: () => ({ session: { getSnapshot: () => ({ subagent }) } }) };
      stash.conversation = {
        createDrafts: (sid, files, uploadImages) => { calls.push({ sid, count: files.length, uploadImages }); return [{ kind: 'image', id: 'd1', file: files[0] }]; },
        releaseDraftAttachments: () => {},
      };
      const actions = { addAttachments: () => true };
      eq(addFilesToDraft('s1', actions, [{ name: 'a.png' }]), true);
      subagent = { address: { mode: 'continuable' } };
      eq(addFilesToDraft('s2', actions, [{ name: 'b.png' }]), true);
      deq(calls, [{ sid: 's1', count: 1, uploadImages: true }, { sid: 's2', count: 1, uploadImages: false }]);
    } finally {
      stash.conversation = prevConv;
      stash.sessions = prevSess;
    }
  });
  it('installEditor3dCompat flattens measure, unprojects coords, guards nesting & cleans up', () => {
      const { installEditor3dCompat } = mod.cm, prevCs = globalThis.window.getComputedStyle;
    try {
      let float3dActive = true, measureCount = 0, reqMeasureCount = 0;
      const listeners = new Map(), seenT = [], seenC = [];
      const stage = {
        style: { transform: '' }, offsetWidth: 720, offsetHeight: 240,
        getBoundingClientRect() { return this.style.transform === 'none' ? { left: 100, top: 80, width: 720, height: 240 } : { left: 95, top: 75, width: 730, height: 250 }; },
        closest: (sel) => (sel === '.dci-float[data-float-3d="true"]' && float3dActive ? {} : null),
      };
      const surface = {
        addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
        removeEventListener: (t, fn) => listeners.get(t)?.delete(fn),
      };
      const host = { isConnected: true, closest: (sel) => (sel === '.dci-float-stage' ? stage : sel === '.dci-float .dci-surface' ? surface : null) };
      globalThis.window.getComputedStyle = () => ({ transform: 'matrix(2, 0, 0, 2, 0, 0)', transformOrigin: '360px 120px' });
      const orig = {
        measure() { measureCount += 1; seenT.push(stage.style.transform); },
        posAtCoords(c) { seenC.push({ fn: 'posAtCoords', x: c.x, y: c.y, transform: stage.style.transform }); return 42; },
        posAndSideAtCoords(c) { this.measure(false); seenC.push({ fn: 'posAndSideAtCoords', x: c.x, y: c.y, transform: stage.style.transform }); return { pos: 42, assoc: 1 }; },
        moveVertically(start) { seenT.push(`moveV:${stage.style.transform}`); return start; },
        moveToLineBoundary(start) { this.posAtCoords({ x: 500, y: 240 }); return start; },
      };
      const view = { ...orig, requestMeasure: () => { reqMeasureCount += 1; } };
      const d1 = installEditor3dCompat(view, host);
      view.measure(); deq([measureCount, seenT[0], stage.style.transform], [1, 'none', '']); d1();
      const viewThrow = { ...view, measure() { eq(stage.style.transform, 'none'); throw new Error('boom'); } };
      const dThrow = installEditor3dCompat(viewThrow, host);
      assert.throws(() => viewThrow.measure(), /boom/); eq(stage.style.transform, ''); dThrow();
      view.measure = orig.measure;
      const d2 = installEditor3dCompat(view, host);
      eq(view.posAtCoords({ x: 560, y: 240 }), 42);
      deq([seenC.at(-1), stage.style.transform], [{ fn: 'posAtCoords', x: 510, y: 220, transform: 'none' }, '']);
      deq(view.posAndSideAtCoords({ x: 560, y: 240 }), { pos: 42, assoc: 1 });
      deq([seenC.at(-1), stage.style.transform], [{ fn: 'posAndSideAtCoords', x: 510, y: 220, transform: 'none' }, '']);
      view.moveVertically('sel', true); deq([seenT.at(-1), stage.style.transform], ['moveV:none', '']);
      view.moveToLineBoundary('sel', true);
      deq([seenC.at(-1), stage.style.transform], [{ fn: 'posAtCoords', x: 500, y: 240, transform: 'none' }, '']);
      float3dActive = false; stage.style.transform = 'untouched'; view.posAtCoords({ x: 560, y: 240 });
      deq([seenC.at(-1), stage.style.transform], [{ fn: 'posAtCoords', x: 560, y: 240, transform: 'untouched' }, 'untouched']);
      float3dActive = true; stage.style.transform = '';
      for (const fn of listeners.get('animationend') ?? []) { fn({ animationName: 'other-anim' }); fn({ animationName: 'dci-detach-pop' }); }
      eq(reqMeasureCount, 1); d2(); eq(listeners.get('animationend').size, 0);
      for (const k of Object.keys(orig)) eq(view[k], orig[k]);
    } finally { globalThis.window.getComputedStyle = prevCs; }
  });
  it('baseTheme disables ligatures across .cm-scroller, .cm-content and .cm-line', () => {
    const st = mod.EditorState.create({ doc: 'a->b', extensions: mkExts() });
    const css = st.facet(mod.EditorView.styleModule).map((m) => m.getRules()).join('\n');
    for (const sel of ['.cm-scroller', '.cm-content', '.cm-line']) {
      const ruleMatch = new RegExp(`\\${sel}\\s*\\{[^}]*\\}`).exec(css);
      ok(ruleMatch, `expected rule for ${sel}`);
      ok(ruleMatch[0].includes('font-variant-ligatures: none'), `${sel} missing font-variant-ligatures: none`);
      for (const tag of ['"liga" 0', '"calt" 0', '"clig" 0', '"dlig" 0', '"hlig" 0']) {
        ok(ruleMatch[0].includes(tag), `${sel} missing ${tag}`);
      }
    }
  });
});

describe('userTextMarkdownRule', () => {
  it('matches user bubble text, tracks facts & skips QueueDock/Goal inputs', () => {
    const { USER_TEXT_MARKDOWN_ID, userTextMarkdownRule } = mod.userMsgMd, rule = userTextMarkdownRule();
    ok(rule.id === USER_TEXT_MARKDOWN_ID && rule.order < -10);
    const mkCtx = (facts) => { const reads = []; return { reads, context: { read: (k) => (reads.push(k), facts[k]) } }; };
    const normal = mkCtx({ sessionLabels: ['Session A', '', 42, 'Session B'], skillNames: ['commit', '', null] }), text = '# Hello\n\n@Session A /commit';
    deq(rule.match(text, 0, normal.context), { id: USER_TEXT_MARKDOWN_ID, start: 0, end: text.length, data: { sessionLabels: ['Session A', 'Session B'], skillNames: ['commit'] } });
    ok(normal.reads.includes('sessionLabels') && normal.reads.includes('skillNames'));
    for (const [src, pos, facts] of [[text, 1, {}], ['', 0, {}], [text, 0, { collapseWhitespace: true }], [text, 0, { trimWhitespace: true }], [text, 0, { commands: [{ start: 0, end: 5, name: 'goal' }] }]]) {
      eq(rule.match(src, pos, mkCtx(facts).context), undefined);
    }
  });
});

describe('submission', () => {
  it('resolves steer/queue mode & reads host busyEnter observable safely', () => {
    const { findBusyEnterSource, normalizeBusyEnter, resolveSubmitMode } = mod.submission;
    eachEq(normalizeBusyEnter, [['steer', 'steer'], ['queue', 'queue'], [undefined, 'queue'], ['invalid', 'queue']]);
    eachEq(resolveSubmitMode, [[['steer', true, true], 'steer'], [['queue', true, true], 'queue'], [['steer', false, true], 'queue'], [['steer', true, false], 'queue']]);
    const barObs = { getSnapshot: () => 'steer', subscribe: () => () => {} };
    const settingsObs = { getSnapshot: () => 'queue', subscribe: () => () => {} };
    const codinput = { registrant: 'dsh-codinput', options: { priority: -1, registrant: 'dsh-codinput' }, inject: () => ({ hooks: { busyEnter: settingsObs } }) };
    const broken = { options: { priority: 0 }, inject: () => { throw new Error('session required'); } };
    const official = { options: { priority: 0 }, inject: (sid) => (sid === undefined ? { hooks: { busyEnter: barObs } } : {}) };
    const settings = { options: { id: 'composer-enter' }, inject: () => ({ hooks: { busyEnter: settingsObs } }) };
    deq([findBusyEnterSource([codinput, broken, official], [settings]), findBusyEnterSource([codinput, broken], [settings]), findBusyEnterSource([codinput, broken], [])], [barObs, settingsObs, null]);
  });
});

describe('fonts & i18n', () => {
  it('fonts: sanitizes CSS font-family, preserves , monospace on truncation & derives file names', () => {
    const f = mod.fonts;
    eachEq(f.sanitizeFontInput, [['  Fira Code ; } <script> \n ', 'Fira Code script'], ['   ;;;  ', ''], ['A'.repeat(300), '']]);
    deq(f.splitFontStack(`'JetBrains Mono', "Fira Code", monospace`), [`'JetBrains Mono'`, `"Fira Code"`, 'monospace']);
    eachEq(f.formatFontFamilyName, [['Fira Code', `'Fira Code'`], ['0xProto', `'0xProto'`], ['-0', `'-0'`], ['-1a', `'-1a'`], ['-', `'-'`], ['Default', `'Default'`], ['Initial', `'Initial'`], ['Inherit', `'Inherit'`], ['unset', `'unset'`], ['Revert-Layer', `'Revert-Layer'`], ['Iosevka', 'Iosevka'], ['MONOSPACE', 'monospace'], ['微软雅黑', `'微软雅黑'`]]);
    eachEq(f.buildFontStack, [
      ['', f.DEFAULT_FONT_FAMILY], ['Fira Code', `'Fira Code', ${f.DEFAULT_FONT_FALLBACK}`],
      ['Fira Code, "LXGW WenKai Mono", monospace', `'Fira Code', 'LXGW WenKai Mono', monospace`],
      ['Iosevka, iosevka, monospace, ui-monospace', 'Iosevka, monospace, ui-monospace'],
    ]);
    ok(f.buildFontStack('A'.repeat(240)).length <= 256);
    const trunc = f.buildFontStack(`${'A'.repeat(240)}, ${'B'.repeat(30)}, monospace`);
    ok(trunc.length <= 256 && trunc.endsWith(', monospace'));
    eachEq(f.extractPrimaryFont, [[f.DEFAULT_FONT_FAMILY, 'JetBrains Mono'], [f.DEFAULT_FONT_FALLBACK, ''], [`"Sarasa Mono SC", monospace`, 'Sarasa Mono SC']]);
    eachEq(f.deriveFontNameFromFile, [['C:\\fonts\\MapleMono-NF_CN-Regular.woff2', 'MapleMono NF CN Regular'], ['My,Font-Regular.ttf', 'My Font Regular'], [`'MyFont'.ttf`, 'MyFont'], ['0xProto.otf', '0xProto'], ['.ttf', 'Custom Font']]);
  });
  it('fonts: splits and composes primary + fallback font slots', () => {
    const f = mod.fonts, p = mod.prefs;
    const sysWithFb = `ui-monospace, SFMono-Regular, Menlo, Consolas, 'LXGW WenKai Mono', monospace`;
    eachDeq(f.extractFontSlots, [
      ['', ['', '']],
      [f.DEFAULT_FONT_FALLBACK, ['', '']],
      [f.DEFAULT_FONT_FAMILY, ['JetBrains Mono', '']],
      [`'JetBrains Mono', 'LXGW WenKai Mono', ${f.DEFAULT_FONT_FALLBACK}`, ['JetBrains Mono', 'LXGW WenKai Mono']],
      [sysWithFb, ['', 'LXGW WenKai Mono']],
      [`'Fira Code', monospace`, ['Fira Code', '']],
    ]);
    eachEq(f.cleanFontSlot, [['', ''], ['monospace', ''], [`'Fira Code'`, 'Fira Code'], ['Fira Code, Menlo', 'Fira Code']]);
    eq(f.composeFontStack('', ''), f.DEFAULT_FONT_FALLBACK);
    eq(f.composeFontStack('', 'LXGW WenKai Mono'), sysWithFb);
    eq(f.composeFontStack('JetBrains Mono', ''), f.DEFAULT_FONT_FAMILY);
    eq(f.composeFontStack('JetBrains Mono', 'LXGW WenKai Mono'), `'JetBrains Mono', 'LXGW WenKai Mono', ${f.DEFAULT_FONT_FALLBACK}`);
    eq(f.composeFontStack('Fira Code ; } <script>', '微软雅黑'), `'Fira Code script', '微软雅黑', ${f.DEFAULT_FONT_FALLBACK}`);
    eq(f.composeFontStack('Fira Code, Menlo', ''), `'Fira Code', ${f.DEFAULT_FONT_FALLBACK}`);
    const longComposed = f.composeFontStack('A'.repeat(140), 'B'.repeat(140));
    ok(longComposed.startsWith('A'.repeat(140)) && longComposed.endsWith(', monospace') && longComposed.length <= f.FONT_FAMILY_MAX);
    deq([p.DEFAULT_PREFS.primaryFont, p.DEFAULT_PREFS.fallbackFont], ['JetBrains Mono', '']);
    const composed = p.normalizePrefs({ primaryFont: 'Fira Code', fallbackFont: 'LXGW WenKai Mono' });
    deq([composed.primaryFont, composed.fallbackFont, composed.fontFamily],
      ['Fira Code', 'LXGW WenKai Mono', `'Fira Code', 'LXGW WenKai Mono', ${f.DEFAULT_FONT_FALLBACK}`]);
    const quoted = p.normalizePrefs({ primaryFont: `'Fira Code'`, fallbackFont: 'fira code' });
    deq([quoted.primaryFont, quoted.fallbackFont], ['Fira Code', '']);
    const legacy = p.normalizePrefs({ fontFamily: `'Fira Code', 'LXGW WenKai Mono', ${f.DEFAULT_FONT_FALLBACK}` });
    deq([legacy.primaryFont, legacy.fallbackFont], ['Fira Code', 'LXGW WenKai Mono']);
    eq(p.normalizePrefs({ primaryFont: 'Iosevka', fallbackFont: ';;;' }).fontFamily,
      f.composeFontStack('Iosevka', ''));
    env.storage.clear();
    env.setThrowOnSet(false);
    p.resetPrefsCache();
    p.savePrefs({ primaryFont: 'Fira Code', fallbackFont: 'LXGW WenKai Mono' });
    const updated = p.savePrefs({ fontFamily: 'monospace' });
    deq([updated.fontFamily, updated.primaryFont, updated.fallbackFont], [f.DEFAULT_FONT_FALLBACK, '', '']);
    p.resetPrefsCache();
    eq(p.loadPrefs().fontFamily, f.DEFAULT_FONT_FALLBACK);
    env.storage.clear();
    p.resetPrefsCache();
  });
  it('fonts: custom font import registers unquoted FontFace family name (#23) & retries quoted on SyntaxError', async () => {
    const f = mod.fonts;
    const prevFontFace = globalThis.FontFace;
    const prevDocument = globalThis.document;
    const created = [];
    const added = new Set();
    let failFirstUnquoted = false;
    class FakeFontFace {
      constructor(family, data) {
        if (failFirstUnquoted && family === '0xProto Mono') {
          failFirstUnquoted = false;
          throw new SyntaxError('strict parser');
        }
        this.family = family;
        this.data = data;
      }
      async load() { return this; }
    }
    globalThis.FontFace = function (family, data) { const face = new FakeFontFace(family, data); created.push(face); return face; };
    globalThis.document = { fonts: { add: (face) => added.add(face), delete: (face) => added.delete(face) } };
    try {
      const meta = await f.importCustomFontFile({ name: 'JetBrainsMapleMono-Regular.ttf', size: 16, arrayBuffer: async () => new ArrayBuffer(16) });
      eq(meta.name, 'JetBrainsMapleMono Regular');
      eq(created.length, 1);
      eq(created[0].family, 'JetBrainsMapleMono Regular');
      eq(f.isCustomFontLoaded('JetBrainsMapleMono   Regular'), true);
      failFirstUnquoted = true;
      const meta2 = await f.importCustomFontFile({ name: '0xProto-Mono.otf', size: 16, arrayBuffer: async () => new ArrayBuffer(16) });
      eq(meta2.name, '0xProto Mono');
      eq(created[1].family, `'0xProto Mono'`);
    } finally {
      f.disposeCustomFonts();
      globalThis.FontFace = prevFontFace;
      globalThis.document = prevDocument;
    }
  });
  it('fonts: FontImportError produces typed codes & localized error messages', async () => {
    const { importCustomFontFile, FontImportError } = mod.fonts;
    const offZh = mod.i18n.installI18n({ register: () => () => {}, bind: () => (k) => k, getSnapshot: () => ({ active: 'zh' }), subscribe: () => () => {} });
    await assert.rejects(() => importCustomFontFile({ name: 'bad.exe', size: 10 }), (e) => e instanceof FontImportError && e.code === 'unsupported-format' && e.message.includes('仅支持'));
    await assert.rejects(() => importCustomFontFile({ name: 'empty.woff2', size: 0 }), (e) => e instanceof FontImportError && e.code === 'invalid-size' && e.message.includes('1 B'));
    offZh?.();
  });
  it('i18n: maintains ZH/EN key parity, interpolates params & cleanly switches locales', () => {
    const { ZH, EN, installI18n, subscribeI18n, t, tOptional } = mod.i18n, subs = [];
    const zhKeys = Object.keys(ZH), enKeys = Object.keys(EN);
    ok(zhKeys.length > 0 && zhKeys.every((k) => typeof ZH[k] === 'string' && ZH[k].length > 0 && typeof EN[k] === 'string' && EN[k].length > 0));
    deq(zhKeys, enKeys);
    let active = 'zh', unsubs = 0, emits = 0;
    const mkHost = (getAct, onSub, onUn) => ({ register: () => () => onUn?.(), bind: () => (k) => k, getSnapshot: () => ({ active: getAct() }), subscribe: (fn) => (onSub?.(fn), () => onUn?.()) });
    const off1 = installI18n(mkHost(() => active, (fn) => subs.push(fn), () => { unsubs += 1; }));
    deq([t('tool.context', { percent: '42%' }), tOptional('nonexistent.key')], ['上下文已用 42%', undefined]);
    const unsub = subscribeI18n(() => { emits += 1; });
    subs[0](); eq(emits, 0);
    active = 'en'; subs[0]();
    deq([emits, t('tool.context', { percent: '42%' })], [1, '42% of context used']);
    unsub();
    const off2 = installI18n(mkHost(() => 'zh'));
    eq(unsubs, 3);
    off2?.(); off1?.();
  });
});

describe('build plugins', () => {
  const mdStyles = resolve(rootDir, 'src/client/markdown/styles.ts');
  it('createKatexCssPlugin inlines woff2 fonts into virtual:katex-css', async () => {
    const text = await buildMem({ stdin: { contents: `import css from 'virtual:katex-css'; export default css;`, resolveDir: rootDir, loader: 'js' }, plugins: [createKatexCssPlugin()] });
    ok(text.includes('.katex') && text.includes('data:font/woff2;base64,') && !/url\(["']?fonts\//.test(text));
  });
  it('createCssMinifyPlugin minifies static CSS template modules', async () => {
    const text = await buildMem({ entryPoints: [mdStyles], plugins: [createCssMinifyPlugin({ minify: true })] });
    ok(text.length < readFileSync(mdStyles, 'utf8').length && !text.includes('===== A.') && text.includes('.dci-preview'));
  });
  it('createCssMinifyPlugin leaves sources untouched when minify=false', async () => {
    const text = await buildMem({ entryPoints: [mdStyles], plugins: [createCssMinifyPlugin({ minify: false })] });
    ok(text.includes('.dci-preview'));
  });
});

describe('property-based suites', () => {
  const pbtDir = resolve(rootDir, 'scripts', 'pbt');
  const pbtFiles = readdirSync(pbtDir).filter((name) => name.endsWith('.test.mjs')).sort();
  ok(pbtFiles.length > 0, 'expected scripts/pbt/*.test.mjs files to be present');

  for (const file of pbtFiles) {
    it(file, async () => {
      const filePath = resolve(pbtDir, file);
      try {
        await execFileAsync(process.execPath, ['--test', filePath], {
          cwd: rootDir,
          maxBuffer: 10 * 1024 * 1024,
        });
      } catch (err) {
        const details = [err?.message, err?.stdout, err?.stderr].filter(Boolean).join('\n');
        assert.fail(`PBT suite ${file} failed:\n${details}`);
      }
    });
  }
});
