/**
 * 旧 0.2.0 宿主回退：`conversation.chat.node` 键控座的 user / steering 遮蔽气泡。
 * 0.2.2+ 宿主由 `UserMessageMarkdown.tsx` 的 `uiConversation.userText` 规则整段接管，
 * 本模块仅作为旧代宿主与 `FactoryOutlet` 回退保留。
 */

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { fileExtension, fileSizeText } from '../attachments';
import type { SlotRegisterOptions } from '../host-types';
import { bindForeign, t, useT, type I18nKey, type TranslateParams } from '../i18n';
import { FileGlyph } from '../icons';
import { copyTextToClipboard } from '../markdown';
import { stringArray, UserMessageMarkdownBody } from './UserMessageMarkdown';

export function userMarkdownRegistrations(): { options: SlotRegisterOptions; component: unknown }[] {
  // 旧 0.2.0 宿主回退：user 落库用户消息；steering 落库插队消息。同一气泡渲染。
  return (['user', 'steering'] as const).map((key) => ({
    options: {
      name: 'conversation.chat.node',
      key,
      priority: -1,
      registrant: 'dsh-codinput',
    },
    component: UserMessageMarkdown,
  }));
}

interface TextBlock {
  type: 'text';
  text?: string;
}
interface ImageBlock {
  type: 'image';
  attachment?: unknown;
}
interface FileBlock {
  type: 'file';
  attachment?: { name?: string; bytes?: number };
}

interface UserMessageData {
  content?: readonly unknown[];
  referenceLabels?: readonly string[];
  skillNames?: readonly string[];
  time?: unknown;
  /** 官方 messageDefinition 落在 user/steering 节点上的消息源（鸭子切面）。 */
  source?: unknown;
}

/** 0.2.0 宿主座位：官方 MessageImages（缩略图 + 灯箱）的便携 prop 形态。 */
type RenderMessageImages = (args: { images: readonly unknown[]; align: string; compact?: boolean }) => ReactNode;

/** 0.2.2 宿主座位：键控条目 kit 固定下发的 Factory 渲染器（boundRenderFactorySlot）。 */
type RenderFactorySlot = (
  name: string,
  props: Record<string, unknown>,
  options?: { fallback?: ReactNode },
) => ReactNode;

export interface UserMessageMarkdownProps {
  node?: { kind?: string; data?: UserMessageData } | undefined;
  /** 0.2.0 宿主：图片缩略/灯箱官方座位（0.2.2 已移除此 prop，改走 Factory）。 */
  renderMessageImages?: RenderMessageImages | undefined;
  /**
   * 0.2.2 宿主：官方 UserMessageNodeView 同座下发的 Factory seat。附件行委托
   * conversation.chat.user.content；旧宿主没有该 Factory 时 FactoryOutlet 会渲染
   * options.fallback（本组件传入旧座位/文件卡链路，不静默丢内容）。
   */
  renderFactorySlot?: RenderFactorySlot | undefined;
  /** 0.2.2 用户节点 owner props 直传的授权图片加载器（官方同座）。 */
  loadImage?: unknown;
  openFile?: ((path: string) => void) | undefined;
  openSkill?: ((name: string) => void) | undefined;
}

interface ContentParts {
  text: string;
  /** 图片：官方 contentParts 把它包成 { attachment: ImageAttachmentRef }——官方 ImageGallery
   * 的 React key 读 image.attachment.attachmentId；裸 ref 会让 key 计算访问 preview.url 崩。 */
  attachments: ({ type: 'image'; image: { attachment: unknown } } | { type: 'file'; file: { name?: string; bytes?: number } })[];
  rest: unknown[];
}

