/** 输入面与安全契约自检（源码级文本不变量，剔除注释后匹配）。 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const read = (rel, opt) => readFile(join(rootDir, rel), 'utf8').catch((e) => { if (opt) return ''; throw e; });
const stripJs = (src) =>
  src.replace(
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (m) => (m[0] === '/' ? '' : m),
  );

const FILES = [
  ['surface', 'src/client/components/CodinputSurface.tsx'],
  ['modelSlot', 'src/client/components/ModelSlot.tsx'],
  ['styles', 'src/client/styles.ts'],
  ['buildScript', 'scripts/build.mjs'],
  ['pkg', 'package.json'],
  ['bar', 'src/client/components/CodinputBar.tsx'],
  ['attachmentsSeat', 'src/client/components/AttachmentsSeat.tsx'],
  ['toolbar', 'src/client/components/Toolbar.tsx'],
  ['editorPane', 'src/client/components/EditorPane.tsx'],
  ['overlayHost', 'src/client/components/overlay-host.ts', 1],
  ['sidebar', 'src/client/sidebar.tsx'],
  ['barinject', 'src/client/barinject.ts', 1],
  ['continuation', 'src/client/continuation.ts', 1],
  ['dockSlot', 'src/client/components/ComposerDockSlot.tsx'],
  ['statsRow', 'src/client/components/StatsRow.tsx'],
  ['sanitize', 'src/client/markdown/sanitize.ts'],
  ['mdExtensions', 'src/client/markdown/extensions.ts'],
];

const s = Object.fromEntries(
  await Promise.all(FILES.map(async ([k, p, opt]) => {
    const raw = await read(p, opt);
    return [k, k === 'styles' ? raw.replace(/\/\*[\s\S]*?\*\//g, '') : k === 'pkg' ? raw : stripJs(raw)];
  })),
);
const pkg = JSON.parse(s.pkg);
const anchorRule = /\.dci-overlay-anchor\s*\{([^}]*)\}/.exec(s.styles);
const anchorBody = anchorRule ? anchorRule[1].replace(/\s+/g, ' ') : '';
const overlaySeats = s.surface.match(/<InputSlotSeat\b[^>]*\bslot\s*=\s*\{OVERLAY_SLOT\}/g) ?? [];
const dshExternal = pkg?.dsh?.client?.external;

const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };

// 1. overlay 座位
check(/<div\b(?=[^>]*\bclassName\s*=\s*["']dci-overlay-anchor["'])(?=[^>]*\bdata-composer-overlay\b)[^>]*>/.test(s.surface),
  'CodinputSurface must render <div className="dci-overlay-anchor" data-composer-overlay> inside the card');
check(overlaySeats.length === 1, `CodinputSurface must render exactly one InputSlotSeat for OVERLAY_SLOT (found ${overlaySeats.length})`);
for (const r of ['SlashMenu', 'PopupSelectView']) {
  check(!new RegExp(`<${r}\\b|from\\s+["']\\./${r}["']`).test(s.surface), `CodinputSurface must not render self-drawn ${r} replica`);
}
// 2. 锚点样式
check(Boolean(anchorRule), 'styles is missing the .dci-overlay-anchor rule');
if (anchorRule) {
  for (const prop of ['position: absolute', 'inset: 0 0 auto', 'height: 0']) {
    check(anchorBody.includes(prop), `.dci-overlay-anchor must declare "${prop}" (official .overlayAnchor parity)`);
  }
}
// 3. 模型座
check(/firstComponentEntry\(\s*entries\s*\)/.test(s.modelSlot), 'ModelSlot must mirror single-slot winner via firstComponentEntry(entries)');
check(/ownerProps:\s*\{\s*locked\s*,\s*renderSlot\s*\}/.test(s.modelSlot), 'ModelSlot must pass { locked, renderSlot } as owner props');
for (const kind of ['single-inline', 'list', 'keyed']) {
  check(new RegExp(`renderChildSlot\\(\\s*["']${kind}["']`).test(s.modelSlot), `ModelSlot must synthesize child slot "${kind}" via renderChildSlot`);
}
check(/conversation\.input\.model\.pane/.test(s.modelSlot), 'ModelSlot must forward the conversation.input.model.pane keyed child slot');
check(/conversation\.input\.model\.teamIcon/.test(s.modelSlot), 'ModelSlot must forward the conversation.input.model.teamIcon single-inline child slot');
// 4. 官方原语 external 与 package.json dsh.client.external 对齐
check(/["']@deepseek-ai\/dsh-client-ui-primitives["']/.test(s.buildScript), 'build.mjs must mark @deepseek-ai/dsh-client-ui-primitives as external');
check(Array.isArray(dshExternal) && dshExternal.join(',') === 'react,react-dom', 'package.json dsh.client.external must be ["react", "react-dom"]');
for (const req of ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives']) {
  check(new RegExp(`["']${req.replace('/', '\\/')}["']`).test(s.buildScript), `build.mjs external config must include "${req}"`);
}
// 5. rc.3 适配：附件座镜像 + 继续生成/重试 + 文档级粘贴路由
check(/<AttachmentsSeat\b/.test(s.surface), 'CodinputSurface must render official attachments seat through <AttachmentsSeat>');
check(!/<AttachmentRail\b|from\s+["']\.\/AttachmentRail["']/.test(s.surface), 'CodinputSurface must not render AttachmentRail directly');
check(/\bfallbackOnMissing\b/.test(s.attachmentsSeat), 'AttachmentsSeat must fall back when official entry is missing (fallbackOnMissing)');
check(/\bregisterFileIntake\(/.test(s.surface), 'CodinputSurface must register card with host paste route (rc.3 registerFileIntake)');
check(/\bcontinueState\b/.test(s.surface) && /\bprimaryRetries\s*=\s*\{primaryRetries\}/.test(s.surface) && /\bonRetry\s*=\s*\{onRetry\}/.test(s.surface),
  'CodinputSurface must implement rc.3 continueState + primaryRetries and pass {primaryRetries, onRetry} to Toolbar');
check(s.toolbar.includes('IconTriangleRightFillRegular') && /tBar\(\s*["']tool\.continue["']\s*\)/.test(s.toolbar),
  'Toolbar must render official continue triangle primitive and tool.continue label');
// 6. 草稿写回按需
check(/const\s+IDLE_PUBLISH_MS\s*=\s*\d+/.test(s.editorPane), 'EditorPane must debounce host draft publishing (IDLE_PUBLISH_MS)');
check(s.editorPane.includes('flushAndTrack') && s.editorPane.includes('justStartedTrigger'), 'EditorPane must expose flushAndTrack() + justStartedTrigger');
check(/editorCtlRef\.current\?\.flush\(\)/.test(s.surface), 'CodinputSurface must flush local draft before send');
check(/\bonPointerDownCapture\s*=\s*\{onOverlayPointerDown\}/.test(s.surface) && /\bonBeforeHostAction\s*=\s*\{onOverlayPointerDown\}/.test(s.surface),
  'CodinputSurface must flush + re-track before host menu picks');
check(/onBeforeHostAction\?\.\(\)/.test(s.toolbar), 'Toolbar must call onBeforeHostAction() before opening command menu');
check(/\bdraftKind\s*=\s*\{draftKind\}/.test(s.surface), 'CodinputSurface must drive composer buttons from draftKind');
// 7. float / side 形态：官方 overlay 自适应宿主
check(s.overlayHost.includes('useAdaptiveOverlayHost'), 'overlay-host.ts must export useAdaptiveOverlayHost');
for (const tok of ['choosePlacement', 'buildCandidates', 'SIDE_MAX_WIDTH', 'CARD_GAP']) {
  check(s.overlayHost.includes(tok), `overlay-host.ts must keep four-direction placement algorithm (missing ${tok})`);
}
check(/useAdaptiveOverlayHost\(/.test(s.surface) && /\bdata-adaptive\s*=\s*\{overlayAdaptive\b/.test(s.surface),
  'CodinputSurface must hand overlay anchor to useAdaptiveOverlayHost with data-adaptive');
check(s.styles.includes('.dci-overlay-anchor[data-adaptive]') && s.styles.includes('var(--dci-overlay-maxh'),
  'styles must keep adaptive overlay host rules (fixed host + --dci-overlay-maxh)');
// 8. 形态功能对等：side 形态 rc.3 信号 + 发送同步读
check(s.bar.includes('setBarInjected('), 'CodinputBar must stash rc.3 bar inject face (setBarInjected)');
check(s.sidebar.includes('useBarInjected(') && /continueState\s*=\s*\{continueState\}/.test(s.sidebar) && /registerFileIntake\s*=\s*\{barInjected\?\.registerFileIntake\}/.test(s.sidebar),
  'SidebarCodinputBody must consume stashed bar inject face: continueState + registerFileIntake');
check(/["']conversationContinuation["']/.test(s.continuation) && s.continuation.includes('pendingHumanInput') && s.bar.includes('useContinueState('),
  'bar/continuation must read rc.3 conversationContinuation + pendingHumanInput');
check(s.continuation.includes('useContinueState') && /from\s+["']\.\/continuation["']/.test(s.sidebar),
  'Sidebar and bar must share rc.3 continue/retry read face (continuation.ts)');
check(s.barinject.includes('retry') && s.barinject.includes('registerFileIntake'), 'barinject.ts must relay retry + registerFileIntake');
check(s.editorPane.includes('getDraft(): string') && /editorCtlRef\.current\?\.getDraft\(\)/.test(s.surface),
  'EditorPane must expose getDraft() and send gesture must read it synchronously');
// 9. 底部状态栏（StatsRow）原位锚定 + 官方 composer.dock 完整镜像契约
check(/<StatsRowMemo\b/.test(s.bar), 'CodinputBar must keep <StatsRowMemo> anchored in place');
check(!/<StatsRowMemo\b|from\s+["']\.\/StatsRow["']/.test(s.surface), 'CodinputSurface must not render StatsRowMemo');
check(!s.dockSlot.includes('excludeIds'), 'ComposerDockSlot must mirror full conversation.composer.dock without excludeIds');
check(/\bdata-slot\s*=\s*\{COMPOSER_DOCK_SLOT\}/.test(s.dockSlot) && /display:\s*["']contents["']/.test(s.dockSlot),
  "ComposerDockSlot must wrap entries in <div data-slot={COMPOSER_DOCK_SLOT} style={{ display: 'contents' }}>");
check(/data-composer-dock\s*=\s*["']true["']/.test(s.statsRow) && !/function\s+(?:Pill|TokenPill|StatPanel)\b/.test(s.statsRow),
  'StatsRow must expose data-composer-dock="true" and must not render self-drawn Pill/TokenPill/StatPanel');
// 10. B5 Markdown 安全不变量
check(/FORBID_ATTR:\s*\[[^\]]*["']style["']/.test(s.sanitize), 'markdown/sanitize.ts must forbid inline style (FORBID_ATTR includes "style")');
check(/ALLOW_DATA_ATTR:\s*false/.test(s.sanitize), 'markdown/sanitize.ts must set ALLOW_DATA_ATTR: false');
check(/\bhtml\s*\(\s*\{\s*text\s*\}\s*\)\s*\{[^}]*escapeHtml\(/.test(s.mdExtensions), 'markdown/extensions.ts renderer.html must escape raw HTML via escapeHtml()');

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log('Composer contract OK (official overlay + model + attachments seats, official Tooltip, rc.3 continue/retry + file intake, on-demand draft publishing, B5 markdown security)');
}
