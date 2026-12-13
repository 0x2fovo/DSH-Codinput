/** React 桥：HostObservable → useSyncExternalStore。 */
import { useCallback, useSyncExternalStore } from 'react';
import type { HostObservable } from '../host-types';

const NOOP = (): void => {};

export function useSnapshot<T>(source: HostObservable<T> | undefined): T | undefined {
  const subscribe = useCallback((fn: () => void) => {
    try { return typeof source?.subscribe === 'function' ? source.subscribe(fn) ?? NOOP : NOOP; }
    catch { return NOOP; }
  }, [source]);
  const getSnapshot = useCallback((): T | undefined => {
    try { return typeof source?.getSnapshot === 'function' ? source.getSnapshot() : undefined; }
    catch { return undefined; }
  }, [source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