/** 官方 contentParts 逐值复刻：文本串接、图片/文件附件、未知块入 rest。 */
function contentParts(content: readonly unknown[] | undefined): ContentParts {
  const parts: ContentParts = { text: '', attachments: [], rest: [] };
  if (!Array.isArray(content)) return parts;
  const texts: string[] = [];
  for (const block of content) {
    const b = block as Partial<TextBlock> | Partial<ImageBlock> | Partial<FileBlock> | null;
    if (b && b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
    else if (b && b.type === 'image' && b.attachment !== undefined) parts.attachments.push({ type: 'image', image: { attachment: b.attachment } });
    else if (b && b.type === 'file' && b.attachment !== undefined) parts.attachments.push({ type: 'file', file: (b.attachment ?? {}) as { name?: string; bytes?: number } });
    else parts.rest.push(block);
  }
  parts.text = texts.join('');
  return parts;
}

/* ---------- 官方 locale（chat 命名空间）优先，缺失退内置词典 ---------- */

interface TranslatorLike {
  (key: string, params?: TranslateParams): string;
}

function officialText(key: string, fallbackKey: I18nKey, params?: TranslateParams): string {
  const chatT = bindForeign('chat') as TranslatorLike | null;
  if (chatT) {
    try {
      const value = chatT(key, params);
      if (value && value !== key) return value;
    } catch {
      /* 落内置词典 */
    }
  }
  return t(fallbackKey, params);
}

function referenceSeparator(): string {
  const chatT = bindForeign('chat') as TranslatorLike | null;
  if (chatT) {
    try {
      const value = chatT('message.referenceSeparator');
      if (value && value !== 'message.referenceSeparator') return value;
    } catch {
      /* 落内置词典 */
    }
  }
  return t('umsg.referenceSeparator');
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 官方 formatMessageClock 复刻：当天 HH:MM，跨天「M月D日 HH:MM」，跨年带年份。 */
function messageClock(time: unknown, now = Date.now()): string {
  const ms = typeof time === 'number' ? time : typeof time === 'string' ? Date.parse(time) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const n = new Date(now);
  const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return clock;
  const params = { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  return `${officialText(d.getFullYear() === n.getFullYear() ? 'clock.md' : 'clock.ymd', d.getFullYear() === n.getFullYear() ? 'umsg.clock.md' : 'umsg.clock.ymd', params)} ${clock}`;
}

/* ---------- 图标（官方 MessageIconActions glyph 逐字路径） ---------- */

function CopyGlyph(): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.52075" y="4.07373" width="10.3932" height="10.3932" rx="2" stroke="currentColor" />
      <path
        d="M11.9792 1.53296C13.36 1.53296 14.4792 2.65225 14.4792 4.03296V9.42847C14.4792 10.3756 13.9521 11.1987 13.1755 11.6228V10.3298C13.3652 10.0787 13.4792 9.7674 13.4792 9.42847V4.03296C13.4792 3.20453 12.8077 2.53296 11.9792 2.53296H6.58374C6.27966 2.53301 5.99684 2.6235 5.7605 2.77905H4.42358C4.85652 2.03463 5.66056 1.53304 6.58374 1.53296H11.9792Z"
        fill="currentColor"
      />
    </svg>
  );
}

function CheckGlyph(): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor" />
    </svg>
  );
}

/** 消息文件卡（官方 FileCard 复刻；glyph 用通用文件形，与草稿附件轨一致）。 */
function MessageFileCard({ file }: { file: { name?: string; bytes?: number } }): JSX.Element {
  const name = typeof file.name === 'string' ? file.name : '';
  const bytes = typeof file.bytes === 'number' ? file.bytes : 0;
  const meta = [fileExtension(name).toUpperCase().slice(0, 8), fileSizeText(bytes)].filter(Boolean).join(' ');
  return (
    <span className="dci-umsg-file" title={name}>
      <span className="dci-umsg-fileglyph">
        <FileGlyph />
      </span>
      <span className="dci-umsg-filecontent">
        <span className="dci-umsg-filename">{name}</span>
        <span className="dci-umsg-filemeta">{meta}</span>
      </span>
    </span>
  );
}

