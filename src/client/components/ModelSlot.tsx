/** 模型座镜像：`conversation.input.model`（single），合成 `.label`/`.teamIcon`/`.options`/`.pane` 子座 renderSlot。 */
import { memo, useCallback, type ReactNode } from 'react';
import type { SlotEntryLike } from '../host-types';
import { entryId, firstComponentEntry, renderChildSlot, renderSlotEntry, resolveSlotInject, useSlotEntries } from './slotEntry';

const MODEL_SLOT = 'conversation.input.model';
const LABEL_SLOT = 'conversation.input.model.label';
const TEAM_ICON_SLOT = 'conversation.input.model.teamIcon';
const OPTIONS_SLOT = 'conversation.input.model.options';
const PANE_SLOT = 'conversation.input.model.pane';

export interface ModelSlotProps {
  sessionId: string | undefined;
  standard: Record<string, unknown> | undefined;
  locked: boolean;
  fallback: ReactNode;
}

function useModelChildSlotRenderer(sessionId: string | undefined, standard: Record<string, unknown> | undefined) {
  const labelEntries = useSlotEntries(LABEL_SLOT);
  const teamIconEntries = useSlotEntries(TEAM_ICON_SLOT);
  const optionEntries = useSlotEntries(OPTIONS_SLOT);
  const paneEntries = useSlotEntries(PANE_SLOT);
  return useCallback(
    (key: string, owner: Record<string, unknown>, options?: { fallback?: ReactNode; entryKey?: string }): ReactNode => {
      if (sessionId === undefined) return options?.fallback ?? null;
      const ctx = { sessionId, standard };
      if (key === LABEL_SLOT) return renderChildSlot('single-inline', labelEntries, owner, options, ctx);
      if (key === TEAM_ICON_SLOT) return renderChildSlot('single-inline', teamIconEntries, owner, options, ctx);
      if (key === OPTIONS_SLOT) return renderChildSlot('list', optionEntries, owner, options, ctx);
      if (key === PANE_SLOT) return renderChildSlot('keyed', paneEntries, owner, options, ctx);
      return options?.fallback ?? null;
    },
    [labelEntries, teamIconEntries, optionEntries, paneEntries, sessionId, standard],
  );
}

export function useModelSeatOccupant(): SlotEntryLike | null {
  const entries = useSlotEntries(MODEL_SLOT);
  return firstComponentEntry(entries);
}

export const ModelSlot = memo(function ModelSlot({ sessionId, standard, locked, fallback }: ModelSlotProps): JSX.Element {
  const occupant = useModelSeatOccupant();
  const renderSlot = useModelChildSlotRenderer(sessionId, standard);
  if (sessionId === undefined || occupant === null) return <>{fallback}</>;
  const resolvedInject = resolveSlotInject(occupant, sessionId);
  if (resolvedInject?.failed) return <>{fallback}</>;
  return renderSlotEntry(occupant, `model:${entryId(occupant, 0)}`, {
    sessionId, standard, ownerProps: { locked, renderSlot }, fallback, resolvedInject,
  });
});
