/**
 * 本地草稿镜像 hook：以编辑器为事实源，用零序列化元状态驱动按钮分类（draftKind）与去抖预览。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DraftMeta } from './EditorPane';

export type DraftKind = 'empty' | 'plain' | 'command';

export function classifyDraftKind(text: string): DraftKind {
  const trimmed = text.trimStart();
  if (trimmed.length === 0) return 'empty';
  return trimmed.startsWith('/') ? 'command' : 'plain';
}

export function useDraftMirror(options: {
  initialDraft: string;
  hostDraft: string;
  editOn: boolean;
  previewOn: boolean;
  sessionId: string | undefined;
  readEditorDraft: () => string | undefined;
}): {
  draftKind: DraftKind;
  previewDraft: string;
  onDraftMeta: (meta: DraftMeta) => void;
  onDraftText: (text: string) => void;
  getLiveDraft: () => string;
} {
  const { initialDraft, hostDraft, editOn, previewOn, sessionId, readEditorDraft } = options;
  const initialKind = classifyDraftKind(initialDraft);
  const [draftKind, setDraftKind] = useState<DraftKind>(initialKind);
  const draftKindRef = useRef<DraftKind>(initialKind);
  const draftRef = useRef<string>(initialDraft);
  const [previewDraft, setPreviewDraft] = useState<string>(initialDraft);
  const previewOnRef = useRef<boolean>(previewOn);
  previewOnRef.current = previewOn;
  const readEditorDraftRef = useRef(readEditorDraft);
  readEditorDraftRef.current = readEditorDraft;

  /** 预览内容更新去抖：连按期间不跟帧、不序列化（停手 140ms 才读一次最新全文）。 */
  const previewTimerRef = useRef(0);
  const schedulePreview = useCallback((): void => {
    if (!previewOnRef.current) return;
    if (previewTimerRef.current !== 0) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = 0;
      if (!previewOnRef.current) return;
      const latest = readEditorDraftRef.current() ?? draftRef.current;
      draftRef.current = latest;
      setPreviewDraft(latest);
    }, 140);
  }, []);

  useEffect(
    () => () => {
      if (previewTimerRef.current !== 0) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = 0;
      }
    },
    [],
  );

  const onDraftMeta = useCallback(
    (meta: DraftMeta): void => {
      const nextKind: DraftKind = meta.empty ? 'empty' : meta.plain ? 'plain' : 'command';
      if (nextKind !== draftKindRef.current) {
        draftKindRef.current = nextKind;
        setDraftKind(nextKind);
      }
      // 预览开启且文档变化时按「停手 140ms」刷新内容：连按期间零整篇序列化与重渲染。
      if (meta.dirty && previewOnRef.current) schedulePreview();
    },
    [schedulePreview],
  );

  const onDraftText = useCallback(
    (text: string): void => {
      draftRef.current = text;
      const nextKind = classifyDraftKind(text);
      if (nextKind !== draftKindRef.current) {
        draftKindRef.current = nextKind;
        setDraftKind(nextKind);
      }
      if (previewOnRef.current) schedulePreview();
    },
    [schedulePreview],
  );

  // 仅预览形态（editOn === false）下 EditorPane 未挂载，切会话或外部草稿变化
  // 需直接从宿主 state.draft 同步本地镜像与预览内容，否则预览会停在上一会话的草稿。
  useEffect(() => {
    if (editOn) return;
    draftRef.current = hostDraft;
    const nextKind = classifyDraftKind(hostDraft);
    draftKindRef.current = nextKind;
    setDraftKind(nextKind);
    setPreviewDraft(hostDraft);
  }, [editOn, hostDraft, sessionId]);

  useEffect(() => {
    if (previewTimerRef.current !== 0) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = 0;
    }
    if (!previewOn) return;
    const latest = readEditorDraftRef.current() ?? draftRef.current;
    draftRef.current = latest;
    setPreviewDraft(latest);
  }, [previewOn, sessionId]);

  const getLiveDraft = useCallback((): string => readEditorDraftRef.current() ?? draftRef.current, []);

  return { draftKind, previewDraft, onDraftMeta, onDraftText, getLiveDraft };
}
