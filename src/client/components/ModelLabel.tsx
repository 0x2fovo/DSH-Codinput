/** 模型名标签镜像：`conversation.input.model.label` 子槽位（无条目或异常回退纯名）。 */
import { useMemo } from 'react';
import { firstComponentEntry, renderSlotEntry, translatorFor, useSlotEntries } from './slotEntry';

export type ModelLabelPlacement = 'trigger' | 'menu' | 'option';

export interface ModelLabelProps {
  provider: { id: string; name: string };
  model: { id: string; name: string };
  placement: ModelLabelPlacement;
  selected: boolean;
  fallback: string;
}

export function ModelLabel({ provider, model, placement, selected, fallback }: ModelLabelProps): JSX.Element {
  const entries = useSlotEntries('conversation.input.model.label');
  const entry = useMemo(() => firstComponentEntry(entries), [entries]);
  const translator = useMemo(() => (entry?.locale ? translatorFor(entry) : null), [entry]);
  return (
    <span data-provider-id={provider.id} data-model-id={model.id}>
      {entry && translator
        ? renderSlotEntry(entry, undefined, {
            resetKey: `${provider.id}:${model.id}`, fallback, translator,
            ownerProps: { provider, model, placement, selected },
          })
        : fallback}
    </span>
  );
}
