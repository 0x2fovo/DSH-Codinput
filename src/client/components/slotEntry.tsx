/**
 * 槽位条目渲染的共享件：检视任意槽位的条目快照（检测即兼容）、
 * 条目崩溃兜底边界，以及按公式展开渲染单个/子槽位条目；
 * inject / snapshot-hook / locale 见 `./slotInject`，稳定 kit 见 `./stableKit`。
 */

import { createElement, useCallback, useSyncExternalStore, Component } from 'react';
import type { SlotEntryLike, SlotsService } from '../host-types';
import { diagError } from '../diag';
import { useService } from '../services';
import {
  entryInjectFailed,
  entryInjectProps,
  resolveSlotInject,
  snapshotHookFor,
  standardHookPropName,
  translatorFor,
  type InjectBound,
  type SnapshotSelectorHook,
  type Translator,
} from './slotInject';
import { kitFromBarProps, useStableKit } from './stableKit';

export {
  entryInjectFailed,
  entryInjectProps,
  kitFromBarProps,
  resolveSlotInject,
  snapshotHookFor,
  standardHookPropName,
  translatorFor,
  useStableKit,
  type InjectBound,
  type SnapshotSelectorHook,
  type Translator,
};

const EMPTY_ENTRIES: readonly unknown[] = [];

/** 槽位订阅回调（useSlotEntries / useSlotDeclaration 共用）。 */
export function useSlotSubscribe(slots: SlotsService | undefined, key: string): (fn: () => void) => () => void {
  return useCallback(
    (fn: () => void) => {
      if (typeof slots?.subscribe !== 'function') return () => {};
      try {
        return slots.subscribe(key, fn) ?? (() => {});
      } catch {
        return () => {};
      }
    },
    [slots, key],
  );
}

