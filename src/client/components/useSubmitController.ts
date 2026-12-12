/**
 * 提交/停止/继续生成状态机控制 hook：计算惰性锁态、发送模式、停止/重试回调与稳定引用句柄。
 */

import { useCallback, useRef } from 'react';
import type { ComposerKeyboard, ContinueState, InputActions, InputState } from '../host-types';
import { stash } from '../services';
import { resolveSubmitMode, useBusyEnterBehavior } from '../submission';
import type { DraftKind } from './useDraftMirror';

export function useSubmitController(options: {
  sessionId: string | undefined;
  state: InputState | undefined;
  actions: InputActions | undefined;
  keyboard: ComposerKeyboard | undefined;
  disabled: boolean | undefined;
  blocked: boolean | undefined;
  running: boolean | undefined;
  steeringAvailable: boolean | undefined;
  continueState: ContinueState | undefined;
  draftKind: DraftKind;
  flushDraft: () => void;
  getLiveDraft: () => string;
}): {
  inert: boolean;
  sending: boolean;
  machineBusy: boolean;
  canSteer: boolean;
  primarySubmitMode: 'steer' | 'queue';
  primaryStops: boolean;
  primaryRetries: boolean;
  sendDisabled: boolean;
  onEnterSend: () => void;
  onClickSend: () => void;
  onStop: () => void;
  onRetry: () => void;
} {
  const {
    sessionId,
    state,
    actions,
    keyboard,
    disabled,
    blocked,
    running,
    steeringAvailable,
    continueState,
    draftKind,
    flushDraft,
    getLiveDraft,
  } = options;

  // 官方 stop 同链路：sessions.scope(sid).get('conversation').cancel()。
  const onStop = useCallback((): void => {
    if (!sessionId) return;
    try {
      const scope = stash.sessions?.scope(sessionId) as
        | { get?: (name: string) => { cancel?: () => Promise<unknown> } }
        | undefined;
      const conv = scope?.get?.('conversation');
      void conv?.cancel?.()?.catch?.(() => {});
    } catch {
      /* 会话作用域缺席：静默（下一拍 running 投影自会收敛） */
    }
  }, [sessionId]);

  const busyEnter = useBusyEnterBehavior();
  const canSteer = steeringAvailable !== false;
  const primarySubmitMode = resolveSubmitMode(busyEnter, running === true, canSteer);

  const inert = disabled === true || blocked === true;
  const phase = state?.phase;
  const sending = phase === 'sending';
  const machineBusy = phase === 'adjudicating' || phase === 'submitting' || sending;

  const sendGesture = (source: 'enter' | 'click' = 'enter'): void => {
    if (inert || machineBusy) return;
    if (!actions) return;
    // 发送读的是宿主输入机里的草稿：本地输入期间草稿还没上报，先同步最后一版。
    flushDraft();
    // 判空用编辑器同步读取（防止最后一笔输入与发送同帧时误走 Steer）。
    const liveDraft = getLiveDraft();
    const draftEmpty = liveDraft.trim() === '';
    const noAttachments = !state || state.attachmentIds.length === 0;
    if (draftEmpty && noAttachments) {
      keyboard?.steerQueue(); // 空草稿：发送手势转队列全量 Steer
      return;
    }
    if (typeof keyboard?.submit === 'function') {
      keyboard.submit(primarySubmitMode, source);
      return;
    }
    actions.submit();
  };
  const sendGestureRef = useRef<(source?: 'enter' | 'click') => void>(() => {});
  sendGestureRef.current = sendGesture;
  const onEnterSend = useCallback((): void => {
    sendGestureRef.current('enter');
  }, []);
  const onClickSend = useCallback((): void => {
    sendGestureRef.current('click');
  }, []);

  const draftEmpty = draftKind === 'empty';
  const noAttachments = (state?.attachmentIds.length ?? 0) === 0;
  const empty = draftEmpty && noAttachments;
  const primaryStops = running === true && !sending && (empty || blocked === true);
  const cs = continueState;
  const primaryRetries =
    cs !== undefined &&
    running !== true &&
    !cs.subagentActive &&
    empty &&
    cs.retryableFailure !== undefined &&
    !cs.pendingHumanInput &&
    cs.historyOpen &&
    !cs.submissionPending &&
    !cs.removed &&
    !inert &&
    actions !== undefined &&
    (state?.queue.length ?? 0) === 0 &&
    state?.phase === 'plain' &&
    cs.retry !== undefined;
  const retryFn = cs?.retry;
  const retrySeq = cs?.retryableFailure;
  const onRetry = useCallback((): void => {
    if (retryFn !== undefined && retrySeq !== undefined) retryFn(retrySeq);
  }, [retryFn, retrySeq]);
  const sendDisabled = primaryStops
    ? false
    : (!primaryRetries && empty) || inert || machineBusy || actions === undefined;

  return {
    inert,
    sending,
    machineBusy,
    canSteer,
    primarySubmitMode,
    primaryStops,
    primaryRetries,
    sendDisabled,
    onEnterSend,
    onClickSend,
    onStop,
    onRetry,
  };
}