/** 旧/异形宿主缺 renderMessageImages 座位 prop 时的图片降级卡（不静默丢内容）。 */
function MessageImageFallback({ image }: { image: { attachment: unknown } }): JSX.Element {
  const att = (image.attachment ?? {}) as { name?: unknown; mediaType?: unknown; bytes?: unknown };
  const name = typeof att.name === 'string' && att.name !== '' ? att.name : t('umsg.image');
  const media = typeof att.mediaType === 'string' ? att.mediaType.replace(/^image\//i, '').toUpperCase() : '';
  const meta = [media, typeof att.bytes === 'number' ? fileSizeText(att.bytes) : ''].filter(Boolean).join(' ');
  return (
    <span className="dci-umsg-file" data-image-fallback="true" title={name}>
      <span className="dci-umsg-fileglyph">
        <FileGlyph />
      </span>
      <span className="dci-umsg-filecontent">
        <span className="dci-umsg-filename">{name}</span>
        <span className="dci-umsg-filemeta">{meta}</span>
      </span>
    </span>
  );
}

/**
 * 附件行回退：0.2.2 主路径由官方 content Factory 渲染（见 view），只有旧宿主的
 * FactoryOutlet fallback 才会走到这里——0.2.0 宿主用其 renderMessageImages 座位
 * （官方缩略图 + 灯箱），再缺则保留文件卡降级，保证内容不静默丢失。
 */
function AttachmentRowFallback({
  attachments,
  renderMessageImages,
}: {
  attachments: ContentParts['attachments'];
  renderMessageImages?: RenderMessageImages | undefined;
}): JSX.Element {
  const compact = attachments.length > 1;
  return (
    <div className="dci-umsg-attrow" data-message-attachments="true">
      {attachments.map((att, index) =>
        att.type === 'image' ? (
          <Fragment key={`image:${index}`}>
            {renderMessageImages
              ? renderMessageImages({ images: [att.image], align: 'end', compact })
              : <MessageImageFallback image={att.image} />}
          </Fragment>
        ) : (
          <MessageFileCard key={`file:${index}`} file={att.file} />
        ),
      )}
    </div>
  );
}

function safeJsonBlock(block: unknown): string {
  try {
    return JSON.stringify(block, null, 2);
  } catch {
    return String(block);
  }
}

function UserMessageMarkdownView(props: UserMessageMarkdownProps): JSX.Element | null {
  const { node, renderMessageImages, renderFactorySlot, loadImage, openFile, openSkill } = props;
  // 订阅宿主 locale 快照：语言切换时复制钮/引用摘要等文案即时刷新（其它组件同款）。
  useT();
  const data = (node?.data ?? {}) as UserMessageData;
  const content = data.content;
  const referenceLabels = useMemo(() => stringArray(data.referenceLabels), [data.referenceLabels]);
  const skillNames = useMemo(() => stringArray(data.skillNames), [data.skillNames]);
  const { text, attachments, rest } = useMemo(() => contentParts(content), [content]);
  const showBubble = text !== '' || rest.length > 0;
  // 官方 UserStyleBubble 的 facts 形状（0.2.2）：引用标签/技能名随 content 传给
  // 官方 content Factory；text 为空时它不渲染文本，facts 只为同构保留。
  const factoryFacts = useMemo(
    () => ({
      ...(referenceLabels.length > 0 ? { sessionLabels: referenceLabels } : {}),
      ...(skillNames.length > 0 ? { skillNames } : {}),
    }),
    [referenceLabels, skillNames],
  );
  const sourceKind = (data.source as { kind?: unknown } | null | undefined)?.kind;

  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);
  // 卸载时清掉「已复制」回退定时器，避免卸载后的 setState。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);
  const onCopy = useCallback(() => {
    if (copied || text === '') return;
    void copyTextToClipboard(text).then((ok) => {
      if (!ok || !mountedRef.current) return;
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        copyTimer.current = null;
        if (mountedRef.current) setCopied(false);
      }, 1000);
    });
  }, [copied, text]);

  // 附件行：0.2.2 起整体委托官方 content Factory（text 置空 → 官方只出附件行；
  // extraBlocks 空、referenceLabels 空数组避免与下方自有引用摘要重复）。图片经
  // conversation.chat.user.images → MessageImages 走官方缩略图 + 点击大图灯箱。
  // 旧宿主没有 conversation.chat.user.content Factory 时，FactoryOutlet 渲染
  // options.fallback：0.2.0 的 renderMessageImages 座位 → 文件卡降级。
  const attachmentRow =
    attachments.length === 0 ? null : typeof renderFactorySlot === 'function' ? (
      renderFactorySlot(
        'conversation.chat.user.content',
        {
          content: { text: '', attachments, extraBlocks: [], referenceLabels: [] },
          loadImage,
          facts: factoryFacts,
          interactive: true,
        },
        {
          fallback: <AttachmentRowFallback attachments={attachments} renderMessageImages={renderMessageImages} />,
        },
      )
    ) : (
      <AttachmentRowFallback attachments={attachments} renderMessageImages={renderMessageImages} />
    );

  // 问题 B：问答回复（source.kind === 'user-question-reply'）在官方 0.2.2 由
  // question-reply 键控卡片（[data-question-reply]，官方 UserMessageBubble）呈现。
  // 该消息源若再以 user/steering 节点落到本座（历史投影/旧宿主兜底形态），本组件
  // 再渲染一份就会让同一条问答在消息流里出现两次——这里直接让位官方卡片。
  if (sourceKind === 'user-question-reply') return null;

  if (!showBubble && attachments.length === 0 && referenceLabels.length === 0 && data.time === undefined) {
    // 空消息：不渲染任何东西（避免空操作行突兀）。
    return null;
  }

  const clockText = data.time !== undefined ? messageClock(data.time) : '';

  return (
    <div className="dci-umsg-row" data-dci-node={node?.kind} data-dci-src={typeof sourceKind === 'string' ? sourceKind : undefined}>
      <div className="dci-umsg-stack">
        {attachmentRow}
        {showBubble && (
          <div className="dci-umsg-bubble">
            {text !== '' && (
              <UserMessageMarkdownBody
                text={text}
                referenceLabels={referenceLabels}
                skillNames={skillNames}
                openFile={openFile}
                openSkill={openSkill}
              />
            )}
            {rest.map((block, index) => (
              <pre key={index} className="dci-umsg-extra">
                {officialText('message.extraBlock', 'umsg.extraBlock')}
                {'\n'}
                {safeJsonBlock(block)}
              </pre>
            ))}
          </div>
        )}
        {referenceLabels.length > 0 && (
          <div className="dci-umsg-refsum">
            {officialText('message.referenceSummary', 'umsg.referenceSummary', {
              labels: referenceLabels.join(referenceSeparator()),
            })}
          </div>
        )}
        <div className="dci-umsg-actions" data-clock="start">
          {clockText !== '' && <span className="dci-umsg-time">{clockText}</span>}
          <Tooltip label={copied ? t('umsg.copied') : t('umsg.copy')} side="top" delayMs={500} portal>
            <button
              type="button"
              className="dci-umsg-action"
              aria-label={copied ? t('umsg.copied') : t('umsg.copy')}
              onClick={onCopy}
            >
              {copied ? <CheckGlyph /> : <CopyGlyph />}
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

/** 与官方 UserMessageNodeView 一致用 memo 包裹：历史节点快照重建时不连坐重渲染。 */
export const UserMessageMarkdown = memo(UserMessageMarkdownView);
