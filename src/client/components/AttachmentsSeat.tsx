/** 附件座位镜像：`conversation.input.attachments`（single），缺失/异常时回退自绘 AttachmentRail。 */
import { useCallback, useMemo } from 'react';
import type { ConversationFace, DraftAttachmentId, InputActions, InputState, UseProjection } from '../host-types';
import { addFilesToDraft, fileSizeText } from '../attachments';
import { t } from '../i18n';
import { useService } from '../services';
import { AttachmentRail } from './AttachmentRail';
import { InputSingleSlot } from './InputSlotSeat';
import { entryInjectFailed, firstComponentEntry, useSlotEntries } from './slotEntry';
import { useSnapshot } from './useSnapshot';

const ATTACHMENTS_SLOT = 'conversation.input.attachments';
const EMPTY_IDS: readonly DraftAttachmentId[] = [];

export interface UploadLike { readonly status?: string; readonly loaded?: number; readonly total?: number; readonly reason?: string }
interface ImageLimitsLike { readonly maxImagesPerMessage?: number; readonly maxImageBytes?: number }

export function useOfficialAttachmentsActive(sessionId: string | undefined): boolean {
  const entries = useSlotEntries(ATTACHMENTS_SLOT);
  if (sessionId === undefined) return false;
  const occupant = firstComponentEntry(entries);
  return occupant !== null && !entryInjectFailed(occupant, sessionId);
}

export interface AttachmentsSeatProps {
  sessionId: string | undefined; state: InputState | undefined; actions: InputActions | undefined;
  standard: Record<string, unknown> | undefined; useProjection: UseProjection | undefined;
  disabled?: boolean; machineBusy?: boolean; onNotify?: (level: 'info' | 'error', text: string) => void;
}

function AttachmentsSeatCore(
  props: Omit<AttachmentsSeatProps, 'useProjection'> & { imageLimits: ImageLimitsLike | undefined },
): JSX.Element | null {
  const { sessionId, state, actions, standard, imageLimits, disabled, machineBusy, onNotify } = props;
  const conversation = useService('conversation') as ConversationFace | undefined;
  const uploads = useSnapshot(conversation?.fileUploads) as Record<string, UploadLike> | undefined;

  const attachments = useMemo(() => {
    const ids = state?.attachmentIds ?? EMPTY_IDS;
    if (ids.length === 0 || typeof conversation?.resolveDraftAttachments !== 'function') return [];
    try { return conversation.resolveDraftAttachments(ids); } catch { return []; }
  }, [state?.attachmentIds, conversation]);

  const onRemove = useCallback((id: DraftAttachmentId): void => {
    actions?.removeAttachment(id);
    try { conversation?.releaseDraftAttachment(id); } catch { /* ignore */ }
  }, [actions, conversation]);

  const canAcceptDrop = sessionId !== undefined && disabled !== true && machineBusy !== true;
  const ownerProps = useMemo<Record<string, unknown>>(() => ({
    attachments, canAcceptDrop,
    onAddFiles: (files: readonly File[]) => addFilesToDraft(sessionId, actions, files, onNotify),
    onRemoveAttachment: onRemove,
    uploads: uploads ?? {},
    onRetryFile: (id: DraftAttachmentId) => {
      try { if (sessionId !== undefined) conversation?.retryFileUpload?.(sessionId, id); } catch { /* ignore */ }
    },
    uploadFailureText: (): string => t('attach.failed'),
    ...(typeof imageLimits?.maxImagesPerMessage === 'number' && typeof imageLimits.maxImageBytes === 'number'
      ? { dropLimits: { count: imageLimits.maxImagesPerMessage, size: fileSizeText(imageLimits.maxImageBytes) } }
      : {}),
  }), [attachments, canAcceptDrop, sessionId, actions, onNotify, onRemove, uploads, conversation, imageLimits]);

  const fallback = useMemo(() => <AttachmentRail state={state} sessionId={sessionId} onRemove={onRemove} />, [state, sessionId, onRemove]);

  return (
    <InputSingleSlot
      slot={ATTACHMENTS_SLOT} sessionId={sessionId} standard={standard}
      ownerProps={ownerProps} fallback={fallback} fallbackOnMissing
    />
  );
}

function AttachmentsSeatWithProjection(props: AttachmentsSeatProps & { useProjection: UseProjection }): JSX.Element | null {
  return <AttachmentsSeatCore {...props} imageLimits={props.useProjection('imageLimits') as ImageLimitsLike | undefined} />;
}

export function AttachmentsSeat(props: AttachmentsSeatProps): JSX.Element | null {
  return typeof props.useProjection === 'function'
    ? <AttachmentsSeatWithProjection {...props} useProjection={props.useProjection} />
    : <AttachmentsSeatCore {...props} imageLimits={undefined} />;
}
