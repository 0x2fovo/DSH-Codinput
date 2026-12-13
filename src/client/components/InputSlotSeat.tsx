/** 通用座位镜像组件：复刻官方 list 与 single 子槽位渲染（带崩溃与 inject 兜底）。 */
import { memo, useMemo, type ReactNode } from 'react';
import { entryId, firstComponentEntry, listRows, renderSlotEntry, resolveSlotInject, useSlotEntries } from './slotEntry';

export interface InputSlotSeatProps {
  slot: string;
  sessionId: string | undefined;
  standard: Record<string, unknown> | undefined;
}

export const InputSlotSeat = memo(function InputSlotSeat({ slot, sessionId, standard }: InputSlotSeatProps): JSX.Element | null {
  const entries = useSlotEntries(slot);
  const rows = useMemo(() => listRows(entries), [entries]);
  if (sessionId === undefined || rows.length === 0) return null;
  return <>{rows.map((entry, i) => renderSlotEntry(entry, entryId(entry, i), { sessionId, standard }))}</>;
});

export interface InputSingleSlotProps extends InputSlotSeatProps {
  ownerProps?: Record<string, unknown> | undefined;
  fallback?: ReactNode;
  fallbackOnMissing?: boolean;
}

export const InputSingleSlot = memo(function InputSingleSlot(props: InputSingleSlotProps): JSX.Element | null {
  const { slot, sessionId, standard, ownerProps, fallback, fallbackOnMissing } = props;
  const entries = useSlotEntries(slot);
  const occupant = useMemo(() => firstComponentEntry(entries), [entries]);
  if (sessionId === undefined) return null;
  if (occupant === null) return <>{fallbackOnMissing === true ? fallback ?? null : null}</>;
  const resolvedInject = resolveSlotInject(occupant, sessionId);
  if (resolvedInject?.failed) return <>{fallback ?? null}</>;
  return renderSlotEntry(occupant, `single:${entryId(occupant, 0)}`, { sessionId, standard, ownerProps, fallback, resolvedInject });
});
