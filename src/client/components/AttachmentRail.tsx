import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fileExtension, fileSizeText } from '../attachments';
import type { ConversationFace, DraftAttachmentId, InputState } from '../host-types';
import { t } from '../i18n';
import { FileGlyph } from '../icons';
import { stash, useService } from '../services';
import { useSnapshot } from './useSnapshot';

interface UploadLike { status?: string; loaded?: number; total?: number; }
export interface AttachmentRailProps {
  state: InputState | undefined;
  sessionId: string | undefined;
  onRemove(id: DraftAttachmentId): void;
}

const RemoveBtn = ({ className, name, onClick }: { className: string; name: string; onClick(): void }): JSX.Element => (
  <button type="button" className={className} aria-label={t('attach.remove', { name })} onClick={onClick}>
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M1.6 1.6L8.4 8.4M8.4 1.6L1.6 8.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  </button>
);

const ScrollArrow = ({ dir, onClick }: { dir: 'left' | 'right'; onClick(): void }): JSX.Element => (
  <button type="button" className={`dci-attach-arrow ${dir === 'left' ? 'dci-attach-arrowLeft' : 'dci-attach-arrowRight'}`} aria-label={t(dir === 'left' ? 'attach.scrollLeft' : 'attach.scrollRight')} onClick={onClick}>
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" style={dir === 'left' ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M5.5 3.5L9 7L5.5 10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </button>
);

const UploadProgress = ({ percent }: { percent: number | null }): JSX.Element => (
  <span className="dci-attach-progress" role="progressbar" aria-label={t('attach.uploading')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} data-determinate={percent !== null || undefined}>
    <span className="dci-attach-progressBar" style={percent !== null ? { width: `${percent}%` } : undefined} />
  </span>
);

export function AttachmentRail({ state, sessionId, onRemove }: AttachmentRailProps): JSX.Element | null {
  const conversation = useService('conversation') as ConversationFace | undefined;
  const uploads = useSnapshot(conversation?.fileUploads) as Record<string, UploadLike> | undefined;
  const railRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);

  const attachmentIds = state?.attachmentIds;
  const attachments = useMemo(() => {
    if (!attachmentIds?.length || typeof conversation?.resolveDraftAttachments !== 'function') return [];
    try { return conversation.resolveDraftAttachments(attachmentIds) ?? []; } catch { return []; }
  }, [attachmentIds, conversation]);

  const attachmentKey = attachments.map((a) => a.id).join('\0');
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return undefined;
    const sync = (): void => {
      const maxScroll = rail.scrollWidth - rail.clientWidth;
      const next = { left: rail.scrollLeft > 1, right: maxScroll > 1 && rail.scrollLeft < maxScroll - 1 };
      setOverflow((p) => (p.left === next.left && p.right === next.right ? p : next));
    };
    const onWheel = (e: WheelEvent): void => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      rail.scrollLeft += e.deltaY;
    };
    sync();
    rail.addEventListener('scroll', sync, { passive: true });
    rail.addEventListener('wheel', onWheel, { passive: false });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    ro?.observe(rail);
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
    mo?.observe(rail, { childList: true });
    return () => { rail.removeEventListener('scroll', sync); rail.removeEventListener('wheel', onWheel); ro?.disconnect(); mo?.disconnect(); };
  }, [attachmentKey]);

  if (attachments.length === 0) return null;
  const page = (dir: -1 | 1): void => {
    railRef.current?.scrollBy({ left: dir * Math.max(120, (railRef.current?.clientWidth ?? 240) * 0.8), behavior: 'smooth' });
  };
  const retry = (id: DraftAttachmentId): void => {
    const conv = stash.conversation as ConversationFace | undefined;
    if (sessionId && typeof conv?.retryFileUpload === 'function') { try { conv.retryFileUpload(sessionId, id); } catch { /* noop */ } }
  };

  return (
    <div className="dci-attach-root">
      <div className="dci-attach-rail" ref={railRef} role="group" aria-label={t('attach.group')}>
        {attachments.map((att) => {
          const upload = uploads?.[att.id];
          const status = upload?.status ?? 'ready';
          const percent = status === 'uploading' && typeof upload?.total === 'number' && Number.isFinite(upload.total) && upload.total > 0
            ? Math.min(100, Math.max(0, Math.round(((upload.loaded ?? 0) / upload.total) * 100)))
            : null;
          if (att.kind === 'image' || att.file.type.startsWith('image/')) {
            return (
              <div className="dci-attach-item" key={att.id}>
                <button
                  type="button" className="dci-attach-thumb" data-previewable={att.previewUrl ? 'true' : undefined}
                  title={t('image.openOriginal')} aria-label={t('image.openOriginalLabel', { name: att.file.name })}
                  onClick={() => att.previewUrl && setPreview({ url: att.previewUrl, name: att.file.name })}
                >
                  {att.previewUrl ? <img src={att.previewUrl} alt={att.file.name} /> : <FileGlyph size={28} />}
                </button>
                <RemoveBtn className="dci-attach-remove" name={att.file.name} onClick={() => onRemove(att.id)} />
                {status === 'uploading' && <UploadProgress percent={percent} />}
              </div>
            );
          }
          const failed = status === 'error';
          const meta = status === 'uploading' ? t('attach.uploading')
            : failed ? t('attach.failed')
              : [fileExtension(att.file.name).toUpperCase().slice(0, 8), fileSizeText(att.file.size)].filter(Boolean).join(' ');
          const body = (
            <>
              <span className="dci-attach-name">{att.file.name}</span>
              <span className={failed ? 'dci-attach-meta dci-attach-metaFailed' : 'dci-attach-meta'}>{meta}</span>
            </>
          );
          return (
            <div className={failed ? 'dci-attach-card dci-attach-cardFailed' : 'dci-attach-card'} key={att.id} title={att.file.name}>
              <span className="dci-attach-icon" aria-hidden="true">{status === 'uploading' ? <span className="dci-attach-spinner" /> : <FileGlyph size={28} />}</span>
              {failed ? <button type="button" className="dci-attach-body" aria-label={t('attach.retry')} onClick={() => retry(att.id)}>{body}</button> : <span className="dci-attach-body">{body}</span>}
              <RemoveBtn className={failed ? 'dci-attach-removeInline dci-attach-cardFailedRemove' : 'dci-attach-removeInline'} name={att.file.name} onClick={() => onRemove(att.id)} />
              {status === 'uploading' && <UploadProgress percent={percent} />}
            </div>
          );
        })}
      </div>
      {overflow.left && <ScrollArrow dir="left" onClick={() => page(-1)} />}
      {overflow.right && <ScrollArrow dir="right" onClick={() => page(1)} />}
      {preview && <ImageLightbox src={preview.url} alt={preview.name} labels={{ dialog: t('image.preview'), close: t('image.closePreview') }} onClose={() => setPreview(null)} />}
    </div>
  );
}
