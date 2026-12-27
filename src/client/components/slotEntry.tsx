/** 槽位条目渲染引擎：快照订阅、inject/locale/hook 绑定、稳定 standard kit、list/single 合成与崩溃隔离边界。 */
import { Component, createElement, useCallback, useRef, useSyncExternalStore } from 'react';
import type { HostObservable, SlotEntryLike, SlotsService } from '../host-types';
import { bindForeign } from '../i18n';
import { diagError } from '../diag';
import { stash, useService } from '../services';

export type Translator = (key: string, params?: Record<string, string | number>) => string;
export type SnapshotSelectorHook = <S>(sel: (s: unknown) => S, eq?: (a: S, b: S) => boolean) => S;
export type SlotDeclaration = 'declared' | 'undeclared' | 'unknown';
export interface InjectBound { props: Record<string, unknown> | null; failed: boolean; token: unknown }

const EMPTY_ENTRIES: readonly unknown[] = [];
const INJECT_CACHE_MAX = 16;
const RENDERABLE_TYPES: readonly symbol[] = [
  Symbol.for('react.memo'), Symbol.for('react.forward_ref'), Symbol.for('react.lazy'),
];
const BAR_OMIT_KEYS = new Set([
  'variant', 'occurrence', 'blocked', 'disabled', 'placeholder',
  'workspacePickerOpen', 'onRequestWorkspace', 'accessory', 'hero',
  'retry', 'resumeQueue', 'registerFileIntake', 'stopShortcut',
]);
const snapshotHookCache = new WeakMap<object, SnapshotSelectorHook>();
const entryInjectCache = new WeakMap<object, Map<string, InjectBound>>();

export function kitFromBarProps(props: Record<string, unknown>, extraOmit: readonly string[] = []): Record<string, unknown> {
  const extra = extraOmit.length > 0 ? new Set(extraOmit) : null;
  const kit: Record<string, unknown> = {};
  for (const key of Object.keys(props)) if (!BAR_OMIT_KEYS.has(key) && !extra?.has(key)) kit[key] = props[key];
  return kit;
}

export function useStableKit(props: Record<string, unknown>, extraOmit: readonly string[] = []): Record<string, unknown> {
  const cache = useRef<Record<string, unknown> | null>(null);
  const next = kitFromBarProps(props, extraOmit);
  const prev = cache.current;
  const keys = Object.keys(next);
  if (prev && Object.keys(prev).length === keys.length && keys.every((k) => k in prev && prev[k] === next[k])) {
    return prev;
  }
  cache.current = next;
  return next;
}

export function snapshotHookFor(source: unknown): SnapshotSelectorHook | null {
  const face = source as HostObservable<unknown> | undefined;
  if (!face || typeof face.subscribe !== 'function' || typeof face.getSnapshot !== 'function') return null;
  let hook = snapshotHookCache.get(face);
  if (!hook) {
    const subscribe = (fn: () => void): (() => void) => face.subscribe(fn) ?? (() => {});
    hook = <S,>(sel: (s: unknown) => S, eq?: (a: S, b: S) => boolean): S => {
      const ref = useRef<{ has: boolean; raw: unknown; sel: ((s: unknown) => S) | undefined; val: S }>({
        has: false, raw: undefined, sel: undefined, val: undefined as S,
      });
      const getSelected = (): S => {
        const raw = face.getSnapshot();
        const prev = ref.current;
        if (prev.has && Object.is(raw, prev.raw) && Object.is(sel, prev.sel)) return prev.val;
        const next = sel(raw);
        const val = prev.has && (eq ? eq(prev.val, next) : Object.is(prev.val, next)) ? prev.val : next;
        ref.current = { has: true, raw, sel, val };
        return val;
      };
      return useSyncExternalStore(subscribe, getSelected, getSelected);
    };
    snapshotHookCache.set(face, hook);
  }
  return hook;
}

export const standardHookPropName = (name: string): string => (name ? `use${name[0].toUpperCase()}${name.slice(1)}` : name);

function sessionGeneration(sessionId: string): unknown {
  try { return stash.sessions?.binding?.(sessionId) ?? stash.sessions?.scope?.(sessionId) ?? null; }
  catch { return null; }
}

