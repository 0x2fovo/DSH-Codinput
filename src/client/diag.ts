/** 诊断口：window.__dshCodinput* 缓冲与身份守卫清理。 */
import type { ComposerKeyboard, InputTriggerController } from './host-types';

export interface DiagErrorEntry { readonly scope: string; readonly error: string }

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
  interface Window extends Partial<DiagWindow> {}
}

const fallbackDiag: DiagWindow = {
  __dshCodinputDebug: [], __dshCodinputErrs: [], __dshCodinputSessionId: null,
  __dshCodinputTriggers: {}, __dshCodinputKeyboard: {}, __dshCodinputShell: {},
};

function pushBounded<T>(list: T[], item: T, limit: number): void {
  list.push(item);
  if (list.length > limit) list.splice(0, list.length - limit);
}

export function diagWindow(): DiagWindow {
  if (typeof window === 'undefined') return fallbackDiag;
  window.__dshCodinputDebug ??= [];
  window.__dshCodinputErrs ??= [];
  window.__dshCodinputSessionId ??= null;
  window.__dshCodinputTriggers ??= {};
  window.__dshCodinputKeyboard ??= {};
  window.__dshCodinputShell ??= {};
  return window as DiagWindow;
}

export function diagDebug(...parts: unknown[]): void {
  pushBounded(diagWindow().__dshCodinputDebug, parts.length === 1 ? parts[0] : parts, 400);
}

export function diagError(scope: string, error: unknown): void {
  pushBounded(diagWindow().__dshCodinputErrs, { scope, error: error instanceof Error ? error.stack ?? error.message : String(error) }, 200);
}

export const diagSession = (id: string | null): void => { diagWindow().__dshCodinputSessionId = id; };

export function clearSessionDiag(
  sessionId: string | undefined,
  triggers?: InputTriggerController,
  keyboard?: ComposerKeyboard,
  shellMarker?: unknown,
): void {
  const w = diagWindow();
  if (w.__dshCodinputSessionId === (sessionId ?? null)) w.__dshCodinputSessionId = null;
  if (!sessionId) return;
  if (triggers !== undefined && w.__dshCodinputTriggers[sessionId] === triggers) delete w.__dshCodinputTriggers[sessionId];
  if (keyboard !== undefined && w.__dshCodinputKeyboard[sessionId] === keyboard) delete w.__dshCodinputKeyboard[sessionId];
  if (shellMarker === undefined || w.__dshCodinputShell[sessionId] === shellMarker) delete w.__dshCodinputShell[sessionId];
}

export function runGuarded(scope: string, fn: () => void): void {
  try { fn(); } catch (error) { diagError(scope, error); }
}
