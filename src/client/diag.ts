/** 诊断口约定：window.__dshCodinput*（见 docs/idea.md 附录）。 */

import type { InputTriggerController, ComposerKeyboard } from './host-types';

export interface DiagErrorEntry {
  readonly scope: string;
  readonly error: string;
}

interface DiagWindow {
  __dshCodinputDebug: unknown[];
  __dshCodinputErrs: DiagErrorEntry[];
  __dshCodinputSessionId: string | null;
  __dshCodinputTriggers: Record<string, InputTriggerController | undefined>;
  __dshCodinputKeyboard: Record<string, ComposerKeyboard | undefined>;
  __dshCodinputShell: Record<string, unknown>;
  __dshCodinputCtx?: unknown;
  __dshConsoleHooked?: boolean;
}

declare global {
  interface Window {
    __dshCodinputDebug?: unknown[];
    __dshCodinputErrs?: DiagErrorEntry[];
    __dshCodinputSessionId?: string | null;
    __dshCodinputTriggers?: Record<string, InputTriggerController | undefined>;
    __dshCodinputKeyboard?: Record<string, ComposerKeyboard | undefined>;
    __dshCodinputShell?: Record<string, unknown>;
    __dshCodinputCtx?: unknown;
    __dshConsoleHooked?: boolean;
  }
}

const DEBUG_LIMIT = 400;
const ERROR_LIMIT = 200;

const fallbackDiag: DiagWindow = {
  __dshCodinputDebug: [],
  __dshCodinputErrs: [],
  __dshCodinputSessionId: null,
  __dshCodinputTriggers: {},
  __dshCodinputKeyboard: {},
  __dshCodinputShell: {},
};

export function diagWindow(): DiagWindow {
  if (typeof window === 'undefined') return fallbackDiag;
  const w = window as Window & Partial<DiagWindow>;
  w.__dshCodinputDebug ??= [];
  w.__dshCodinputErrs ??= [];
  w.__dshCodinputSessionId ??= null;
  w.__dshCodinputTriggers ??= {};
  w.__dshCodinputKeyboard ??= {};
  w.__dshCodinputShell ??= {};
  return w as DiagWindow;
}

export function diagDebug(...parts: unknown[]): void {
  const w = diagWindow();
  w.__dshCodinputDebug.push(parts.length === 1 ? parts[0] : parts);
  if (w.__dshCodinputDebug.length > DEBUG_LIMIT) {
    w.__dshCodinputDebug.splice(0, w.__dshCodinputDebug.length - DEBUG_LIMIT);
  }
}

export function diagError(scope: string, error: unknown): void {
  const w = diagWindow();
  w.__dshCodinputErrs.push({ scope, error: error instanceof Error ? error.stack ?? error.message : String(error) });
  if (w.__dshCodinputErrs.length > ERROR_LIMIT) {
    w.__dshCodinputErrs.splice(0, w.__dshCodinputErrs.length - ERROR_LIMIT);
  }
}

export function diagSession(id: string | null): void {
  diagWindow().__dshCodinputSessionId = id;
}

/** 身份守卫的会话诊断清理：仅当全局记录仍指向本次挂载的会话与句柄时才移除。 */
export function clearSessionDiag(
  sessionId: string | undefined,
  triggers?: InputTriggerController,
  keyboard?: ComposerKeyboard,
  shellMarker?: unknown,
): void {
  const w = diagWindow();
  const target = sessionId ?? null;
  if (w.__dshCodinputSessionId === target) {
    w.__dshCodinputSessionId = null;
  }
  if (!sessionId) return;
  if (triggers !== undefined && w.__dshCodinputTriggers[sessionId] === triggers) {
    delete w.__dshCodinputTriggers[sessionId];
  }
  if (keyboard !== undefined && w.__dshCodinputKeyboard[sessionId] === keyboard) {
    delete w.__dshCodinputKeyboard[sessionId];
  }
  if (shellMarker === undefined || w.__dshCodinputShell[sessionId] === shellMarker) {
    delete w.__dshCodinputShell[sessionId];
  }
}

/** Safe: 对外暴露的只读探测面。 */
export function runGuarded(scope: string, fn: () => void): void {
  try {
    fn();
  } catch (error) {
    diagError(scope, error);
  }
}
