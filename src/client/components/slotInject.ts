/**
 * 槽位条目的 inject / snapshot-hook / locale 绑定面：
 * - `snapshotHookFor`：把 HostObservable 折算成 `use<Name>(sel, eq)` 选择器钩子；
 * - `resolveSlotInject`：按（条目 × 会话 × 绑定代）缓存 `entry.inject(sessionId)` 结果；
 * - `translatorFor`：按条目 `locale` 绑定宿主词典。
 */

import { useRef, useSyncExternalStore } from 'react';
import type { HostObservable, SlotEntryLike } from '../host-types';
import { bindForeign } from '../i18n';
import { diagError } from '../diag';
import { stash } from '../services';

export type Translator = (key: string, params?: Record<string, string | number>) => string;
export type SnapshotSelectorHook = <S>(sel: (s: unknown) => S, eq?: (a: S, b: S) => boolean) => S;

const snapshotHookCache = new WeakMap<object, SnapshotSelectorHook>();

/**
 * 快照 store → use<Name> 选择器钩子（官方 observableHook 同款，按源缓存）。
 *
 * 工程要点：
 * 1. `subscribe` 提升到工厂级（引用恒定），避免 React 在每次渲染都反反复复
 *    卸载再重订外部 store；
 * 2. 选择器结果按 `(rawSnapshot, selector, eq)` 记忆（等价 React 官方
 *    `useSyncExternalStoreWithSelector`）：支持派生对象/数组选择器与自定义
 *    `eq`，杜绝 `getSnapshot` 每次返回新对象触发 React #185 死循环。
 */
export function snapshotHookFor(source: unknown): SnapshotSelectorHook | null {
  const face = source as HostObservable<unknown> | undefined;
  if (!face || typeof face.subscribe !== 'function' || typeof face.getSnapshot !== 'function') return null;
  let hook = snapshotHookCache.get(face);
  if (!hook) {
    const subscribe = (fn: () => void): (() => void) => face.subscribe(fn) ?? (() => {});
    hook = <S,>(sel: (s: unknown) => S, eq?: (a: S, b: S) => boolean): S => {
      const memoRef = useRef<{
        hasValue: boolean;
        raw: unknown;
        sel: ((s: unknown) => S) | undefined;
        selected: S;
      }>({ hasValue: false, raw: undefined, sel: undefined, selected: undefined as S });

      const getSelected = (): S => {
        const raw = face.getSnapshot();
        const prev = memoRef.current;
        if (prev.hasValue && Object.is(raw, prev.raw) && Object.is(sel, prev.sel)) {
          return prev.selected;
        }
        const next = sel(raw);
        if (prev.hasValue && (eq ? eq(prev.selected, next) : Object.is(prev.selected, next))) {
          prev.raw = raw;
          prev.sel = sel;
          return prev.selected;
        }
        prev.hasValue = true;
        prev.raw = raw;
        prev.sel = sel;
        prev.selected = next;
        return next;
      };

      return useSyncExternalStore(subscribe, getSelected, getSelected);
    };
    snapshotHookCache.set(face, hook);
  }
  return hook;
}

