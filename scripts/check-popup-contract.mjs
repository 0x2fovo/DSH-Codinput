/**
 * 输入面与安全契约自检（源码级文本不变量，剔除注释后匹配，容忍合理换行与属性顺序）。
 *
 * 1. overlay 座位：CodinputSurface 必须在卡片里渲染 `.dci-overlay-anchor`（零高绝对定位条），
 *    并把唯一一处 `InputSlotSeat` 指向 `conversation.input.overlay`。
 * 2. 样式：`.dci-overlay-anchor` 必须是 `position:absolute` + `inset:0 0 auto` + `height:0`。
 * 3. 模型座：ModelSlot 镜像 single 槽赢家（firstComponentEntry），合成 `renderSlot` 子座与 `locked`。
 * 4. 平台原语：`build.mjs` 与 `package.json` 的 `dsh.client.external` 对齐，且 `@deepseek-ai/dsh-client-ui-primitives` 仅在 build external，不入 `dsh.client.external`。
 * 5. rc.3 适配：附件座镜像、`continueState` + `primaryRetries` + `onRetry`、工具栏 Continue 原语、`registerFileIntake`。
 * 6. 草稿写回按需：`IDLE_PUBLISH_MS`、`flushAndTrack`、`justStartedTrigger`、`flush()`、`onBeforeHostAction`、`draftKind`。
 * 7. float / side 自适应宿主：`useAdaptiveOverlayHost` + 四向选址算法 + 自适应样式。
 * 8. 形态功能对等：side 形态 `barinject` 转存 + `continuation.ts` 共享 + 同步 `getDraft()`。
 * 9. 底部状态栏（StatsRow）原位锚定 + `conversation.composer.dock` 完整镜像（无 `excludeIds`）。
 * 10. B5 Markdown 安全：`FORBID_ATTR` 含 `'style'`、`ALLOW_DATA_ATTR: false`、`renderer.html` 转义原始 HTML。
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const readUtf8 = (rel) => readFile(join(rootDir, rel), 'utf8');

/** 剔除 JS/TS 注释（保留字符串字面量与模板字面量内的文本）。 */
function stripJsComments(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const c = source[i];
        out += c;
        if (c === '\\') {
          i += 1;
          if (i < source.length) out += source[i];
          i += 1;
          continue;
        }
        i += 1;
        if (c === quote) break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** 剔除 CSS 注释（`/* ... *\/`）。 */
function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

const styleFiles = (await readdir(join(rootDir, 'src/client/styles')))
  .filter((name) => name.endsWith('.ts'))
  .sort()
  .map((name) => `src/client/styles/${name}`);

const [
  rawSurface,
  rawSubmitCtl,
  rawCardFileIntake,
  rawModelSlot,
  rawStylesMain,
  rawStyleParts,
  rawBuildScript,
  rawPkg,
  rawBar,
  rawAttachmentsSeat,
  rawToolbar,
  rawEditorPane,
  rawEditorTrack,
  rawOverlayHost,
  rawSidebar,
  rawBarinject,
  rawContinuation,
  rawDockSlot,
  rawStatsRow,
  rawSanitize,
  rawMdExtensions,
] = await Promise.all([
  readUtf8('src/client/components/CodinputSurface.tsx'),
  readUtf8('src/client/components/useSubmitController.ts').catch(() => ''),
  readUtf8('src/client/components/useCardFileIntake.ts').catch(() => ''),
  readUtf8('src/client/components/ModelSlot.tsx'),
  readUtf8('src/client/styles.ts'),
  Promise.all(styleFiles.map(readUtf8)),
  readUtf8('scripts/build.mjs'),
  readUtf8('package.json'),
  readUtf8('src/client/components/CodinputBar.tsx'),
  readUtf8('src/client/components/AttachmentsSeat.tsx'),
  readUtf8('src/client/components/Toolbar.tsx'),
  readUtf8('src/client/components/EditorPane.tsx'),
  readUtf8('src/client/components/editor-track.ts').catch(() => ''),
  readUtf8('src/client/components/overlay-host.ts').catch(() => ''),
  readUtf8('src/client/sidebar.tsx'),
  readUtf8('src/client/barinject.ts').catch(() => ''),
  readUtf8('src/client/continuation.ts').catch(() => ''),
  readUtf8('src/client/components/ComposerDockSlot.tsx'),
  readUtf8('src/client/components/StatsRow.tsx'),
  readUtf8('src/client/markdown/sanitize.ts'),
  readUtf8('src/client/markdown/extensions.ts'),
]);

const surface = stripJsComments(rawSurface);
const submitCtl = stripJsComments(rawSubmitCtl);
const cardFileIntake = stripJsComments(rawCardFileIntake);
const surfaceAll = `${surface}\n${submitCtl}\n${cardFileIntake}`;
const modelSlot = stripJsComments(rawModelSlot);
const styles = stripCssComments([rawStylesMain, ...rawStyleParts].join('\n'));
const buildScript = stripJsComments(rawBuildScript);
const pkg = JSON.parse(rawPkg);
const bar = stripJsComments(rawBar);
const attachmentsSeat = stripJsComments(rawAttachmentsSeat);
const toolbar = stripJsComments(rawToolbar);
const editorPane = stripJsComments(rawEditorPane);
const editorAll = `${editorPane}\n${stripJsComments(rawEditorTrack)}`;
const overlayHost = stripJsComments(rawOverlayHost);
const sidebar = stripJsComments(rawSidebar);
const barinject = stripJsComments(rawBarinject);
const continuation = stripJsComments(rawContinuation);
const dockSlot = stripJsComments(rawDockSlot);
const statsRow = stripJsComments(rawStatsRow);
const sanitize = stripJsComments(rawSanitize);
const mdExtensions = stripJsComments(rawMdExtensions);

const errors = [];

// ---- 1. overlay 座位 ----
const hasOverlayDiv =
  /<div\b(?=[^>]*\bclassName\s*=\s*["']dci-overlay-anchor["'])(?=[^>]*\bdata-composer-overlay\b)[^>]*>/.test(surface);
if (!hasOverlayDiv) {
  errors.push('CodinputSurface must render <div className="dci-overlay-anchor" data-composer-overlay> inside the card');
}
const overlaySeats = surface.match(/<InputSlotSeat\b[^>]*\bslot\s*=\s*\{OVERLAY_SLOT\}/g) ?? [];
if (overlaySeats.length !== 1) {
  errors.push(`CodinputSurface must render exactly one InputSlotSeat for OVERLAY_SLOT (found ${overlaySeats.length})`);
}
for (const replica of ['SlashMenu', 'PopupSelectView']) {
  if (new RegExp(`<${replica}\\b|from\\s+["']\\./${replica}["']`).test(surface)) {
    errors.push(`CodinputSurface must not render the self-drawn ${replica} replica any more (official overlay slot owns it)`);
  }
}

// ---- 2. 锚点样式 ----
const anchorRule = /\.dci-overlay-anchor\s*\{([^}]*)\}/.exec(styles);
if (!anchorRule) {
  errors.push('styles is missing the .dci-overlay-anchor rule');
} else {
  const body = anchorRule[1].replace(/\s+/g, ' ');
  for (const prop of ['position: absolute', 'inset: 0 0 auto', 'height: 0']) {
    if (!body.includes(prop)) errors.push(`.dci-overlay-anchor must declare "${prop}" (official .overlayAnchor parity)`);
  }
}

// ---- 3. 模型座 ----
if (!/firstComponentEntry\(\s*entries\s*\)/.test(modelSlot)) {
  errors.push('ModelSlot must mirror the single-slot winner through firstComponentEntry(entries)');
}
if (!/ownerProps:\s*\{\s*locked\s*,\s*renderSlot\s*\}/.test(modelSlot)) {
  errors.push('ModelSlot must pass { locked, renderSlot } as owner props to the official ModelSelect');
}
for (const kind of ['single-inline', 'list']) {
  if (!new RegExp(`renderChildSlot\\(\\s*["']${kind}["']`).test(modelSlot)) {
    errors.push(`ModelSlot must synthesize child slot "${kind}" via renderChildSlot (official ModelSelect renderSlot contract)`);
  }
}

// ---- 4. 官方原语 external 与 package.json dsh.client.external 对齐 ----
if (!/["']@deepseek-ai\/dsh-client-ui-primitives["']/.test(buildScript)) {
  errors.push('build.mjs must mark @deepseek-ai/dsh-client-ui-primitives as external (baseline platform module)');
}
const dshExternal = pkg?.dsh?.client?.external;
if (!Array.isArray(dshExternal) || dshExternal.join(',') !== 'react,react-dom') {
  errors.push('package.json dsh.client.external must be ["react", "react-dom"] (platform primitives stay external only in build.mjs)');
}
for (const req of ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives']) {
  if (!new RegExp(`["']${req.replace('/', '\\/')}["']`).test(buildScript)) {
    errors.push(`build.mjs external config must include "${req}"`);
  }
}

// ---- 5. rc.3 适配：附件座镜像 + 继续生成/重试 + 文档级粘贴路由 ----
if (!/<AttachmentsSeat\b/.test(surface)) {
  errors.push('CodinputSurface must render the official attachments seat through <AttachmentsSeat>');
}
if (/<AttachmentRail\b|from\s+["']\.\/AttachmentRail["']/.test(surface)) {
  errors.push('CodinputSurface must not render the self-drawn AttachmentRail directly (AttachmentsSeat owns the fallback)');
}
if (!/\bfallbackOnMissing\b/.test(attachmentsSeat)) {
  errors.push('AttachmentsSeat must fall back to the self-drawn rail when the official entry is missing (fallbackOnMissing)');
}
if (!/\bregisterFileIntake\(/.test(surfaceAll)) {
  errors.push('CodinputSurface must register the composer card with the host document paste route (rc.3 registerFileIntake)');
}
if (
  !/\bcontinueState\b/.test(surfaceAll) ||
  !/\bprimaryRetries\s*=\s*\{primaryRetries\}/.test(surface) ||
  !/\bonRetry\s*=\s*\{onRetry\}/.test(surface)
) {
  errors.push('CodinputSurface must implement rc.3 continueState + primaryRetries and pass {primaryRetries, onRetry} to Toolbar');
}
if (!toolbar.includes('IconTriangleRightFillRegular') || !/tBar\(\s*["']tool\.continue["']\s*\)/.test(toolbar)) {
  errors.push('Toolbar must render the official continue triangle primitive and the host-locale continue label when primaryRetries');
}

// ---- 6. 草稿写回按需（0.5.0 连打性能契约） ----
if (!/const\s+IDLE_PUBLISH_MS\s*=\s*\d+/.test(editorPane)) {
  errors.push('EditorPane must debounce host draft publishing (IDLE_PUBLISH_MS) instead of publishing per keystroke');
}
if (!editorPane.includes('flushAndTrack') || !editorAll.includes('justStartedTrigger')) {
  errors.push('EditorPane must expose flushAndTrack() and sync the draft only when a trigger token starts');
}
if (!/editorCtlRef\.current\?\.flush\(\)/.test(surfaceAll)) {
  errors.push('CodinputSurface must flush the local draft before send (editorCtlRef.current?.flush())');
}
if (
  !/\bonPointerDownCapture\s*=\s*\{onOverlayPointerDown\}/.test(surface) ||
  !/\bonBeforeHostAction\s*=\s*\{onOverlayPointerDown\}/.test(surface)
) {
  errors.push('CodinputSurface must flush + re-track before host menu picks (overlay pointerdown capture / toolbar action)');
}
if (!/onBeforeHostAction\?\.\(\)/.test(toolbar)) {
  errors.push('Toolbar must call onBeforeHostAction() before opening the command menu');
}
if (!/\bdraftKind\s*=\s*\{draftKind\}/.test(surface)) {
  errors.push('CodinputSurface must drive composer buttons from the local draft mirror (draftKind)');
}

// ---- 7. float / side 形态：官方 overlay 自适应宿主 ----
if (!overlayHost.includes('useAdaptiveOverlayHost')) {
  errors.push('src/client/components/overlay-host.ts must export useAdaptiveOverlayHost (float/side adaptive overlay host)');
}
for (const token of ['choosePlacement', 'buildCandidates', 'SIDE_MAX_WIDTH', 'CARD_GAP']) {
  if (!overlayHost.includes(token)) errors.push(`overlay-host.ts must keep the four-direction placement algorithm (missing ${token})`);
}
if (!/useAdaptiveOverlayHost\(/.test(surface) || !/\bdata-adaptive\s*=\s*\{overlayAdaptive\b/.test(surface)) {
  errors.push('CodinputSurface must hand the overlay anchor to useAdaptiveOverlayHost and mark it data-adaptive');
}
if (!styles.includes('.dci-overlay-anchor[data-adaptive]') || !styles.includes('var(--dci-overlay-maxh')) {
  errors.push('styles must keep the adaptive overlay host rules (fixed host + --dci-overlay-maxh override)');
}

// ---- 8. 形态功能对等：side 形态 rc.3 信号 + 发送同步读 ----
if (!bar.includes('setBarInjected(')) {
  errors.push('CodinputBar must stash the rc.3 bar inject face for the side form (setBarInjected)');
}
if (
  !sidebar.includes('useBarInjected(') ||
  !/continueState\s*=\s*\{continueState\}/.test(sidebar) ||
  !/registerFileIntake\s*=\s*\{barInjected\?\.registerFileIntake\}/.test(sidebar)
) {
  errors.push('SidebarCodinputBody must consume the stashed bar inject face: continueState + registerFileIntake');
}
if (!/["']conversationContinuation["']/.test(continuation) || !continuation.includes('pendingHumanInput') || !bar.includes('useContinueState(')) {
  errors.push('bar/continuation must read the rc.3 conversationContinuation + inbox projections for Continue/Retry');
}
if (!continuation.includes('useContinueState') || !/from\s+["']\.\/continuation["']/.test(sidebar)) {
  errors.push('Sidebar and bar must share the rc.3 continue/retry read face (continuation.ts)');
}
if (!barinject.includes('retry') || !barinject.includes('registerFileIntake')) {
  errors.push('barinject.ts must relay retry + registerFileIntake');
}
if (!editorPane.includes('getDraft(): string') || !/editorCtlRef\.current\?\.getDraft\(\)/.test(surfaceAll)) {
  errors.push('EditorPane control must expose getDraft() and the send gesture must read it synchronously (same-frame typing+send race)');
}

// ---- 9. 底部状态栏（StatsRow）原位锚定 + 官方 composer.dock 完整镜像契约 ----
if (!/<StatsRowMemo\b/.test(bar)) {
  errors.push('CodinputBar must keep <StatsRowMemo> anchored in place at the conversation bottom');
}
if (/<StatsRowMemo\b|from\s+["']\.\/StatsRow["']/.test(surface)) {
  errors.push('CodinputSurface must not render StatsRowMemo (stats dock stays in CodinputBar across normal/float/side)');
}
if (dockSlot.includes('excludeIds')) {
  errors.push('ComposerDockSlot must mirror the full conversation.composer.dock list slot without excludeIds');
}
if (!/\bdata-slot\s*=\s*\{COMPOSER_DOCK_SLOT\}/.test(dockSlot) || !/display:\s*["']contents["']/.test(dockSlot)) {
  errors.push('ComposerDockSlot must wrap entries in <div data-slot={COMPOSER_DOCK_SLOT} style={{ display: \'contents\' }}> to match official SlotOutlet');
}
if (!/data-composer-dock\s*=\s*["']true["']/.test(statsRow) || /function\s+(?:Pill|TokenPill|StatPanel)\b/.test(statsRow)) {
  errors.push('StatsRow must expose data-composer-dock="true" and must not render self-drawn Pill/TokenPill/StatPanel');
}

// ---- 10. B5 Markdown 安全不变量 ----
if (!/FORBID_ATTR:\s*\[[^\]]*["']style["']/.test(sanitize)) {
  errors.push('markdown/sanitize.ts must forbid inline style attributes (FORBID_ATTR includes "style")');
}
if (!/ALLOW_DATA_ATTR:\s*false/.test(sanitize)) {
  errors.push('markdown/sanitize.ts must set ALLOW_DATA_ATTR: false (explicit data-* allowlist only)');
}
if (!/\bhtml\s*\(\s*\{\s*text\s*\}\s*\)\s*\{[^}]*escapeHtml\(/.test(mdExtensions)) {
  errors.push('markdown/extensions.ts renderer.html must escape raw HTML via escapeHtml()');
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log('Composer contract OK (official overlay + model + attachments seats, official Tooltip, rc.3 continue/retry + file intake, on-demand draft publishing, B5 markdown security)');
}