function boundInject(entry: SlotEntryLike, sessionId: string): InjectBound {
  const token = sessionGeneration(sessionId);
  let map = entryInjectCache.get(entry);
  const cached = map?.get(sessionId);
  if (token !== null && map && cached && cached.token === token) {
    map.delete(sessionId);
    map.set(sessionId, cached);
    return cached;
  }
  let bound: InjectBound = { props: null, failed: false, token };
  try {
    const face = entry.inject?.(sessionId);
    if (face && typeof face === 'object') {
      const { hooks, keyedHooks: _k, ...rest } = face as Record<string, unknown> & {
        hooks?: Record<string, unknown>; keyedHooks?: unknown;
      };
      void _k;
      for (const [name, src] of Object.entries(hooks ?? {})) {
        const hook = snapshotHookFor(src);
        if (hook) rest[standardHookPropName(name)] = hook;
      }
      bound = { props: rest, failed: false, token };
    }
  } catch (error) {
    diagError('slot.inject', error);
    bound = { props: null, failed: true, token };
  }
  if (token !== null) {
    if (!map) { map = new Map(); entryInjectCache.set(entry, map); }
    map.delete(sessionId);
    map.set(sessionId, bound);
    while (map.size > INJECT_CACHE_MAX) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  } else {
    map?.delete(sessionId);
  }
  return bound;
}

export const resolveSlotInject = (entry: SlotEntryLike, sessionId: string | undefined): InjectBound | undefined =>
  sessionId === undefined || typeof entry.inject !== 'function' ? undefined : boundInject(entry, sessionId);
export const entryInjectProps = (entry: SlotEntryLike, sessionId: string): Record<string, unknown> | null =>
  typeof entry.inject === 'function' ? boundInject(entry, sessionId).props : null;
export const entryInjectFailed = (entry: SlotEntryLike, sessionId: string): boolean =>
  typeof entry.inject === 'function' ? boundInject(entry, sessionId).failed : false;
export const translatorFor = (entry: SlotEntryLike, fallbackNs?: string): Translator | null => {
  const ns = entry.locale ?? fallbackNs;
  return ns ? bindForeign(ns) : null;
};

function useSlotStore<T>(key: string, read: (slots: SlotsService | undefined, k: string) => T): T {
  const slots = useService('slots');
  const subscribe = useCallback((fn: () => void) => {
    try { return typeof slots?.subscribe === 'function' ? slots.subscribe(key, fn) ?? (() => {}) : () => {}; }
    catch { return () => {}; }
  }, [slots, key]);
  const get = useCallback(() => read(slots, key), [slots, key, read]);
  return useSyncExternalStore(subscribe, get, get);
}

const readEntries = (slots: SlotsService | undefined, key: string): readonly unknown[] => {
  try { return typeof slots?.entries === 'function' ? slots.entries(key) ?? EMPTY_ENTRIES : EMPTY_ENTRIES; }
  catch { return EMPTY_ENTRIES; }
};
const readDeclaration = (slots: SlotsService | undefined, key: string): SlotDeclaration => {
  if (typeof slots?.entries !== 'function') return 'unknown';
  try { slots.entries(key); return 'declared'; } catch { return 'undeclared'; }
};
export const useSlotEntries = (key: string): readonly unknown[] => useSlotStore(key, readEntries);
export const useSlotDeclaration = (key: string): SlotDeclaration => useSlotStore(key, readDeclaration);

export function isRenderableComponent(value: unknown): boolean {
  if (typeof value === 'function') return true;
  const t = value && typeof value === 'object' ? (value as { $$typeof?: unknown }).$$typeof : undefined;
  return typeof t === 'symbol' && RENDERABLE_TYPES.includes(t);
}

export function firstComponentEntry(entries: readonly unknown[]): SlotEntryLike | null {
  for (const candidate of entries) {
    const rec = candidate as SlotEntryLike | null | undefined;
    if (rec && typeof rec === 'object' && isRenderableComponent(rec.component)) return rec;
  }
  return null;
}

function findKeyedEntry(entries: readonly unknown[], entryKey: string): SlotEntryLike | null {
  for (const candidate of entries) {
    const rec = candidate as SlotEntryLike | null | undefined;
    if (rec && typeof rec === 'object' && rec.options?.key === entryKey && isRenderableComponent(rec.component)) {
      return rec;
    }
  }
  return null;
}

export function listRows(entries: readonly unknown[]): SlotEntryLike[] {
  const seenIds = new Set<unknown>();
  const rows: SlotEntryLike[] = [];
  for (const candidate of entries) {
    const rec = candidate as (SlotEntryLike & { options?: { id?: unknown } }) | null | undefined;
    if (!rec || typeof rec !== 'object' || !isRenderableComponent(rec.component)) continue;
    const id = rec.options?.id;
    if (id !== undefined) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    rows.push(rec);
  }
  return rows.sort((a, b) => (a.options?.order ?? 0) - (b.options?.order ?? 0));
}

