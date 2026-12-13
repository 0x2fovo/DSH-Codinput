/** 用户消息 Markdown 渲染：0.2.2+ `uiConversation.userText` 主路径 + 旧 0.2.0 `conversation.chat.node` 回退气泡。 */
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type JSX, type MouseEvent, type ReactNode } from 'react';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { fileExtension, fileSizeText } from '../attachments';
import type { SlotEntryLike, SlotRegisterOptions, UserTextRuleFace, UserTextTransformContextFace } from '../host-types';
import { bindForeign, t, useT, type I18nKey, type TranslateParams } from '../i18n';
import { FileGlyph } from '../icons';
import { copyTextToClipboard, renderMarkdown } from '../markdown';
import { decorateUserMarkdownRoot, handleUserChipClick, type ChipActions } from '../markdown/user-chips';
import { MarkdownView } from './MarkdownView';
import { entryInjectProps, useSlotEntries } from './slotEntry';

export const USER_TEXT_MARKDOWN_ID = 'dsh-codinput-markdown';
export const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [];

const factsObj = (sessionLabels: readonly string[], skillNames: readonly string[]): Record<string, readonly string[]> => ({
  ...(sessionLabels.length ? { sessionLabels } : {}),
  ...(skillNames.length ? { skillNames } : {}),
});

export const userTextMarkdownRule = (): UserTextRuleFace => ({
  id: USER_TEXT_MARKDOWN_ID,
  order: -1000,
  match(text: string, from: number, context: UserTextTransformContextFace) {
    if (from > 0 || !text.length) return undefined;
    if (context.read('collapseWhitespace') || context.read('trimWhitespace') || context.read('commands') !== undefined) return undefined;
    return {
      id: USER_TEXT_MARKDOWN_ID, start: 0, end: text.length,
      data: factsObj(stringArray(context.read('sessionLabels')), stringArray(context.read('skillNames'))),
    };
  },
});

export const userTextMarkdownRegistration = (): { options: SlotRegisterOptions; component: unknown } => ({
  options: { name: 'conversation.user.text.node', key: USER_TEXT_MARKDOWN_ID, priority: -1, registrant: 'dsh-codinput' },
  component: UserMessageMarkdownNode,
});
export const userMarkdownRegistrations = (): { options: SlotRegisterOptions; component: unknown }[] =>
  (['user', 'steering'] as const).map((key) => ({
    options: { name: 'conversation.chat.node', key, priority: -1, registrant: 'dsh-codinput' },
    component: UserMessageMarkdown,
  }));
