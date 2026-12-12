/**
 * 分屏编辑/预览双向比例同步滚动：带回声屏蔽标记（syncingTargetRef）防止双向乒乓，并夹取不可滚侧。
 */

import type * as React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { EditorView } from '@codemirror/view';

export function useSplitScrollSync(options: {
  editOn: boolean;
  previewOn: boolean;
  previewOnRef: { current: boolean };
  viewRef: { current: EditorView | null };
  previewRef: { current: HTMLDivElement | null };
  html: string;
  sessionId: string | undefined;
}): {
  onEditorScroll: () => void;
  syncSplitScroll: (event: React.SyntheticEvent<HTMLDivElement>) => void;
} {
  const { editOn, previewOn, previewOnRef, viewRef, previewRef, html, sessionId } = options;
  const splitSyncTimerRef = useRef(0);
  const syncingTargetRef = useRef<HTMLElement | null>(null);
  const syncEchoRafRef = useRef(0);

  const markSyncTarget = useCallback((dst: HTMLElement): void => {
    syncingTargetRef.current = dst;
    if (syncEchoRafRef.current !== 0) window.cancelAnimationFrame(syncEchoRafRef.current);
    syncEchoRafRef.current = window.requestAnimationFrame(() => {
      syncEchoRafRef.current = 0;
      if (syncingTargetRef.current === dst) syncingTargetRef.current = null;
    });
  }, []);

  const syncPair = useCallback(
    (src: HTMLElement, dst: HTMLElement): void => {
      const srcMax = src.scrollHeight - src.clientHeight;
      const dstMax = dst.scrollHeight - dst.clientHeight;
      if (srcMax <= 0 || dstMax <= 0) return;
      const top = (src.scrollTop / srcMax) * dstMax;
      if (Math.abs(dst.scrollTop - top) > 1) {
        markSyncTarget(dst);
        dst.scrollTop = top;
      }
    },
    [markSyncTarget],
  );

  useEffect(
    () => () => {
      if (splitSyncTimerRef.current !== 0) {
        window.clearTimeout(splitSyncTimerRef.current);
        splitSyncTimerRef.current = 0;
      }
      if (syncEchoRafRef.current !== 0) {
        window.cancelAnimationFrame(syncEchoRafRef.current);
        syncEchoRafRef.current = 0;
      }
    },
    [],
  );

  const onEditorScroll = useCallback((): void => {
    const editorScroll = viewRef.current?.scrollDOM;
    if (!previewOnRef.current || !editorScroll) return;
    if (syncingTargetRef.current === editorScroll) {
      syncingTargetRef.current = null;
      return;
    }
    if (splitSyncTimerRef.current !== 0) window.clearTimeout(splitSyncTimerRef.current);
    splitSyncTimerRef.current = window.setTimeout(() => {
      splitSyncTimerRef.current = 0;
      const a = viewRef.current?.scrollDOM;
      const b = previewRef.current;
      if (a && b) syncPair(a, b);
    }, 140);
  }, [previewOnRef, previewRef, syncPair, viewRef]);

  const syncSplitScroll = (event: React.SyntheticEvent<HTMLDivElement>): void => {
    if (!editOn || !previewOn) return;
    const src = event.target instanceof HTMLElement ? event.target : null;
    const editorScroll = viewRef.current?.scrollDOM;
    const previewScroll = previewRef.current;
    if (!src || !editorScroll || !previewScroll) return;
    if (src === previewScroll) {
      if (syncingTargetRef.current === previewScroll) {
        syncingTargetRef.current = null;
        return;
      }
      syncPair(previewScroll, editorScroll);
    }
  };

  useEffect(() => {
    if (!editOn || !previewOn) return;
    const editorScroll = viewRef.current?.scrollDOM;
    const previewScroll = previewRef.current;
    if (!editorScroll || !previewScroll) return;
    syncPair(editorScroll, previewScroll);
  }, [editOn, previewOn, html, sessionId, previewRef, syncPair, viewRef]);

  return { onEditorScroll, syncSplitScroll };
}
