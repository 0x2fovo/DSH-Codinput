/**
 * 草稿附件轨：复刻官方 `dsh-client-ui-attachment` 的展示（ComposerAttachments +
 * AttachmentRail + FileCard）。
 *
 * - 图片附件 → 64×64 圆角缩略图（`object-fit:cover`，`previewUrl` 由宿主给出），
 *   悬停（或触摸设备常显）出右上角圆形移除钮；
 * - 其它文件 → 240×64 文件卡：类型 glyph（28px，官方 28×28 viewBox 的文件图形）
 *   + 文件名（14/500）+ 元信息（扩展名 + 体积；上传中显示「上传中…」、失败显示
 *   「上传失败」并整卡可点重试、红色描边）；
 * - 上传中出 2px 进度条（有 loaded/total 时按比例，否则走官方同款往返动画）；
 * - 轨道横向溢出时两端出圆形翻页箭头（滚动条隐藏，滚轮横向平移）。
 *
 * 取值逐条对齐官方 CSS（FileCard.module.css / ComposerAttachments.module.css），
 * 类名换成 dci- 前缀；官方 glyph 路径逐字取自 primitives（MIT，见 LICENSE 归属段）。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ConversationFace, DraftAttachmentId, InputState } from '../host-types';
import { fileExtension, fileSizeText } from '../attachments';
import { FileGlyph } from '../icons';
import { stash, useService } from '../services';
import { useSnapshot } from './useSnapshot';
import { t } from '../i18n';

/** 上传状态（宿主 fileUploads 投影；缺席按 ready 处理）。 */
interface UploadLike {
  status?: string;
  loaded?: number;
  total?: number;
}

export interface AttachmentRailProps {
  state: InputState | undefined;
  sessionId: string | undefined;
  onRemove(id: DraftAttachmentId): void;
}

