/** bar 条目注入面跨树中转（侧栏形态取用 retry / registerFileIntake 与 owner 态）。 */
import { useCallback, useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';
import type { ComposerFileIntakeTarget } from './host-types';

export interface BarInjectedFace {
  retry?: (failureSeq: number) => void;
  registerFileIntake?: (target: ComposerFileIntakeTarget) => () => void;
  occurrence?: 'main' | 'embedded';
  disabled?: boolean;
  blocked?: boolean;
  placeholder?: string;
}

const FACE_KEYS: readonly (keyof BarInjectedFace)[] = [
  'retry', 'registerFileIntake', 'occurrence', 'disabled', 'blocked', 'placeholder',
];
const faces = new Map<string | undefined, BarInjectedFace>();
const emitter = createEmitter('barinject');

export function setBarInjected(sessionId: string | undefined, face: BarInjectedFace): void {
  const prev = faces.get(sessionId);
  if (prev === face) return;
  faces.set(sessionId, face);
  if (!prev || FACE_KEYS.some((k) => prev[k] !== face[k])) emitter.emit();
}

export const getBarInjected = (sessionId: string | undefined): BarInjectedFace | undefined => faces.get(sessionId);

export function clearBarInjected(sessionId: string | undefined, face: BarInjectedFace): void {
  if (faces.get(sessionId) === face) {
    faces.delete(sessionId);
    emitter.emit();
  }
}

export function clearBarInjectedAll(): void {
  faces.clear();
  emitter.clear();
}

export function useBarInjected(sessionId: string | undefined): BarInjectedFace | undefined {
  const getSnapshot = useCallback(() => getBarInjected(sessionId), [sessionId]);
  return useSyncExternalStore(emitter.subscribe, getSnapshot, getSnapshot);
}
