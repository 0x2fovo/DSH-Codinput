/** rc.3 继续生成/重试与运行状态共享读取面（bar 与 sidebar 共用，无条件 Hook 调用）。 */
import { useMemo } from 'react';
import type { ContinueState, HostSessionSnapshot, UseProjection } from './host-types';

export type ContinueRetry = ((failureSeq: number) => void) | undefined;
export type HostSessionLike = HostSessionSnapshot;
export type SessionSelectorHook = <S>(sel: (s: HostSessionSnapshot | undefined) => S) => S | undefined;
export interface ContinueSignals {
  readonly retry: ContinueRetry;
  readonly useProjection: UseProjection;
  readonly useSession: SessionSelectorHook;
}

export const selectRunning = (s: HostSessionLike | undefined): boolean => s?.running === true;
export const selectSteeringAvailable = (s: HostSessionLike | undefined): boolean =>
  (s?.subagent ?? null) === null || s?.subagent?.address?.mode === 'continuable';

const selectSubagentActive = (s: HostSessionLike | undefined): boolean => (s?.subagent ?? null) !== null;
const selectHistoryOpen = (s: HostSessionLike | undefined): boolean => s?.openState === 'open';
const selectSubmissionPending = (s: HostSessionLike | undefined): boolean => (s?.pendingSubmissions?.length ?? 0) > 0;
const selectRemoved = (s: HostSessionLike | undefined): boolean => s?.removed === true;
const selectInboxPendingHuman = (inbox: unknown): boolean => {
  const nextStep = (inbox as { 'next-step'?: readonly { source?: { kind?: unknown } }[] } | undefined)?.['next-step'];
  return Array.isArray(nextStep) && nextStep.some((m) => m?.source?.kind === 'user');
};

export function useSessionStatus(useSession: SessionSelectorHook): { readonly running: boolean; readonly steeringAvailable: boolean } {
  const running = useSession(selectRunning) === true;
  const steeringAvailable = useSession(selectSteeringAvailable) !== false;
  return useMemo(() => ({ running, steeringAvailable }), [running, steeringAvailable]);
}

export function useContinueState({ retry, useProjection, useSession }: ContinueSignals): ContinueState {
  const rawFailure = useProjection('conversationContinuation');
  const retryableFailure = typeof rawFailure === 'number' ? rawFailure : undefined;
  const pendingHumanInput = useProjection('inbox', selectInboxPendingHuman) === true;
  const subagentActive = useSession(selectSubagentActive) === true;
  const historyOpen = useSession(selectHistoryOpen) === true;
  const submissionPending = useSession(selectSubmissionPending) === true;
  const removed = useSession(selectRemoved) === true;
  return useMemo(
    () => ({ retry, retryableFailure, pendingHumanInput, historyOpen, submissionPending, removed, subagentActive }),
    [retry, retryableFailure, pendingHumanInput, historyOpen, submissionPending, removed, subagentActive],
  );
}