function renderUploadProgress(percent: number | null): JSX.Element {
  return (
    <span
      className="dci-attach-progress"
      role="progressbar"
      aria-label={t('attach.uploading')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      data-determinate={percent !== null || undefined}
    >
      <span
        className="dci-attach-progressBar"
        style={percent !== null ? { width: `${percent}%` } : undefined}
      />
    </span>
  );
}

export function AttachmentRail(props: AttachmentRailProps): JSX.Element | null {
  const { state, sessionId, onRemove } = props;
  const conversation = useService('conversation') as ConversationFace | undefined;
  const uploads = useSnapshot(conversation?.fileUploads) as Record<string, UploadLike> | undefined;
  const railRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  // 原图预览（官方 ComposerAttachments 同款：缩略图点击 → lightbox）。
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);

  const attachmentIds = state?.attachmentIds;
  const attachments = useMemo(() => {
    if (!attachmentIds || attachmentIds.length === 0 || typeof conversation?.resolveDraftAttachments !== 'function') {
      return [];
    }
    try {
      return conversation.resolveDraftAttachments(attachmentIds) ?? [];
    } catch {
      return [];
    }
  }, [attachmentIds, conversation]);

  const attachmentKey = attachments.map((att) => att.id).join('\0');

  // 溢出翻页箭头：滚动几何 + 尺寸/子节点变化重算。
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return undefined;
    const sync = (): void => {
      const maxScroll = rail.scrollWidth - rail.clientWidth;
      const next = { left: rail.scrollLeft > 1, right: maxScroll > 1 && rail.scrollLeft < maxScroll - 1 };
      setOverflow((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    sync();
    rail.addEventListener('scroll', sync, { passive: true });
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    resizeObserver?.observe(rail);
    const mutationObserver = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
    mutationObserver?.observe(rail, { childList: true });
    // 纵向滚轮横向平移（官方同名行为：独占消费，非 passive）。
    const onWheel = (event: WheelEvent): void => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      rail.scrollLeft += event.deltaY;
    };
    rail.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      rail.removeEventListener('scroll', sync);
      rail.removeEventListener('wheel', onWheel);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [attachmentKey]);

  if (attachments.length === 0) return null;

  const page = (dir: -1 | 1): void => {
    railRef.current?.scrollBy({ left: dir * Math.max(120, (railRef.current?.clientWidth ?? 240) * 0.8), behavior: 'smooth' });
  };

  return (
    <div className="dci-attach-root">
      <div className="dci-attach-rail" ref={railRef} role="group" aria-label={t('attach.group')}>
        {attachments.map((att) => {
          const upload = uploads?.[att.id];
          const status = upload?.status ?? 'ready';
          const isImage = att.kind === 'image' || att.file.type.startsWith('image/');
          const percent =
            status === 'uploading' && typeof upload?.total === 'number' && Number.isFinite(upload.total) && upload.total > 0
              ? Math.min(100, Math.max(0, Math.round(((upload.loaded ?? 0) / upload.total) * 100)))
              : null;
          if (isImage) {
            return (
              <div className="dci-attach-item" key={att.id}>
                <button
                  type="button"
                  className="dci-attach-thumb"
                  data-previewable={att.previewUrl ? 'true' : undefined}
                  title={t('image.openOriginal')}
                  aria-label={t('image.openOriginalLabel', { name: att.file.name })}
                  onClick={() => {
                    if (att.previewUrl) setPreview({ url: att.previewUrl, name: att.file.name });
                  }}
                >
                  {att.previewUrl ? <img src={att.previewUrl} alt={att.file.name} /> : <FileGlyph size={28} />}
                </button>
                <button
                  type="button"
                  className="dci-attach-remove"
                  aria-label={t('attach.remove', { name: att.file.name })}
                  onClick={() => onRemove(att.id)}
                >
                  <RemoveGlyph />
                </button>
                {status === 'uploading' ? renderUploadProgress(percent) : null}
              </div>
            );
          }
          const failed = status === 'error';
          const meta =
            status === 'uploading'
              ? t('attach.uploading')
              : failed
                ? t('attach.failed')
                : [fileExtension(att.file.name).toUpperCase().slice(0, 8), fileSizeText(att.file.size)]
                    .filter((part) => part !== '')
                    .join(' ');
          const body = (
            <>
              <span className="dci-attach-name">{att.file.name}</span>
              <span className={failed ? 'dci-attach-meta dci-attach-metaFailed' : 'dci-attach-meta'}>{meta}</span>
            </>
          );
          return (
            <div className={failed ? 'dci-attach-card dci-attach-cardFailed' : 'dci-attach-card'} key={att.id} title={att.file.name}>
              <span className="dci-attach-icon" aria-hidden="true">
                {status === 'uploading' ? <span className="dci-attach-spinner" /> : <FileGlyph size={28} />}
              </span>
              {failed ? (
                <button
                  type="button"
                  className="dci-attach-body"
                  aria-label={t('attach.retry')}
                  onClick={() => retryUpload(sessionId, att.id)}
                >
                  {body}
                </button>
              ) : (
                <span className="dci-attach-body">
                  {body}
                </span>
              )}
              <button
                type="button"
                className={failed ? 'dci-attach-removeInline dci-attach-cardFailedRemove' : 'dci-attach-removeInline'}
                aria-label={t('attach.remove', { name: att.file.name })}
                onClick={() => onRemove(att.id)}
              >
                <RemoveGlyph />
              </button>
              {status === 'uploading' ? renderUploadProgress(percent) : null}
            </div>
          );
        })}
      </div>
      {overflow.left ? (
        <button type="button" className="dci-attach-arrow dci-attach-arrowLeft" aria-label={t('attach.scrollLeft')} onClick={() => page(-1)}>
          <ArrowGlyph dir="left" />
        </button>
      ) : null}
      {overflow.right ? (
        <button type="button" className="dci-attach-arrow dci-attach-arrowRight" aria-label={t('attach.scrollRight')} onClick={() => page(1)}>
          <ArrowGlyph dir="right" />
        </button>
      ) : null}
      {preview ? (
        <ImageLightbox
          src={preview.url}
          alt={preview.name}
          labels={{ dialog: t('image.preview'), close: t('image.closePreview') }}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}

function retryUpload(sessionId: string | undefined, id: DraftAttachmentId): void {
  const conversation = stash.conversation as ConversationFace | undefined;
  if (!sessionId || typeof conversation?.retryFileUpload !== 'function') return;
  try {
    conversation.retryFileUpload(sessionId, id);
  } catch {
    /* 通道缺席：静默（附件仍在草稿里） */
  }
}

/** 移除钮的 ×（官方为 fill 路径，16 视框内 18px 圆钮）。 */
function RemoveGlyph(): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d="M1.6 1.6L8.4 8.4M8.4 1.6L1.6 8.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 翻页箭头（细 chevron，随方向旋转）。 */
function ArrowGlyph({ dir }: { dir: 'left' | 'right' }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" style={dir === 'left' ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M5.5 3.5L9 7L5.5 10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
