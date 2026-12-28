/** 文案国际化：优先宿主 locale 服务，缺键/未就绪时回退内置双语词典。 */
import { useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';

export type TranslateParams = Record<string, string | number>;
type Translator = (key: string, params?: TranslateParams) => string;

const NS = 'dsh-codinput';
const DICT = {
  'head.edit': ['编辑', 'Edit'],
  'head.live': ['实时预览', 'Live preview'],
  'head.preview': ['预览', 'Preview'],
  'head.editOnly': ['仅编辑', 'Edit only'],
  'head.liveOnly': ['实时预览', 'Live preview'],
  'head.previewOnly': ['仅预览', 'Preview only'],
  'head.split': ['编辑 + 预览', 'Edit + Preview'],
  'editor.placeholder': ['描述你想要构建的内容，/ 调用指令，@ 文件或对话', 'Describe what you want to build — / for commands, @ for files or chats'],
  'preview.empty': ['暂无可预览内容', 'Nothing to preview'],
  'tool.command': ['指令（/）', 'Commands (/)'],
  'tool.send': ['发送消息', 'Send message'],
  'tool.sending': ['正在发送消息', 'Sending message'],
  'tool.continue': ['继续生成', 'Continue generating'],
  'tool.resumeQueue': ['继续执行队列', 'Resume queue'],
  'tool.resumeQueueFailed': ['恢复队列失败', 'Failed to resume queue'],
  'tool.sendQueue': ['排队发送', 'Queue message'],
  'tool.sendSteer': ['插话发送', 'Steer message'],
  'tool.model': ['选择模型，当前 {name}', 'Select model, current {name}'],
  'tool.modelPlain': ['选择模型', 'Select model'],
  'tool.context': ['上下文已用 {percent}', '{percent} of context used'],
  'tool.contextTitle': ['上下文已用', 'Context used'],
  'hero.chooseWorkspace': ['选择工作区开始对话', 'Choose a workspace to start'],
  'attach.group': ['草稿附件', 'Draft attachments'],
  'attach.uploading': ['上传中…', 'Uploading…'],
  'attach.failed': ['上传失败', 'Upload failed'],
  'attach.retry': ['重试上传', 'Retry upload'],
  'attach.remove': ['移除附件 {name}', 'Remove attachment {name}'],
  'attach.scrollLeft': ['向左滚动附件', 'Scroll attachments left'],
  'attach.scrollRight': ['向右滚动附件', 'Scroll attachments right'],
  'attach.channelUnavailable': ['附件通道不可用', 'Attachment channel unavailable'],
  'attach.pending': ['待上传文件 {name}', 'Pending file {name}'],
  'stats.prompt': ['系统提示词', 'System prompt'],
  'stats.tools': ['工具定义', 'Tool definitions'],
  'stats.messages': ['对话消息', 'Messages'],
  'menu.model': ['模型', 'Model'],
  'menu.reasoning': ['推理等级', 'Reasoning effort'],
  'menu.reasoningNone': ['当前模型未提供推理等级。', 'The current model exposes no reasoning effort.'],
  'menu.refreshingModels': ['正在刷新模型列表…', 'Refreshing model list…'],
  'menu.noModels': ['没有可用的模型。', 'No models available.'],
  'menu.back': ['返回', 'Back'],
  'md.mermaidError': ['Mermaid 渲染失败', 'Mermaid render failed'],
  'perm.trigger': ['访问模式，当前：{name}', 'Access mode, current: {name}'],
  'perm.confirmTitle': ['确认启用完全权限？', 'Enable full access?'],
  'perm.confirmEnable': ['启用完全权限', 'Enable full access'],
  'perm.warning': ['启用完全权限后，智能体将减少确认步骤，并且可以直接执行更多操作，包括敏感操作、文件修改或外部命令。仅建议在你信任当前任务时使用。', 'With full access the agent skips most confirmations and can perform more actions directly, including sensitive operations, file writes, or external commands. Only use it when you trust the current task.'],
  'perm.ack': ['我已了解风险，并愿意继续', 'I understand the risk and want to continue'],
  'perm.cancel': ['取消', 'Cancel'],
  'perm.close': ['关闭', 'Close'],
  'perm.switchFailed': ['权限切换失败', 'Failed to switch permission'],
  'perm.channelRejected': ['命令通道拒绝', 'Command channel rejected'],
  'perm.noInputSurface': ['无可用输入面', 'No input surface available'],
  'perm.preset.read-only': ['仅可查看', 'Read only'],
  'perm.preset.workspace-write': ['工作区内修改', 'Write in workspace'],
  'perm.preset.danger-full-access': ['完全权限', 'Full access'],
  'set.groupGeneral': ['常规与视图', 'General & Layout'],
  'set.groupEditor': ['编辑器与字体', 'Editor & Font'],
  'set.groupMarkdown': ['Markdown 排版与连字', 'Markdown & Ligatures'],
  'set.groupUserMsg': ['用户消息', 'User Messages'],
  'set.groupHotkeys': ['快捷键与重置', 'Shortcuts & Reset'],
  'set.enabled': ['启用接管', 'Take over composer'],
  'set.enabledDesc': ['关闭即恢复官方输入框，草稿不丢；/codinput 同样可切换', 'Turning it off restores the official composer; the draft is kept. /codinput toggles it too.'],
  'set.userMarkdown': ['用户消息 Markdown 渲染', 'Markdown for user messages'],
  'set.userMarkdownDesc': ['右侧自己发出的消息按 Markdown 排版；关闭后恢复官方纯文本', 'Render your own (right-side) messages as Markdown; off restores official plain text'],
  'set.userMessageMono': ['用户消息使用编辑器字体', 'Use editor font in user messages'],
  'set.userMessageMonoDesc': ['用户消息正文改用当前编辑器字体；需开启上方 Markdown 渲染', 'Render user message prose in the active editor font (requires Markdown rendering above)'],
  'umsg.copy': ['复制', 'Copy'],
  'umsg.copied': ['已复制', 'Copied'],
  'umsg.referenceSummary': ['引用：{labels}', 'Referenced: {labels}'],
  'umsg.referenceSeparator': ['、', ', '],
  'umsg.clock.md': ['{m}月{d}日', '{m}/{d}'],
  'umsg.clock.ymd': ['{y}年{m}月{d}日', '{y}/{m}/{d}'],
  'umsg.extraBlock': ['额外内容块', 'Extra content block'],
  'umsg.image': ['图片', 'Image'],
  'set.lineNumbers': ['显示行号', 'Show line numbers'],
  'set.lineNumbersDesc': ['当前行与行号高亮常开', 'The current line and its gutter number stay highlighted'],
  'set.previewMono': ['预览使用编辑器字体', 'Use editor font in previews'],
  'set.previewMonoDesc': ['实时预览与分屏预览正文改用当前编辑器字体；关闭后恢复阅读字体，代码块不受影响', 'Render Live Preview and split preview prose in the active editor font; off restores the reading font (code blocks unaffected)'],
  'set.ligatures': ['启用字体连字', 'Font ligatures'],
  'set.ligaturesDesc': ['在实时预览、分屏预览与用户消息中启用 ->、!== 等连字；纯编辑态保持字面显示以防吞字', 'Enable -> and !== ligatures in Live Preview, split preview, and user messages; raw editing stays literal'],
  'set.fontSampleLiteral': ['编辑器 · 字面渲染', 'Editor · Literal'],
  'set.fontSampleLigatureOn': ['预览 · 连字已开启', 'Preview · Ligatures on'],
  'set.fontSampleLigatureOff': ['预览 · 连字已关闭', 'Preview · Ligatures off'],
  'set.float3d': ['3D 悬浮', '3D float'],
  'set.float3dDesc': ['悬浮模式下以视口中心为球心呈 3D 球面朝向，拖动时叠加浮空与惯性回弹，配动态投影与边缘反光', 'In floating mode, orient the card on a subtle sphere around the viewport center with drag lift, inertia settle, dynamic shadows, and rim highlights'],
  'set.font': ['编辑器字体', 'Editor font'],
  'set.fontDesc': ['选择预设、本机字体或导入字体文件，自动补全等宽回退链', 'Pick a preset, local system font, or import a font file; monospace fallback is added automatically'],
  'set.fontPrimary': ['首选字体', 'Primary font'],
  'set.fontPrimaryDesc': ['优先用此字体渲染；缺少某个字形时自动退到备选字体（同 VS Code 的 editor.fontFamily）', 'Render glyphs with this font first; missing glyphs fall back to the fallback font (like VS Code editor.fontFamily)'],
  'set.fontFallback': ['备选字体', 'Fallback font'],
  'set.fontFallbackDesc': ['首选字体中没有对应文字时改用此字体显示；留空则只用系统等宽回退', 'Used for characters missing from the primary font; leave empty to rely on system monospace only'],
  'set.fontFallbackNone': ['不使用备选字体', 'No fallback font'],
  'set.fontSystemDefault': ['系统等宽字体', 'System Monospace'],
  'set.fontSearchPlaceholder': ['搜索字体，或输入任意字体名 / CSS font-family…', 'Search fonts or enter any font name / CSS font-family…'],
  'set.fontUseCustom': ['使用自定义字体：{name}', 'Use custom font: {name}'],
  'set.fontGroupImported': ['已导入字体', 'Imported fonts'],
  'set.fontGroupPresets': ['推荐字体', 'Recommended'],
  'set.fontGroupSystem': ['本机字体', 'System fonts'],
  'set.fontInstalled': ['已安装', 'Installed'],
  'set.fontLocalTag': ['本地文件', 'Local file'],
  'set.fontScan': ['扫描本机全部字体', 'Scan all system fonts'],
  'set.fontScanning': ['正在扫描…', 'Scanning…'],
  'set.fontScanDenied': ['未授予本机字体访问权限', 'Local font access permission denied'],
  'set.fontImport': ['导入字体文件 (.woff2 / .ttf / .otf)', 'Import font file (.woff2 / .ttf / .otf)'],
  'set.fontImportFailed': ['字体导入失败：{reason}', 'Font import failed: {reason}'],
  'set.fontUnsupportedFormat': ['仅支持 .woff2、.ttf 和 .otf 字体文件', 'Only .woff2, .ttf, and .otf font files are supported'],
  'set.fontInvalidSize': ['字体文件大小必须在 1 B 到 16 MiB 之间', 'Font file must be between 1 B and 16 MiB'],
  'set.fontApiUnavailable': ['当前环境不支持 FontFace API', 'FontFace API is unavailable'],
  'set.fontDisposed': ['字体生命周期已释放', 'Font lifecycle disposed'],
  'set.fontDbFailed': ['字体存储写入失败', 'Font storage write failed'],
  'set.fontRemove': ['移除导入的字体 {name}', 'Remove imported font {name}'],
  'set.fontReset': ['恢复默认字体', 'Reset to default font'],
  'set.fontStatusLoaded': ['已生效 · {name}', 'Active · {name}'],
  'set.fontStatusLocal': ['本地字体 · {name}', 'Local font · {name}'],
  'set.fontStatusFallback': ['未检测到「{name}」，已回退默认等宽', '"{name}" not detected — using fallback'],
  'set.fontStatusSystem': ['系统默认等宽', 'System default monospace'],
  'set.fontSize': ['编辑器字号', 'Editor font size'],
  'set.fontSizeDesc': ['同时作用于代码编辑区与分屏预览（11–24 px），点击数值恢复 13 px', 'Applies to the code editor and split preview (11–24 px); click value to reset to 13 px'],
  'set.fontSizeDec': ['减小字号', 'Decrease font size'],
  'set.fontSizeInc': ['增大字号', 'Increase font size'],
  'set.fontSizeReset': ['恢复默认字号 13 px', 'Reset font size to 13 px'],
  'set.sendKey': ['发送快捷键', 'Send shortcut'],
  'set.sendKeyDesc': ['点击后按下任意组合完成录制；与换行快捷键不得相同', 'Click, then press any combination to record it; must differ from the line-break shortcut'],
  'set.lineBreakKey': ['换行快捷键', 'Line-break shortcut'],
  'set.lineBreakKeyDesc': ['点击后按下任意组合完成录制；与发送快捷键不得相同', 'Click, then press any combination to record it; must differ from the send shortcut'],
  'set.defaultView': ['默认视图', 'Default view'],
  'set.defaultViewDesc': ['接管面板初始显示的形态', 'Initial layout of the takeover panel'],
  'set.recording': ['按键…', 'Press keys…'],
  'set.hotkeyConflict': ['快捷键冲突，请重新按键', 'Shortcut conflicts with another binding'],
  'set.reset': ['恢复默认', 'Reset'],
  'set.resetAction': ['重置', 'Reset'],
  'set.resetAll': ['清空全部 Codinput 偏好', 'Clear all Codinput preferences'],
  'ball.label': ['展开 Codinput 输入面板', 'Open the Codinput input panel'],
  'ball.title': ['展开 Codinput', 'Open Codinput'],
  'side.notice': ['本会话的输入面已在另一个分栏中打开（输入入口唯一）。', "This session's input panel is already open in another split pane (only one input surface exists)."],
  'side.guideDesc': ['代码编辑器风格的输入面板；开启期间主输入框由本面板接管（共用同一台输入机）', 'Code-editor style input panel. While enabled it takes over the composer (sharing the same input machine).'],
  'side.disabled': ['Codinput 接管已关闭：主输入在原输入位（官方输入框）。输入 /codinput 或到 设置 → Codinput 重新开启。', 'Codinput takeover is off: the composer is back at its original place (official input). Type /codinput or open Settings → Codinput to re-enable.'],
  'tool.stop': ['停止生成', 'Stop generating'],
  'image.preview': ['原图预览', 'Original image preview'],
  'image.closePreview': ['关闭原图预览', 'Close original image preview'],
  'image.openOriginal': ['查看原图', 'View original'],
  'image.openOriginalLabel': ['{name}，点击查看原图', '{name}, click to view the original'],
  'cmd.enter': ['进入 Codinput 输入接管', 'Enable the Codinput composer takeover'],
  'cmd.exit': ['退出 Codinput，恢复官方输入框', 'Disable Codinput and restore the official composer'],
  'float.dragToFloat': ['拖动脱出为悬浮窗', 'Drag to float'],
  'float.dragToMove': ['拖动移动，拖回底部恢复普通模式', 'Drag to move; drop at bottom to dock'],
  'float.dockPulling': ['向上拖出以悬浮 · 松手取消', 'Drag up to float · release to cancel'],
  'float.dockIdle': ['拖回底部恢复普通模式', 'Drag to bottom to dock'],
  'float.dockArmed': ['松手恢复普通模式', 'Release to return to normal mode'],
} as const;

export type I18nKey = keyof typeof DICT;
const pickDict = (col: 0 | 1): Record<I18nKey, string> =>
  Object.fromEntries(Object.entries(DICT).map(([k, pair]) => [k, pair[col]])) as Record<I18nKey, string>;
export const ZH: Readonly<Record<I18nKey, string>> = pickDict(0);
export const EN: Readonly<Record<I18nKey, string>> = pickDict(1);

interface LocaleFaceLike {
  register?(ns: string, locale: string, dict: Readonly<Record<string, string>>): (() => void) | void;
  bind?(ns: string): Translator;
  subscribe?(fn: () => void): () => void;
  getSnapshot?(): { active?: string };
}

let hostFace: LocaleFaceLike | null = null;
let bound: Translator | null = null;
let activeLocale = 'zh';
let localeVersion = 0;
let activeCleanup: (() => void) | null = null;
const i18nEmitter = createEmitter('i18n');
const foreignBinds = new Map<string, Translator>();
const emit = (): void => { localeVersion += 1; i18nEmitter.emit(); };

function tryTranslate(fn: Translator | null | undefined, key: string, params?: TranslateParams): string | undefined {
  if (!fn) return undefined;
  try {
    const text = fn(key, params);
    return text && text !== key ? text : undefined;
  } catch { return undefined; }
}

export function installI18n(locale: unknown): (() => void) | undefined {
  const face = locale as LocaleFaceLike | undefined;
  if (!face) return undefined;
  activeCleanup?.();
  hostFace = face;
  foreignBinds.clear();
  const disposers: Array<() => void> = [];
  const pushOff = (off: unknown): void => { if (typeof off === 'function') disposers.push(off as () => void); };
  for (const [loc, dict] of [['zh', ZH], ['en', EN]] as const) {
    try { pushOff(face.register?.(NS, loc, dict)); } catch { /* ignore */ }
  }
  try { bound = face.bind?.(NS) ?? null; } catch { bound = null; }
  try {
    activeLocale = face.getSnapshot?.()?.active || activeLocale;
    pushOff(face.subscribe?.(() => {
      const next = face.getSnapshot?.()?.active;
      if (next && next !== activeLocale) { activeLocale = next; emit(); }
    }));
  } catch { /* ignore */ }
  emit();
  const cleanup = (): void => {
    if (activeCleanup === cleanup) activeCleanup = null;
    for (const off of disposers.splice(0)) { try { off(); } catch { /* ignore */ } }
    if (hostFace === face) { hostFace = null; bound = null; foreignBinds.clear(); }
  };
  activeCleanup = cleanup;
  return cleanup;
}

export function bindForeign(ns: string): Translator | null {
  const cached = foreignBinds.get(ns);
  if (cached) return cached;
  try {
    const foreign = hostFace?.bind?.(ns) ?? null;
    if (foreign) foreignBinds.set(ns, foreign);
    return foreign;
  } catch { return null; }
}

export const subscribeI18n = (fn: () => void): (() => void) => i18nEmitter.subscribe(fn);

function lookup(key: string, params?: TranslateParams): string | undefined {
  const fromHost = tryTranslate(bound, key, params);
  if (fromHost !== undefined) return fromHost;
  const raw = (activeLocale.startsWith('zh') ? ZH : EN)[key as I18nKey] ?? ZH[key as I18nKey];
  if (raw === undefined) return undefined;
  return params ? raw.replace(/\{(\w+)\}/g, (w, k: string) => (params[k] === undefined ? w : String(params[k]))) : raw;
}

const HOST_BAR_KEYS: Partial<Record<I18nKey, string>> = {
  'tool.command': 'input.commands', 'tool.send': 'input.send', 'tool.stop': 'input.stop', 'tool.sending': 'input.sending',
  'tool.sendQueue': 'input.send.queue', 'tool.sendSteer': 'input.send.steer', 'tool.continue': 'input.continue',
  'tool.resumeQueue': 'queue.resume', 'tool.resumeQueueFailed': 'queue.resumeFailed',
  'attach.group': 'attachment.pending', 'attach.uploading': 'file.uploading', 'attach.failed': 'file.uploadFailed',
  'attach.retry': 'file.retry', 'attach.remove': 'file.remove', 'attach.pending': 'file.pending',
};

export const t = (key: I18nKey, params?: TranslateParams): string => lookup(key, params) ?? key;
export const tOptional = (key: string, params?: TranslateParams): string | undefined => lookup(key, params);
export const tBar = (key: I18nKey, params?: TranslateParams): string =>
  (HOST_BAR_KEYS[key] ? tryTranslate(bindForeign('conversation'), HOST_BAR_KEYS[key]!, params) : undefined) ?? t(key, params);
export function useT(): typeof t {
  useSyncExternalStore(subscribeI18n, () => localeVersion, () => localeVersion);
  return t;
}
