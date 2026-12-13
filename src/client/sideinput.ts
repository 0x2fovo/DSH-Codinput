/** 侧栏输入承载总线：body 挂载即声明承载（主输入让位），可见性驱动归属选举与小球显示。 */
import { useCallback, useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';

export interface SidebarCarryState { visible: boolean; expanded: boolean }
export interface SidebarCarry { readonly token: number; set(state: SidebarCarryState): void; release(): void }
export interface SidebarCarrySummary { readonly carried: boolean; readonly collapsed: boolean }

const NOT_CARRIED: SidebarCarrySummary = Object.freeze({ carried: false, collapsed: false });
const CARRIED_VISIBLE: SidebarCarrySummary = Object.freeze({ carried: true, collapsed: false });
const CARRIED_COLLAPSED: SidebarCarrySummary = Object.freeze({ carried: true, collapsed: true });

const claims = new Map<number, SidebarCarryState & { sessionId: string }>();
const emitter = createEmitter('sideinput');
const tabCloseListeners = new Set<(sessionId: string) => void>();
let nextToken = 1;
let snapshot: ReadonlyMap<string, SidebarCarryState & { owner: number }> = new Map();

const sameState = (a: SidebarCarryState, b: SidebarCarryState): boolean =>
  a.visible === b.visible && a.expanded === b.expanded;

function recompute(): void {
  const next = new Map<string, SidebarCarryState & { owner: number }>();
  for (const [token, c] of claims) {
    const prev = next.get(c.sessionId);
    if (!prev) {
      next.set(c.sessionId, { visible: c.visible, expanded: c.expanded, owner: token });
    } else {
      const expanded = prev.expanded || c.expanded;
      if (!prev.visible && c.visible) next.set(c.sessionId, { visible: true, expanded, owner: token });
      else if (expanded !== prev.expanded) prev.expanded = expanded;
    }
  }
  const unchanged = next.size === snapshot.size && [...next].every(([id, st]) => {
    const prev = snapshot.get(id);
    return Boolean(prev && sameState(prev, st) && prev.owner === st.owner);
  });
  if (unchanged) return;
  snapshot = next;
  emitter.emit();
}

export function claimSidebarInput(sessionId: string, state: SidebarCarryState): SidebarCarry {
  const token = nextToken++;
  claims.set(token, { sessionId, ...state });
  recompute();
  let released = false;
  return {
    token,
    set(next) {
      const claim = claims.get(token);
      if (claim && !sameState(claim, next)) {
        claims.set(token, { sessionId: claim.sessionId, ...next });
        recompute();
      }
    },
    release() {
      if (released) return;
      released = true;
      if (claims.delete(token)) recompute();
    },
  };
}

export const isSidebarInputCarried = (sessionId: string | undefined): boolean => sessionId !== undefined && snapshot.has(sessionId);
export const carriedSessionIds = (): string[] => [...snapshot.keys()];
export const isAnySidebarInputCarried = (): boolean => snapshot.size > 0;
export const sidebarCarryState = (sessionId: string | undefined): SidebarCarryState | undefined =>
  sessionId === undefined ? undefined : snapshot.get(sessionId);
export const isSidebarCarryOwner = (sessionId: string | undefined, token: number): boolean =>
  token === 0 || sessionId === undefined ? true : snapshot.get(sessionId)?.owner === token;

export const requestSidebarTabClose = (sessionId: string): void => { for (const fn of tabCloseListeners) fn(sessionId); };
export function subscribeSidebarTabClose(fn: (sessionId: string) => void): () => void {
  tabCloseListeners.add(fn);
  return () => { tabCloseListeners.delete(fn); };
}

export const subscribeSidebarInput = emitter.subscribe;
export function clearSidebarInput(): void {
  claims.clear();
  snapshot = new Map();
  emitter.clear();
  tabCloseListeners.clear();
}

export function useSidebarCarryOwner(sessionId: string | undefined, token: number): boolean {
  const get = useCallback(() => isSidebarCarryOwner(sessionId, token), [sessionId, token]);
  return useSyncExternalStore(subscribeSidebarInput, get, get);
}

export function useSidebarInputCarried(sessionId: string | undefined): boolean {
  const get = useCallback(() => isSidebarInputCarried(sessionId), [sessionId]);
  return useSyncExternalStore(subscribeSidebarInput, get, get);
}

export function useSidebarCarry(sessionId: string | undefined): SidebarCarrySummary {
  const get = useCallback((): SidebarCarrySummary => {
    const st = sidebarCarryState(sessionId);
    return st === undefined ? NOT_CARRIED : !st.expanded && !st.visible ? CARRIED_COLLAPSED : CARRIED_VISIBLE;
  }, [sessionId]);
  return useSyncExternalStore(subscribeSidebarInput, get, get);
}
