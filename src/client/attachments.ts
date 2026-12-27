import type { ComposerAttachment, ConversationFace, InputActions } from './host-types';
import { t } from './i18n';
import { stash } from './services';
import { errorMessage } from './util';

export function addFilesToDraft(
  sessionId: string | undefined,
  actions: InputActions | undefined,
  files: FileList | readonly File[] | null | undefined,
  onNotify?: (level: 'info' | 'error', text: string) => void,
): boolean {
  const list = files ? Array.from(files) : [];
  if (!sessionId || !actions || list.length === 0) return false;
  const conv = stash.conversation as ConversationFace | undefined;
  if (!conv) { onNotify?.('error', t('attach.channelUnavailable')); return false; }
  let drafts: readonly ComposerAttachment[] = [];
  try {
    const snap = stash.sessions?.binding(sessionId)?.session?.getSnapshot?.();
    const uploadImages = (snap?.subagent ?? null) === null;
    drafts = conv.createDrafts(sessionId, list, uploadImages);
    if (drafts.length === 0) return false;
    const added = actions.addAttachments(drafts.map((d) => d.id));
    if (!added) conv.releaseDraftAttachments(drafts);
    return added;
  } catch (error) {
    if (drafts.length > 0) { try { conv.releaseDraftAttachments(drafts); } catch { /* noop */ } }
    onNotify?.('error', errorMessage(error));
    return false;
  }
}

export function bindSessionFilePicker(sessionId: string): (() => void) | undefined {
  let picker: HTMLInputElement | null = null;
  const removePicker = (el = picker): void => {
    if (!el) return;
    el.remove();
    if (picker === el) picker = null;
  };
  try {
    const shell = stash.conversation?.input.shell(sessionId) as
      | (Record<string, unknown> & {
          bindFilePicker?: (p: { available(): boolean; open(): void }) => () => void;
          notify?: (level: 'info' | 'error', text: string) => void;
        })
      | undefined;
    if (typeof shell?.bindFilePicker !== 'function') return undefined;
    const unbind = shell.bindFilePicker({
      available: () => true,
      open: () => {
        removePicker();
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
        input.style.display = 'none';
        picker = input;
        input.addEventListener('change', () => {
          const files = input.files ? Array.from(input.files) : [];
          removePicker(input);
          try {
            const cur = stash.conversation?.input.shell(sessionId);
            const notifyTarget = typeof cur?.notify === 'function' ? cur : typeof shell.notify === 'function' ? shell : null;
            addFilesToDraft(sessionId, cur ?? undefined, files, notifyTarget ? (l, msg) => notifyTarget.notify!(l, msg) : undefined);
          } catch { /* noop */ }
        });
        input.addEventListener('cancel', () => removePicker(input));
        document.body.appendChild(input);
        input.click();
      },
    });
    return () => { removePicker(); try { unbind?.(); } catch { /* noop */ } };
  } catch {
    removePicker();
    return undefined;
  }
}

export const dragHasFiles = (dt: DataTransfer | null): boolean => dt !== null && dt.types.includes('Files');

export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1);
}

export function fileSizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  let val = bytes / 1024;
  for (const unit of ['KB', 'MB'] as const) {
    if (val < 1024) return `${val < 10 ? val.toFixed(1) : Math.round(val)}${unit}`;
    val /= 1024;
  }
  return `${val < 10 ? val.toFixed(1) : Math.round(val)}GB`;
}
