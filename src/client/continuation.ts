/**
 * rc.3「继续生成 / 重试」与运行状态的共享读取面。
 *
 * 官方 InputBar 用 `useProjection('conversationContinuation')` + useSession 的
 * openState / pendingSubmissions / removed / subagent，配合 bar 注入的
 * `retry(failureSeq)` 决定主按钮是否变成官方 Continue 三角。
 *
 * 本插件有两个入口渲染同一台输入机：`conversation.composer.bar` 遮蔽条目
 * （normal / float 形态）与右侧栏 Codinput 标签（side 形态）。两处共享
 * 同一套静态 selector 与 Hook（禁止条件调用或 try/catch 包裹 Hook）。
 */

import { useMemo } from 'react';
import type { ContinueState, HostSessionSnapshot, UseProjection } from './host-types';

/** bar 注入面 / 转存面里的 retry。 */
export type ContinueRetry = ((failureSeq: number) => void) | undefined;

export type HostSessionLike = HostSessionSnapshot;

export type SessionSelectorHook = <S>(sel: (s: HostSessionSnapshot | undefined) => S) => S | undefined;

export interface ContinueSignals {
  /** 官方 bar 注入的 retry(failureSeq)；side 形态经 barinject 中转。 */
  readonly retry: ContinueRetry;
  /** standard kit 的 useProjection（bar 条目 / 侧栏 body 都有）。 */
  readonly useProjection: UseProjection;
  /** standard kit 的 useSession（两处都有）。 */
  readonly useSession: SessionSelectorHook;
}

export const selectRunning = (s: HostSessionLike | undefined): boolean => s?.running === true;

export const selectSteeringAvailable = (s: HostSessionLike | undefined): boolean => {
  const subagent = s?.subagent ?? null;
  return subagent === null || subagent.address?.mode === 'continuable';
};

const selectSubagentActive = (s: HostSessionLike | undefined): boolean => (s?.subagent ?? null) !== null;
const selectHistoryOpen = (s: HostSessionLike | undefined): boolean => s?.openState === 'open';
const selectSubmissionPending = (s: HostSessionLike | undefined): boolean => (s?.pendingSubmissions?.length ?? 0) > 0;
const selectRemoved = (s: HostSessionLike | undefined): boolean => s?.removed === true;

const selectInboxPendingHuman = (inbox: unknown): boolean => {
  const nextStep = (inbox as { 'next-step'?: readonly { source?: { kind?: unknown } }[] } | undefined)?.['next-step'];
  return Array.isArray(nextStep) && nextStep.some((message) => message?.source?.kind === 'user');
};

/** 仅在 useSession 确定存在时调用：读取运行中与可插话状态。 */
export function useSessionStatus(useSession: SessionSelectorHook): {
  readonly running: boolean;
  readonly steeringAvailable: boolean;
} {
  const running = useSession(selectRunning) === true;
  const steeringAvailable = useSession(selectSteeringAvailable) !== false;
  return useMemo(() => ({ running, steeringAvailable }), [running, steeringAvailable]);
}

/** 读取 rc.3 Continue/Retry 全量信号（官方 InputBar 同构；无条件调用，Hook 序严格恒定）。 */
export function useContinueState(signals: ContinueSignals): ContinueState {
  const { retry, useProjection, useSession } = signals;
  const rawFailure = useProjection('conversationContinuation');
  const retryableFailure = typeof rawFailure === 'number' ? rawFailure : undefined;
  const pendingHumanInput = useProjection('inbox', selectInboxPendingHuman) === true;
  const subagentActive = useSession(selectSubagentActive) === true;
  const historyOpen = useSession(selectHistoryOpen) === true;
  const submissionPending = useSession(selectSubmissionPending) === true;
  const removed = useSession(selectRemoved) === true;

  return useMemo(
    () => ({
      retry,
      retryableFailure,
      pendingHumanInput,
      historyOpen,
      submissionPending,
      removed,
      subagentActive,
    }),
    [retry, retryableFailure, pendingHumanInput, historyOpen, submissionPending, removed, subagentActive],
  );
}
