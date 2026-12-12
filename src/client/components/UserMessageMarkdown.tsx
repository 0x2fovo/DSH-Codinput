/**
 * 用户消息 Markdown 渲染（0.2.2+ `uiConversation.userText` 主路径）：
 *
 * 通过 `userTextMarkdownRule` 整段接管用户消息文本，把完整消息交给
 * `conversation.user.text.node` 的 `dsh-codinput-markdown` 渲染，完全让出
 * `conversation.chat.node`（使 dsh-rewind 等包装插件与官方气泡操作行保持完整）。
 * 旧 0.2.0 宿主的整泡回退渲染已拆至 `UserMessageLegacyBubble.tsx`。
 */

import { memo, useCallback, useEffect, useMemo, useRef, type JSX, type MouseEvent } from 'react';
import type {
  SlotEntryLike,
  SlotRegisterOptions,
  UserTextRuleFace,
  UserTextTransformContextFace,
} from '../host-types';
import { useT } from '../i18n';
import { renderMarkdown } from '../markdown';
import { decorateUserMarkdownRoot, handleUserChipClick, type ChipActions } from '../markdown/user-chips';
import { MarkdownView } from './MarkdownView';
import { entryInjectProps, useSlotEntries } from './slotEntry';

export {
  UserMessageMarkdown,
  userMarkdownRegistrations,
  type UserMessageMarkdownProps,
} from './UserMessageLegacyBubble';

/** 0.2.2+ `conversation.user.text.node` 键控槽与 `uiConversation.userText` 规则共用 ID。 */
export const USER_TEXT_MARKDOWN_ID = 'dsh-codinput-markdown';

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item !== '') out.push(item);
  }
  return out;
}

/**
 * 0.2.2+ 用户文本整段接管规则：挂在 `uiConversation.userText` 上，把完整用户消息
 * 交给 `conversation.user.text.node` 的 `dsh-codinput-markdown` 渲染，完全让出
 * `conversation.chat.node`（使 dsh-rewind 等包装插件与官方气泡操作行保持完整）。
 */
export function userTextMarkdownRule(): UserTextRuleFace {
  return {
    id: USER_TEXT_MARKDOWN_ID,
    // 早于内置 quote(-10) / session(10) / command(20) / file / folder / skill / secret。
    order: -1000,
    match(text: string, from: number, context: UserTextTransformContextFace) {
      if (from > 0 || text.length === 0) return undefined;
      // 排队单行摘要（QueueDock）与 /goal 命令输入卡不渲染 Markdown。
      if (Boolean(context.read('collapseWhitespace')) || Boolean(context.read('trimWhitespace'))) return undefined;
      if (context.read('commands') !== undefined) return undefined;
      // 通过 context.read 登记 facts 依赖，确保引用/技能投影刷新时重新求值。
      const sessionLabels = stringArray(context.read('sessionLabels'));
      const skillNames = stringArray(context.read('skillNames'));
      return {
        id: USER_TEXT_MARKDOWN_ID,
        start: 0,
        end: text.length,
        data: {
          ...(sessionLabels.length > 0 ? { sessionLabels } : {}),
          ...(skillNames.length > 0 ? { skillNames } : {}),
        },
      };
    },
  };
}

export function userTextMarkdownRegistration(): { options: SlotRegisterOptions; component: unknown } {
  return {
    options: {
      name: 'conversation.user.text.node',
      key: USER_TEXT_MARKDOWN_ID,
      priority: -1,
      registrant: 'dsh-codinput',
    },
    component: UserMessageMarkdownNode,
  };
}

export interface UserMessageMarkdownBodyProps {
  text: string;
  referenceLabels: readonly string[];
  skillNames: readonly string[];
  openFile?: ((path: string) => void) | undefined;
  openSkill?: ((name: string) => void) | undefined;
}

export function UserMessageMarkdownBody({
  text,
  referenceLabels,
  skillNames,
  openFile,
  openSkill,
}: UserMessageMarkdownBodyProps): JSX.Element {
  const html = useMemo(() => renderMarkdown(text, { surface: 'user-message' }), [text]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<ChipActions>({ openFile, openSkill, skillNames, referenceLabels });
  actionsRef.current = { openFile, openSkill, skillNames, referenceLabels };

  const onClickUnhandled = useCallback((event: MouseEvent<HTMLDivElement>): void => {
    handleUserChipClick(event, actionsRef.current);
  }, []);

  // 引用标签 / 技能名单后到（投影刷新）时重跑装饰，补齐 @引用与 /技能 chip。
  useEffect(() => {
    decorateUserMarkdownRoot(bodyRef.current, actionsRef);
  }, [html, referenceLabels, skillNames]);

  return (
    <MarkdownView
      html={html}
      surface="user-message"
      className="dci-umsg-md"
      bodyRef={bodyRef}
      onClickUnhandled={onClickUnhandled}
    />
  );
}

export interface UserMessageTextNodeProps {
  node?: { data?: { sessionLabels?: unknown; skillNames?: unknown } } | undefined;
  raw?: string | undefined;
  interactive?: boolean | undefined;
  sessionId?: string | undefined;
}

function resolveUserTextAction(
  entries: readonly unknown[],
  key: 'file' | 'skill',
  propName: 'openFile' | 'openSkill',
  sessionId: string,
): ((arg: string) => void) | undefined {
  for (const candidate of entries) {
    const entry = candidate as SlotEntryLike | null | undefined;
    if (!entry || entry.options?.key !== key) continue;
    const injected = entryInjectProps(entry, sessionId);
    const fn = injected?.[propName];
    if (typeof fn === 'function') return fn as (arg: string) => void;
  }
  return undefined;
}

function UserMessageMarkdownNodeView(props: UserMessageTextNodeProps): JSX.Element | null {
  const { node, raw, interactive, sessionId } = props;
  // 订阅宿主 locale 快照：语言切换时灯箱 aria 文案即时刷新。
  useT();
  const text = typeof raw === 'string' ? raw : '';
  const referenceLabels = useMemo(() => stringArray(node?.data?.sessionLabels), [node?.data?.sessionLabels]);
  const skillNames = useMemo(() => stringArray(node?.data?.skillNames), [node?.data?.skillNames]);
  const textNodeEntries = useSlotEntries('conversation.user.text.node');
  const activeSessionId = interactive !== false && typeof sessionId === 'string' && sessionId !== '' ? sessionId : '';
  const openFile = useMemo(
    () => (activeSessionId === '' ? undefined : resolveUserTextAction(textNodeEntries, 'file', 'openFile', activeSessionId)),
    [activeSessionId, textNodeEntries],
  );
  const openSkill = useMemo(
    () => (activeSessionId === '' ? undefined : resolveUserTextAction(textNodeEntries, 'skill', 'openSkill', activeSessionId)),
    [activeSessionId, textNodeEntries],
  );
  if (text === '') return null;
  return (
    <UserMessageMarkdownBody
      text={text}
      referenceLabels={referenceLabels}
      skillNames={skillNames}
      openFile={openFile}
      openSkill={openSkill}
    />
  );
}

export const UserMessageMarkdownNode = memo(UserMessageMarkdownNodeView);
