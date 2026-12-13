/** 底部数据行 `conversation.composer.dock` 完整镜像（保留官方 SlotOutlet 外壳契约）。 */
import { InputSlotSeat } from './InputSlotSeat';

export const COMPOSER_DOCK_SLOT = 'conversation.composer.dock';

export interface ComposerDockSlotProps { sessionId: string | undefined; standard: Record<string, unknown> | undefined }

export function ComposerDockSlot({ sessionId, standard }: ComposerDockSlotProps): JSX.Element | null {
  return (
    <div data-slot={COMPOSER_DOCK_SLOT} style={{ display: 'contents' }}>
      <InputSlotSeat slot={COMPOSER_DOCK_SLOT} sessionId={sessionId} standard={standard} />
    </div>
  );
}