/** 官方 standardHookPropName：name → use<Name>（首字母大写）。 */
export function standardHookPropName(name: string): string {
  if (!name) return name;
  return `use${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * 条目自带 inject 的 props 面（官方 runInject + bindInjectSources 的插件侧
 * 复刻）：以 sessionId 调 inject，把 hooks 子表折成 use<Name> 钩子、其余
 * 原样下传；keyedHooks 需要官方 keyed resolver 面，插件侧不可复现 → 跳过
 * （现网条目无键控钩子）。结果按（条目 × 会话 × 绑定代）缓存，且按 LRU 上限
 * 淘汰陈旧会话，避免已释放的 SessionBinding 被强引用钉死在内存里。
 */
export interface InjectBound {
  props: Record<string, unknown> | null;
  failed: boolean;
  /**
   * 本次 inject 结果所属的「会话绑定代」（Host 的 SessionBinding / Agent scope
   * 对象）。Host 在会话重新驻留时会重建 scope 与 binding——切走再切回同一会话
   * 就是最常见的触发路径。缓存必须按代失效，代变即重新 inject（失败结果同样按代重试）。
   */
  token: unknown;
}

const INJECT_CACHE_MAX = 16;
interface SessionInjectCache {
  map: Map<string, InjectBound>;
  newest: string | undefined;
}
const entryInjectCache = new WeakMap<object, SessionInjectCache>();

/**
 * 会话绑定代标记：同一份驻留期间引用稳定，重新驻留时换新对象。
 *
 * 优先取 `sessions.binding`（Host 侧按它缓存每会话控制器，正是 inject 面漂移
 * 的同一根轴）；服务未就绪或会话暂不可解析时退化为 `sessions.scope`，再退化
 * 为 null——null 与任何真实对象都不相等，下一次能解析出来即重新 inject。
 */
function sessionGeneration(sessionId: string): unknown {
  try {
    const sessions = stash.sessions;
    if (sessions === undefined) return null;
    const binding = sessions.binding?.(sessionId);
    if (binding !== undefined && binding !== null) return binding;
    return sessions.scope?.(sessionId) ?? null;
  } catch {
    return null;
  }
}

function boundInject(entry: SlotEntryLike, sessionId: string): InjectBound {
  const token = sessionGeneration(sessionId);
  let cache = entryInjectCache.get(entry);
  const cached = cache?.map.get(sessionId);
  if (token !== null && cache && cached !== undefined && cached.token === token) {
    // 刷新 LRU 序（已是最新键时跳过 delete+set）
    if (cache.newest !== sessionId) {
      cache.map.delete(sessionId);
      cache.map.set(sessionId, cached);
      cache.newest = sessionId;
    }
    return cached;
  }
  let bound: InjectBound = { props: null, failed: false, token };
  try {
    const face = entry.inject?.(sessionId);
    if (face && typeof face === 'object') {
      const { hooks: _hooks, keyedHooks: _keyed, ...rest } = face as Record<string, unknown> & {
        hooks?: Record<string, unknown>;
        keyedHooks?: Record<string, unknown>;
      };
      void _keyed;
      for (const [name, source] of Object.entries(_hooks ?? {})) {
        const hook = snapshotHookFor(source);
        if (hook) rest[standardHookPropName(name)] = hook;
      }
      bound = { props: rest, failed: false, token };
    }
  } catch (error) {
    diagError('slot.inject', error);
    bound = { props: null, failed: true, token };
  }
  if (token !== null) {
    if (!cache) {
      cache = { map: new Map(), newest: undefined };
      entryInjectCache.set(entry, cache);
    }
    cache.map.delete(sessionId);
    cache.map.set(sessionId, bound);
    cache.newest = sessionId;
    while (cache.map.size > INJECT_CACHE_MAX) {
      const oldest = cache.map.keys().next().value;
      if (oldest === undefined) break;
      cache.map.delete(oldest);
      if (cache.newest === oldest) cache.newest = undefined;
    }
  } else if (cache) {
    cache.map.delete(sessionId);
    if (cache.newest === sessionId) cache.newest = undefined;
  }
  return bound;
}

/** 一次解析条目的 inject 结果（含 props 与 failed），避免座位先判 failed 再取 props 的二次求值。 */
export function resolveSlotInject(entry: SlotEntryLike, sessionId: string | undefined): InjectBound | undefined {
  if (sessionId === undefined || typeof entry.inject !== 'function') return undefined;
  return boundInject(entry, sessionId);
}

export function entryInjectProps(entry: SlotEntryLike, sessionId: string): Record<string, unknown> | null {
  if (typeof entry.inject !== 'function') return null;
  return boundInject(entry, sessionId).props;
}

/** 该条目 inject 是否抛错（宿主 ctx 绑定面缺失的判据，见上）。 */
export function entryInjectFailed(entry: SlotEntryLike, sessionId: string): boolean {
  if (typeof entry.inject !== 'function') return false;
  return boundInject(entry, sessionId).failed;
}

/** 官方 renderer 的 locale 座位：locale.bind(entry.locale)，按 ns 缓存。 */
export function translatorFor(entry: SlotEntryLike, fallbackNs?: string): Translator | null {
  const ns = entry.locale ?? fallbackNs;
  if (!ns) return null;
  return bindForeign(ns);
}