export const entryId = (entry: SlotEntryLike, index: number): string => entry.options?.id ?? `#${index}`;

export function renderSlotEntry(
  entry: SlotEntryLike,
  key: string | undefined,
  options: {
    sessionId?: string | undefined; standard?: Record<string, unknown> | undefined;
    ownerProps?: Record<string, unknown> | undefined; fallback?: React.ReactNode;
    resetKey?: unknown; resolvedInject?: InjectBound | undefined;
    translator?: Translator | null | undefined; onError?: ((error: unknown) => void) | undefined;
  },
): JSX.Element {
  const { sessionId, standard, ownerProps, fallback, resetKey, resolvedInject, translator, onError } = options;
  const Comp = entry.component as React.ComponentType<Record<string, unknown>>;
  let t: unknown = translator ?? undefined;
  if (translator === undefined) {
    try { t = translatorFor(entry) ?? undefined; } catch { t = undefined; }
  }
  let injected: Record<string, unknown> | null = resolvedInject?.props ?? null;
  if (resolvedInject === undefined && sessionId !== undefined) {
    try { injected = entryInjectProps(entry, sessionId); } catch (error) { diagError('slot.seat.inject', error); }
  }
  return createElement(
    EntryBoundary,
    {
      ...(key !== undefined ? { key } : {}), fallback, entry,
      resetKey: resetKey !== undefined ? resetKey : sessionId,
      ...(onError ? { onError } : {}),
    },
    createElement(Comp, {
      ...(standard ?? {}), ...(sessionId !== undefined ? { sessionId } : {}),
      ...(injected ?? {}), ...(t !== undefined ? { t } : {}), ...(ownerProps ?? {}),
    }),
  );
}

export function renderChildSlot(
  kind: 'single-inline' | 'list' | 'keyed',
  entries: readonly unknown[],
  ownerProps: Record<string, unknown>,
  options: { fallback?: React.ReactNode; entryKey?: string } | undefined,
  ctx: { sessionId: string; standard: Record<string, unknown> | undefined },
): React.ReactNode {
  const { sessionId, standard } = ctx;
  if (kind === 'single-inline') {
    const entry = firstComponentEntry(entries);
    const resolvedInject = entry ? resolveSlotInject(entry, sessionId) : undefined;
    if (!entry || resolvedInject?.failed) return options?.fallback ?? null;
    return renderSlotEntry(entry, `child:${entryId(entry, 0)}`, { sessionId, standard, ownerProps, resolvedInject });
  }
  if (kind === 'keyed') {
    const entryKey = options?.entryKey;
    if (!entryKey) return options?.fallback ?? null;
    const entry = findKeyedEntry(entries, entryKey);
    const resolvedInject = entry ? resolveSlotInject(entry, sessionId) : undefined;
    if (!entry || resolvedInject?.failed) return options?.fallback ?? null;
    return renderSlotEntry(entry, `child:${entry.options?.id ?? entryKey}`, {
      sessionId, standard, ownerProps, fallback: options?.fallback, resolvedInject,
    });
  }
  const rows = listRows(entries);
  return rows.length === 0
    ? options?.fallback ?? null
    : rows.map((entry, i) => renderSlotEntry(entry, `child:${entryId(entry, i)}`, { sessionId, standard, ownerProps }));
}

interface BoundaryProps {
  children?: React.ReactNode; fallback?: React.ReactNode;
  resetKey?: unknown; entry?: unknown; onError?: (error: unknown) => void;
}
interface BoundaryState { failed: boolean; lastResetKey: unknown; lastEntry: unknown }

export class EntryBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false, lastResetKey: this.props.resetKey, lastEntry: this.props.entry };
  static getDerivedStateFromError(): Partial<BoundaryState> { return { failed: true }; }
  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    if (Object.is(props.resetKey, state.lastResetKey) && Object.is(props.entry, state.lastEntry)) return null;
    return { ...(state.failed ? { failed: false } : {}), lastResetKey: props.resetKey, lastEntry: props.entry };
  }
  override componentDidCatch(error: unknown): void { diagError('slot.entry', error); this.props.onError?.(error); }
  override render(): React.ReactNode { return this.state.failed ? this.props.fallback ?? null : this.props.children; }
}
