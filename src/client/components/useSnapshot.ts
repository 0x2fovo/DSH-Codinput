/** React 桥：HostObservable（getSnapshot + subscribe）→ useSyncExternalStore。 */

import { useCallback, useSyncExternalStore } from 'react';
import type { HostObservable } from '../host-types';

const NOOP = (): void => {};

export function useSnapshot<T>(source: HostObservable<T> | undefined): T | undefined {
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!source || typeof source.subscribe !== 'function') return NOOP;
      try {
        return source.subscribe(fn) ?? NOOP;
      } catch {
        return NOOP;
      }
    },
    [source],
  );
  const getSnapshot = useCallback((): T | undefined => {
    if (!source || typeof source.getSnapshot !== 'function') return undefined;
    try {
      return source.getSnapshot();
    } catch {
      return undefined;
    }
  }, [source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
