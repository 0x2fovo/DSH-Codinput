/** 轻量发布-订阅总线：按订阅者隔离异常，支持统一清空。 */

import { diagError } from './diag';

export interface Emitter {
  subscribe(fn: () => void): () => void;
  emit(): void;
  clear(): void;
}

export function createEmitter(scope = 'emitter'): Emitter {
  const listeners = new Set<() => void>();
  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    emit(): void {
      for (const fn of [...listeners]) {
        try {
          fn();
        } catch (error) {
          diagError(scope, error);
        }
      }
    },
    clear(): void {
      listeners.clear();
    },
  };
}
