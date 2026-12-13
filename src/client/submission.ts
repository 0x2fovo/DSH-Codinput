/** 运行中提交策略：从宿主官方 bar/settings 条目 inject 面读取实时 `busyEnter` 偏好。 */
import { useMemo } from 'react';
import type { HostObservable, SlotEntryLike } from './host-types';
import { useSlotEntries } from './components/slotEntry';
import { useSnapshot } from './components/useSnapshot';
import { PLUGIN_ID } from './util';

export type BusyEnterBehavior = 'queue' | 'steer';
export const DEFAULT_BUSY_ENTER_BEHAVIOR: BusyEnterBehavior = 'queue';
export const normalizeBusyEnter = (value: unknown): BusyEnterBehavior => (value === 'steer' ? 'steer' : 'queue');

export function resolveSubmitMode(preferred: BusyEnterBehavior, running: boolean, steeringAvailable: boolean): BusyEnterBehavior {
  return running && steeringAvailable && preferred === 'steer' ? 'steer' : 'queue';
}

function extractBusyEnter(entry: unknown): HostObservable<unknown> | null {
  const rec = entry as SlotEntryLike | null | undefined;
  if (!rec || typeof rec !== 'object' || typeof rec.inject !== 'function') return null;
  try {
    const obs = (rec.inject(undefined) as { hooks?: { busyEnter?: unknown } } | null | undefined)?.hooks?.busyEnter as
      | HostObservable<unknown>
      | undefined;
    return obs && typeof obs.getSnapshot === 'function' && typeof obs.subscribe === 'function' ? obs : null;
  } catch {
    return null;
  }
}

export function findBusyEnterInBarEntries(barEntries: readonly unknown[]): HostObservable<unknown> | null {
  let fallback: HostObservable<unknown> | null = null;
  for (const raw of barEntries) {
    const e = raw as SlotEntryLike | null | undefined;
    if (!e || typeof e !== 'object' || e.registrant === PLUGIN_ID || e.options?.registrant === PLUGIN_ID) continue;
    const obs = extractBusyEnter(e);
    if (!obs) continue;
    if ((e.options?.priority ?? 0) >= 0) return obs;
    fallback ??= obs;
  }
  return fallback;
}

export function findBusyEnterInSettingsEntries(settingsEntries: readonly unknown[]): HostObservable<unknown> | null {
  for (const raw of settingsEntries) {
    const e = raw as SlotEntryLike | null | undefined;
    if (e && typeof e === 'object' && e.options?.id === 'composer-enter') {
      const obs = extractBusyEnter(e);
      if (obs) return obs;
    }
  }
  return null;
}

export function findBusyEnterSource(
  barEntries: readonly unknown[],
  settingsEntries: readonly unknown[] = [],
): HostObservable<unknown> | null {
  return findBusyEnterInBarEntries(barEntries) ?? findBusyEnterInSettingsEntries(settingsEntries);
}

export function useBusyEnterBehavior(): BusyEnterBehavior {
  const barEntries = useSlotEntries('conversation.composer.bar');
  const settingsEntries = useSlotEntries('settings.general.item');
  const barSource = useMemo(() => findBusyEnterInBarEntries(barEntries), [barEntries]);
  const settingsSource = useMemo(() => findBusyEnterInSettingsEntries(settingsEntries), [settingsEntries]);
  return normalizeBusyEnter(useSnapshot(barSource ?? settingsSource ?? undefined));
}
