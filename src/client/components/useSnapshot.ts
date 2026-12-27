/** React 桥：HostObservable → useSyncExternalStore（对新分配的等值数组保稳定引用）。 */
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { HostObservable } from '../host-types';

const NOOP = (): void => {};

function shallowSameArray(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (!Object.is(a[i], b[i])) return false;
  return true;
}

export function useSnapshot<T>(source: HostObservable<T> | undefined): T | undefined {
  const lastRef = useRef<{ has: boolean; val: T | undefined }>({ has: false, val: undefined });
  const subscribe = useCallback((fn: () => void) => {
    try { return typeof source?.subscribe === 'function' ? source.subscribe(fn) ?? NOOP : NOOP; }
    catch { return NOOP; }
  }, [source]);
  const getSnapshot = useCallback((): T | undefined => {
    let next: T | undefined;
    try { next = typeof source?.getSnapshot === 'function' ? source.getSnapshot() : undefined; }
    catch { next = undefined; }
    if (lastRef.current.has && (Object.is(lastRef.current.val, next) || shallowSameArray(lastRef.current.val, next))) {
      return lastRef.current.val;
    }
    lastRef.current = { has: true, val: next };
    return next;
  }, [source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
