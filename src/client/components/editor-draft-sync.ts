/**
 * 编辑器草稿单写镜像与外部回写对账：
 * - 按需同步 `setDraft`（空闲去抖 / 语义动作前 flush / 触发词首拍）；
 * - `pendingPublished` 队列抑制已知滞后回声，不吞真实外部变化，也不因先敲后撤误丢外部草稿；
 * - 外部变化按公共前缀/后缀只派发最小变更片段。
 */

import { Transaction, type Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { InputActions } from '../host-types';
import { externalAnnotation, rememberEditorDoc } from '../cm';
import { diagDebug } from '../diag';
import { classifyDoc, type TrackMeta } from './editor-track';

export interface DraftSyncState {
  latestDoc: Text | null;
  cachedTextDoc: Text | null;
  latestText: string;
  localDirty: boolean;
  lastPublished: string;
  pendingPublished: string[];
  supersededHostDraft: string | null;
  idleTimer: number;
}

export function createDraftSyncState(): DraftSyncState {
  return {
    latestDoc: null,
    cachedTextDoc: null,
    latestText: '',
    localDirty: false,
    lastPublished: '',
    pendingPublished: [],
    supersededHostDraft: null,
    idleTimer: 0,
  };
}

/** 惰性序列化当前文档（同一不可变 Text 引用命中 O(1) 缓存）。 */
export function readLatestDraftText(state: DraftSyncState): string {
  const doc = state.latestDoc;
  if (doc !== null && state.cachedTextDoc !== doc) {
    state.latestText = doc.toString();
    state.cachedTextDoc = doc;
  }
  return state.latestText;
}

export function clearDraftIdleTimer(state: DraftSyncState): void {
  if (state.idleTimer !== 0) {
    window.clearTimeout(state.idleTimer);
    state.idleTimer = 0;
  }
}

export function publishDraftToHost(
  state: DraftSyncState,
  text: string,
  target: InputActions | undefined,
): void {
  if (!target) return;
  if (text === state.lastPublished) {
    state.localDirty = false;
    return;
  }
  try {
    target.setDraft(text); // 单写入口：持久化与跨形态同步全部由官方承担
  } catch (error) {
    diagDebug('setDraft failed', error);
    return;
  }
  state.lastPublished = text;
  state.pendingPublished.push(text);
  if (state.pendingPublished.length > 64) state.pendingPublished.shift();
  if (state.cachedTextDoc === state.latestDoc && text === state.latestText) {
    state.localDirty = false;
  }
}

export function flushDraftToHost(
  state: DraftSyncState,
  getActions: () => InputActions | undefined,
): void {
  clearDraftIdleTimer(state);
  if (!state.localDirty && state.latestText === state.lastPublished) return;
  const text = readLatestDraftText(state);
  if (text !== state.lastPublished) publishDraftToHost(state, text, getActions());
  else state.localDirty = false;
}

export function scheduleIdleDraftPublish(
  state: DraftSyncState,
  idleMs: number,
  getActions: () => InputActions | undefined,
): void {
  clearDraftIdleTimer(state);
  state.idleTimer = window.setTimeout(() => {
    state.idleTimer = 0;
    publishDraftToHost(state, readLatestDraftText(state), getActions());
  }, idleMs);
}

/** 外部草稿变化 → 编辑器最小差异回写（pick / claim / 提交清空 / 外部改写）。 */
export function reconcileExternalHostDraft(options: {
  view: EditorView;
  key: string;
  hostDraft: string;
  state: DraftSyncState;
  flush: () => void;
  markTrackActive: () => void;
  onDraftText?: (text: string) => void;
  onDraftMeta?: (meta: TrackMeta) => void;
}): void {
  const { view, key, hostDraft, state, flush, markTrackActive, onDraftText, onDraftMeta } = options;
  const currentLocal = readLatestDraftText(state);
  const hasUnsyncedLocal = currentLocal !== state.lastPublished;
  if (!hasUnsyncedLocal) state.localDirty = false;

  const pendingIdx = state.pendingPublished.indexOf(hostDraft);
  if (pendingIdx !== -1) {
    state.pendingPublished.splice(0, pendingIdx + 1);
    state.supersededHostDraft = null;
    return;
  }
  if (hostDraft === state.lastPublished) {
    state.supersededHostDraft = null;
    return;
  }
  if (hostDraft === state.supersededHostDraft) {
    state.supersededHostDraft = null;
    if (hasUnsyncedLocal) flush();
    return;
  }
  state.supersededHostDraft = null;
  if (hasUnsyncedLocal) {
    flush();
    return;
  }
  const current = view.state.doc.toString();
  if (hostDraft === current) {
    state.lastPublished = hostDraft;
    state.pendingPublished = [];
    state.localDirty = false;
    return;
  }
  state.lastPublished = hostDraft;
  state.pendingPublished = [];
  state.latestText = hostDraft;
  state.localDirty = false;
  markTrackActive();

  // 用公共前缀/后缀求插入段末尾，确保光标落在被改写片段之后（避免 pick 后候选菜单复现）。
  let prefix = 0;
  const maxPrefix = Math.min(current.length, hostDraft.length);
  while (prefix < maxPrefix && current.charCodeAt(prefix) === hostDraft.charCodeAt(prefix)) prefix += 1;
  let suffix = 0;
  const maxSuffix = Math.min(current.length - prefix, hostDraft.length - prefix);
  while (
    suffix < maxSuffix &&
    current.charCodeAt(current.length - 1 - suffix) === hostDraft.charCodeAt(hostDraft.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const caretAt = Math.max(0, Math.min(hostDraft.length, hostDraft.length - suffix));
  view.dispatch({
    annotations: [externalAnnotation.of(true), Transaction.addToHistory.of(false)],
    changes: {
      from: prefix,
      to: current.length - suffix,
      insert: hostDraft.slice(prefix, hostDraft.length - suffix),
    },
    selection: { anchor: caretAt },
    scrollIntoView: true,
  });
  state.latestDoc = view.state.doc;
  state.cachedTextDoc = view.state.doc;
  rememberEditorDoc(key, view.state.doc);
  onDraftText?.(hostDraft);
  const { empty, plain } = classifyDoc(view.state.doc);
  onDraftMeta?.({ empty, plain, dirty: true });
}
