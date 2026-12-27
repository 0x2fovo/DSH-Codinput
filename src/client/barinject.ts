/** bar 条目注入面跨树中转（侧栏形态取用 retry / resumeQueue / registerFileIntake / stopShortcut 与 owner 态）。 */
import { useCallback, useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';
import type { ComposerFileIntakeTarget, HostObservable, SlotEntryLike } from './host-types';
import { PLUGIN_ID } from './util';

export interface BarInjectedFace {
  retry?: (failureSeq: number) => void;
  resumeQueue?: () => Promise<void>;
  registerFileIntake?: (target: ComposerFileIntakeTarget) => () => void;
  stopShortcut?: HostObservable<readonly string[]>;
  occurrence?: 'main' | 'embedded';
  disabled?: boolean;
  blocked?: boolean;
  placeholder?: string;
}

const FACE_KEYS: readonly (keyof BarInjectedFace)[] = [
  'retry', 'resumeQueue', 'registerFileIntake', 'stopShortcut', 'occurrence', 'disabled', 'blocked', 'placeholder',
];
const faces = new Map<string | undefined, BarInjectedFace>();
const emitter = createEmitter('barinject');

function isObservable<T>(value: unknown): value is HostObservable<T> {
  return Boolean(value && typeof value === 'object' && typeof (value as HostObservable<T>).getSnapshot === 'function' && typeof (value as HostObservable<T>).subscribe === 'function');
}

/** 从被遮蔽的官方 `conversation.composer.bar` 条目安全提取注入能力（零副作用、只读回退）。 */
export function extractOfficialBarInject(
  barEntries: readonly unknown[],
  sessionId: string | undefined,
): Pick<BarInjectedFace, 'retry' | 'resumeQueue' | 'registerFileIntake' | 'stopShortcut'> | null {
  let fallback: SlotEntryLike | null = null;
  let winner: SlotEntryLike | null = null;
  for (const raw of barEntries) {
    const e = raw as SlotEntryLike | null | undefined;
    if (!e || typeof e !== 'object' || typeof e.inject !== 'function') continue;
    if (e.registrant === PLUGIN_ID || e.options?.registrant === PLUGIN_ID) continue;
    if ((e.options?.priority ?? 0) >= 0) { winner = e; break; }
    fallback ??= e;
  }
  const entry = winner ?? fallback;
  if (!entry || typeof entry.inject !== 'function') return null;
  try {
    const face = entry.inject(sessionId) as Record<string, unknown> | null | undefined;
    if (!face || typeof face !== 'object') return null;
    const hooks = face['hooks'] as Record<string, unknown> | null | undefined;
    const stopShortcut = isObservable<readonly string[]>(hooks?.['stopShortcut']) ? hooks!['stopShortcut'] : undefined;
    return {
      retry: typeof face['retry'] === 'function' ? (face['retry'] as (failureSeq: number) => void) : undefined,
      resumeQueue: typeof face['resumeQueue'] === 'function' ? (face['resumeQueue'] as () => Promise<void>) : undefined,
      registerFileIntake: typeof face['registerFileIntake'] === 'function'
        ? (face['registerFileIntake'] as (target: ComposerFileIntakeTarget) => () => void)
        : undefined,
      stopShortcut,
    };
  } catch {
    return null;
  }
}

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