export interface UserMessageMarkdownBodyProps {
  text: string; referenceLabels: readonly string[]; skillNames: readonly string[];
  openFile?: ((path: string) => void) | undefined; openSkill?: ((name: string) => void) | undefined;
}
export function UserMessageMarkdownBody({ text, referenceLabels, skillNames, openFile, openSkill }: UserMessageMarkdownBodyProps): JSX.Element {
  const html = useMemo(() => renderMarkdown(text, { surface: 'user-message' }), [text]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<ChipActions>({ openFile, openSkill, skillNames, referenceLabels });
  actionsRef.current = { openFile, openSkill, skillNames, referenceLabels };
  const onClickUnhandled = useCallback((event: MouseEvent<HTMLDivElement>): void => { handleUserChipClick(event, actionsRef.current); }, []);
  useEffect(() => decorateUserMarkdownRoot(bodyRef.current, actionsRef), [html, referenceLabels, skillNames]);
  return <MarkdownView html={html} surface="user-message" className="dci-umsg-md" bodyRef={bodyRef} onClickUnhandled={onClickUnhandled} />;
}
export interface UserMessageTextNodeProps {
  node?: { data?: { sessionLabels?: unknown; skillNames?: unknown } } | undefined;
  raw?: string | undefined; interactive?: boolean | undefined; sessionId?: string | undefined;
}
function resolveUserTextAction(
  entries: readonly unknown[], key: 'file' | 'skill', propName: 'openFile' | 'openSkill', sessionId: string,
): ((arg: string) => void) | undefined {
  for (const candidate of entries) {
    const entry = candidate as SlotEntryLike | null | undefined;
    const fn = entry?.options?.key === key ? entryInjectProps(entry, sessionId)?.[propName] : undefined;
    if (typeof fn === 'function') return fn as (arg: string) => void;
  }
  return undefined;
}
function UserMessageMarkdownNodeView({ node, raw, interactive, sessionId }: UserMessageTextNodeProps): JSX.Element | null {
  useT();
  const text = typeof raw === 'string' ? raw : '';
  const referenceLabels = useMemo(() => stringArray(node?.data?.sessionLabels), [node?.data?.sessionLabels]);
  const skillNames = useMemo(() => stringArray(node?.data?.skillNames), [node?.data?.skillNames]);
  const entries = useSlotEntries('conversation.user.text.node');
  const activeSid = interactive !== false && typeof sessionId === 'string' && sessionId ? sessionId : '';
  const actions = useMemo(() => ({
    openFile: activeSid ? resolveUserTextAction(entries, 'file', 'openFile', activeSid) : undefined,
    openSkill: activeSid ? resolveUserTextAction(entries, 'skill', 'openSkill', activeSid) : undefined,
  }), [activeSid, entries]);
  return text ? <UserMessageMarkdownBody text={text} referenceLabels={referenceLabels} skillNames={skillNames} {...actions} /> : null;
}
export const UserMessageMarkdownNode = memo(UserMessageMarkdownNodeView);

interface UserMessageData {
  content?: readonly unknown[]; referenceLabels?: readonly string[]; skillNames?: readonly string[]; time?: unknown; source?: unknown;
}
type RenderMessageImages = (args: { images: readonly unknown[]; align: string; compact?: boolean }) => ReactNode;
type RenderFactorySlot = (name: string, props: Record<string, unknown>, options?: { fallback?: ReactNode }) => ReactNode;
type LegacyAttachment = { type: 'image'; image: { attachment: unknown } } | { type: 'file'; file: { name?: string; bytes?: number } };
export interface UserMessageMarkdownProps {
  node?: { kind?: string; data?: UserMessageData } | undefined;
  renderMessageImages?: RenderMessageImages | undefined; renderFactorySlot?: RenderFactorySlot | undefined;
  loadImage?: unknown; openFile?: ((path: string) => void) | undefined; openSkill?: ((name: string) => void) | undefined;
}
function contentParts(content: readonly unknown[] | undefined): { text: string; attachments: LegacyAttachment[]; rest: unknown[] } {
  const texts: string[] = [];
  const attachments: LegacyAttachment[] = [];
  const rest: unknown[] = [];
  for (const block of Array.isArray(content) ? content : []) {
    const b = block as { type?: unknown; text?: unknown; attachment?: unknown } | null;
    if (b?.type === 'text' && typeof b.text === 'string') texts.push(b.text);
    else if (b?.type === 'image' && b.attachment !== undefined) attachments.push({ type: 'image', image: { attachment: b.attachment } });
    else if (b?.type === 'file' && b.attachment !== undefined) attachments.push({ type: 'file', file: (b.attachment ?? {}) as { name?: string; bytes?: number } });
    else rest.push(block);
  }
  return { text: texts.join(''), attachments, rest };
}
function officialText(key: string, fallbackKey: I18nKey, params?: TranslateParams): string {
  const chatT = bindForeign('chat');
  if (chatT) {
    try {
      const value = chatT(key, params);
      if (value && value !== key) return value;
    } catch { /* fallback */ }
  }
  return t(fallbackKey, params);
}
function messageClock(time: unknown, now = Date.now()): string {
  const ms = typeof time === 'number' ? time : typeof time === 'string' ? Date.parse(time) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const n = new Date(now);
  const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return clock;
  const sameYear = d.getFullYear() === n.getFullYear();
  const params = { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  return `${officialText(sameYear ? 'clock.md' : 'clock.ymd', sameYear ? 'umsg.clock.md' : 'umsg.clock.ymd', params)} ${clock}`;
}
function AttachmentRowFallback({ attachments, renderMessageImages }: { attachments: LegacyAttachment[]; renderMessageImages?: RenderMessageImages | undefined }): JSX.Element {
  const compact = attachments.length > 1;
  const card = (name: string, meta: string, img?: boolean): JSX.Element => (
    <span className="dci-umsg-file" data-image-fallback={img ? 'true' : undefined} title={name}>
      <span className="dci-umsg-fileglyph"><FileGlyph /></span>
      <span className="dci-umsg-filecontent"><span className="dci-umsg-filename">{name}</span><span className="dci-umsg-filemeta">{meta}</span></span>
    </span>
  );
  return (
    <div className="dci-umsg-attrow" data-message-attachments="true">
      {attachments.map((att, index) => {
        if (att.type === 'image') {
          const raw = (att.image.attachment ?? {}) as { name?: unknown; mediaType?: unknown; bytes?: unknown };
          const name = typeof raw.name === 'string' && raw.name ? raw.name : t('umsg.image');
          const media = typeof raw.mediaType === 'string' ? raw.mediaType.replace(/^image\//i, '').toUpperCase() : '';
          const meta = [media, typeof raw.bytes === 'number' ? fileSizeText(raw.bytes) : ''].filter(Boolean).join(' ');
          return <Fragment key={`image:${index}`}>{renderMessageImages ? renderMessageImages({ images: [att.image], align: 'end', compact }) : card(name, meta, true)}</Fragment>;
        }
        const name = typeof att.file.name === 'string' ? att.file.name : '';
        const meta = [fileExtension(name).toUpperCase().slice(0, 8), fileSizeText(typeof att.file.bytes === 'number' ? att.file.bytes : 0)].filter(Boolean).join(' ');
        return <Fragment key={`file:${index}`}>{card(name, meta)}</Fragment>;
      })}
    </div>
  );
}
const safeJsonBlock = (block: unknown): string => { try { return JSON.stringify(block, null, 2); } catch { return String(block); } };

function UserMessageMarkdownView({ node, renderMessageImages, renderFactorySlot, loadImage, openFile, openSkill }: UserMessageMarkdownProps): JSX.Element | null {
  useT();
  const data = (node?.data ?? {}) as UserMessageData;
  const referenceLabels = useMemo(() => stringArray(data.referenceLabels), [data.referenceLabels]);
  const skillNames = useMemo(() => stringArray(data.skillNames), [data.skillNames]);
  const { text, attachments, rest } = useMemo(() => contentParts(data.content), [data.content]);
  const showBubble = text !== '' || rest.length > 0;
  const factoryFacts = useMemo(() => factsObj(referenceLabels, skillNames), [referenceLabels, skillNames]);
  const sourceKind = (data.source as { kind?: unknown } | null | undefined)?.kind;
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const onCopy = useCallback(() => {
    if (copied || !text) return;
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

  if (sourceKind === 'user-question-reply') return null;
  if (!showBubble && !attachments.length && !referenceLabels.length && data.time === undefined) return null;

  const fallbackRow = <AttachmentRowFallback attachments={attachments} renderMessageImages={renderMessageImages} />;
  const attachmentRow = !attachments.length ? null : typeof renderFactorySlot === 'function'
    ? renderFactorySlot('conversation.chat.user.content', { content: { text: '', attachments, extraBlocks: [], referenceLabels: [] }, loadImage, facts: factoryFacts, interactive: true }, { fallback: fallbackRow })
    : fallbackRow;
  const clockText = data.time !== undefined ? messageClock(data.time) : '';
  const copyLabel = copied ? t('umsg.copied') : t('umsg.copy');

  return (
    <div className="dci-umsg-row" data-dci-node={node?.kind} data-dci-src={typeof sourceKind === 'string' ? sourceKind : undefined}>
      <div className="dci-umsg-stack">
        {attachmentRow}
        {showBubble && (
          <div className="dci-umsg-bubble">
            {text && <UserMessageMarkdownBody text={text} referenceLabels={referenceLabels} skillNames={skillNames} openFile={openFile} openSkill={openSkill} />}
            {rest.map((block, index) => (
              <pre key={index} className="dci-umsg-extra">{officialText('message.extraBlock', 'umsg.extraBlock')}{'\n'}{safeJsonBlock(block)}</pre>
            ))}
          </div>
        )}
        {referenceLabels.length > 0 && (
          <div className="dci-umsg-refsum">
            {officialText('message.referenceSummary', 'umsg.referenceSummary', {
              labels: referenceLabels.join(officialText('message.referenceSeparator', 'umsg.referenceSeparator')),
            })}
          </div>
        )}
        <div className="dci-umsg-actions" data-clock="start">
          {clockText && <span className="dci-umsg-time">{clockText}</span>}
          <Tooltip label={copyLabel} side="top" delayMs={500} portal>
            <button type="button" className="dci-umsg-action" aria-label={copyLabel} onClick={onCopy}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                {copied
                  ? <path d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor" />
                  : (
                    <>
                      <rect x="1.52075" y="4.07373" width="10.3932" height="10.3932" rx="2" stroke="currentColor" />
                      <path
                        d="M11.9792 1.53296C13.36 1.53296 14.4792 2.65225 14.4792 4.03296V9.42847C14.4792 10.3756 13.9521 11.1987 13.1755 11.6228V10.3298C13.3652 10.0787 13.4792 9.7674 13.4792 9.42847V4.03296C13.4792 3.20453 12.8077 2.53296 11.9792 2.53296H6.58374C6.27966 2.53301 5.99684 2.6235 5.7605 2.77905H4.42358C4.85652 2.03463 5.66056 1.53304 6.58374 1.53296H11.9792Z"
                        fill="currentColor"
                      />
                    </>
                  )}
              </svg>
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

export const UserMessageMarkdown = memo(UserMessageMarkdownView);