/** 槽位条目快照：entries 引用在变更之间稳定（官方契约），直接作 uSES 源。 */
export function useSlotEntries(key: string): readonly unknown[] {
  // 通过 useService 响应式读取 slots：即使 slots 晚于组件挂载到达，
  // React.memo 隔离的座位组件也能立刻订阅并生效。
  const slots = useService('slots');
  const subscribe = useSlotSubscribe(slots, key);
  const getSnapshot = useCallback(() => {
    if (typeof slots?.entries !== 'function') return EMPTY_ENTRIES;
    try {
      return slots.entries(key) ?? EMPTY_ENTRIES;
    } catch {
      // 槽位键未声明（如 web 0.1.x 没有 model.label 子槽位）按无条目处理。
      return EMPTY_ENTRIES;
    }
  }, [slots, key]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * React 可作为元素类型使用的「组件包装」符号（memo / forwardRef / lazy）。
 * 只认这三类，不做「任意 symbol `$$typeof`」放行——element / context / 伪造
 * 对象都不是可渲染组件类型：放行后 React 会在为子元素创建 Fiber 时抛 #130，
 * 而该错误发生在 EntryBoundary 自身的工作单元内（边界只捕获后代错误），会
 * 冒泡到宿主的 SlotErrorBoundary 并废黜 conversation.composer.bar（接管整体
 * 退回官方输入框）。收紧后这类坏条目回到静默跳过，与 v0.3.5 行为一致。
 */
const RENDERABLE_OBJECT_TYPES: readonly symbol[] = [
  Symbol.for('react.memo'),
  Symbol.for('react.forward_ref'),
  Symbol.for('react.lazy'),
];

/**
 * 槽位声明态（官方 SlotCore 检视面可区分的三种事实）：
 * - `declared`：槽位键已声明（entries 返回数组，哪怕为空 = 已声明无占用者）；
 * - `undeclared`：槽位键未声明（entries 抛错）——旧宿主没有该子槽位；
 * - `unknown`：检视面本身缺席（更老的宿主没有 entries 方法）或读值异常。
 *
 * 与 `useSlotEntries`（无条目一律归一成空数组）分开：permission/plan 这类
 * **新槽位**要求「已声明但无人占用 → 按官方留空」，而「宿主未声明 → 回退
 * 自绘控件」，两者不能混。getSnapshot 返回字符串常量，快照身份按值稳定。
 */
export type SlotDeclaration = 'declared' | 'undeclared' | 'unknown';

export function useSlotDeclaration(key: string): SlotDeclaration {
  const slots = useService('slots');
  const subscribe = useSlotSubscribe(slots, key);
  const getSnapshot = useCallback((): SlotDeclaration => {
    if (!slots || typeof slots.entries !== 'function') return 'unknown';
    try {
      slots.entries(key);
      return 'declared';
    } catch {
      return 'undeclared';
    }
  }, [slots, key]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 组件位是否为 React 可渲染类型（函数组件 / memo / forwardRef / lazy 包装）。 */
export function isRenderableComponent(value: unknown): boolean {
  if (typeof value === 'function') return true;
  if (value === null || typeof value !== 'object') return false;
  const type = (value as { $$typeof?: unknown }).$$typeof;
  return typeof type === 'symbol' && RENDERABLE_OBJECT_TYPES.includes(type);
}

/** single 槽位赢家 = entries 首个带组件的条目（register 即按优先级排序）。 */
export function firstComponentEntry(entries: readonly unknown[]): SlotEntryLike | null {
  for (const candidate of entries) {
    const record = candidate as SlotEntryLike | null | undefined;
    if (record && typeof record === 'object' && isRenderableComponent(record.component)) return record;
  }
  return null;
}

/**
 * 列表槽位行合成：复刻官方 renderer 的 list 分支——
 * entries 已由 SlotCore 按（priority↑, order↑）排序，带非空 id 时同 id 首个占位
 * （去重），不带 id 的条目各自保留不被 `undefined` 误合并；剩余行再按 order
 * 升序稳定排序（官方 `[...rows].sort(a.order - b.order)`）。
 */
export function listRows(entries: readonly unknown[]): SlotEntryLike[] {
  const seenIds = new Set<unknown>();
  const rows: SlotEntryLike[] = [];
  for (const candidate of entries) {
    const record = candidate as (SlotEntryLike & { options?: { id?: unknown } }) | null | undefined;
    if (!record || typeof record !== 'object' || !isRenderableComponent(record.component)) continue;
    const id = record.options?.id;
    if (id !== undefined) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    rows.push(record);
  }
  rows.sort((a, b) => orderOf(a) - orderOf(b));
  return rows;
}

function orderOf(entry: SlotEntryLike): number {
  const options = (entry as { options?: { order?: number } }).options;
  return options?.order ?? 0;
}

/** 条目 options.id（React key 用；官方 renderer 同轴）。 */
export function entryId(entry: SlotEntryLike, index: number): string {
  const options = (entry as { options?: { id?: string } }).options;
  return options?.id ?? `#${index}`;
}

/**
 * 单条目渲染（座位镜像与单值座共用）：官方 SessionEntry → renderEntry 的
 * props 展开式 `{...standard(kit), sessionId, ...entryInjectProps, ...t,
 * ...ownerProps}`——owner props 最后展开（如模型座的 `locked` 不被 kit 覆盖）。
 * 逐条目 EntryBoundary 隔离：单个条目崩溃只丢本座位，换会话或换条目时自动复位。
 */
export function renderSlotEntry(
  entry: SlotEntryLike,
  key: string | undefined,
  options: {
    sessionId?: string | undefined;
    standard?: Record<string, unknown> | undefined;
    /** 官方 renderSlot 第二参数的 owner props（如模型座 { locked }）。 */
    ownerProps?: Record<string, unknown> | undefined;
    /** 条目崩溃时的兜底渲染（单值座让位用：回退自绘控件；缺省 null）。 */
    fallback?: React.ReactNode;
    /** EntryBoundary 复位键（缺省使用 sessionId）。 */
    resetKey?: unknown;
    /** 已提前解析的 inject 结果（避免先判 failed 再取 props 的二次求值）。 */
    resolvedInject?: InjectBound | undefined;
    /** 已提前解析的词典函数（缺省按 entry.locale 现绑）。 */
    translator?: Translator | null | undefined;
    /** 条目崩溃回调（透传给 EntryBoundary）。 */
    onError?: ((error: unknown) => void) | undefined;
  },
): JSX.Element {
  const { sessionId, standard, ownerProps, fallback, resetKey, resolvedInject, translator, onError } = options;
  const Comp = entry.component as React.ComponentType<Record<string, unknown>>;
  // 条目词典的 t（官方 localeSeat 同款）；无 locale 或绑定失败 → 不下发，
  // 组件按各自回退（如 enhancer 回退内置中文词典）。
  let t: unknown;
  if (translator !== undefined) {
    t = translator ?? undefined;
  } else {
    try {
      t = translatorFor(entry) ?? undefined;
    } catch {
      t = undefined;
    }
  }
  let injected: Record<string, unknown> | null = null;
  if (resolvedInject !== undefined) {
    injected = resolvedInject.props;
  } else if (sessionId !== undefined) {
    try {
      injected = entryInjectProps(entry, sessionId);
    } catch (error) {
      diagError('slot.seat.inject', error);
    }
  }
  return createElement(
    EntryBoundary,
    {
      ...(key !== undefined ? { key } : {}),
      fallback,
      resetKey: resetKey !== undefined ? resetKey : sessionId,
      entry,
      ...(onError ? { onError } : {}),
    },
    createElement(Comp, {
      ...(standard ?? {}),
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(injected ?? {}),
      ...(t !== undefined ? { t } : {}),
      ...(ownerProps ?? {}),
    }),
  );
}

/**
 * 官方 `renderSlot(key, ownerProps, opts)` 的子座渲染等价（**只**给官方组件
 * 自己声明的子槽用：模型座的 `conversation.input.model.label` / `.options`）。
 */
export function renderChildSlot(
  kind: 'single-inline' | 'list',
  entries: readonly unknown[],
  ownerProps: Record<string, unknown>,
  options: { fallback?: React.ReactNode } | undefined,
  ctx: { sessionId: string; standard: Record<string, unknown> | undefined },
): React.ReactNode {
  const { sessionId, standard } = ctx;
  if (kind === 'single-inline') {
    const entry = firstComponentEntry(entries);
    if (entry === null) return options?.fallback ?? null;
    const resolvedInject = resolveSlotInject(entry, sessionId);
    if (resolvedInject?.failed) return options?.fallback ?? null;
    return renderSlotEntry(entry, `child:${entryId(entry, 0)}`, {
      sessionId,
      standard,
      ownerProps,
      resolvedInject,
    });
  }
  const rows = listRows(entries);
  if (rows.length === 0) return options?.fallback ?? null;
  return rows.map((entry, index) =>
    renderSlotEntry(entry, `child:${entryId(entry, index)}`, { sessionId, standard, ownerProps }),
  );
}

/**
 * 条目崩溃只丢本座位，不连坐 Codinput 的 bar 条目（被废黜 = 输入面消失）。
 * 切换会话（`resetKey` 变化）或条目实例替换（`entry` 变化）时自动复位，
 * 避免一次瞬态异常把座位永久锁死在 fallback。
 */
export class EntryBoundary extends Component<
  { children?: React.ReactNode; fallback?: React.ReactNode; resetKey?: unknown; entry?: unknown; onError?: (error: unknown) => void },
  { failed: boolean; lastResetKey: unknown; lastEntry: unknown }
> {
  override state = { failed: false, lastResetKey: this.props.resetKey, lastEntry: this.props.entry };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: { resetKey?: unknown; entry?: unknown },
    state: { failed: boolean; lastResetKey: unknown; lastEntry: unknown },
  ): { failed?: boolean; lastResetKey: unknown; lastEntry: unknown } | null {
    if (Object.is(props.resetKey, state.lastResetKey) && Object.is(props.entry, state.lastEntry)) {
      return null;
    }
    return {
      ...(state.failed ? { failed: false } : {}),
      lastResetKey: props.resetKey,
      lastEntry: props.entry,
    };
  }

  override componentDidCatch(error: unknown): void {
    diagError('slot.entry', error);
    this.props.onError?.(error);
  }

  override render(): React.ReactNode {
    return this.state.failed ? this.props.fallback ?? null : this.props.children;
  }
}
