/**
 * 附件入草稿的共用链路：工具行的文件选择、卡片内粘贴、拖文件进卡片三条路径
 * 都走这里，语义与失败处理完全一致（官方公开面：createDrafts + addAttachments，
 * 失败时释放草稿附件，不留悬挂）。
 */

import type { ComposerAttachment, ConversationFace, InputActions } from './host-types';
import { stash } from './services';
import { t } from './i18n';
import { errorMessage } from './util';

/**
 * 把文件加入草稿附件。
 * @returns 是否成功入草稿（false = 没有会话/通道、空文件、或宿主拒绝）。
 */
export function addFilesToDraft(
  sessionId: string | undefined,
  actions: InputActions | undefined,
  files: FileList | readonly File[] | null | undefined,
  onNotify?: (level: 'info' | 'error', text: string) => void,
): boolean {
  const list = files ? Array.from(files) : [];
  if (!sessionId || !actions || list.length === 0) return false;
  const conversation = stash.conversation as ConversationFace | undefined;
  if (!conversation) {
    onNotify?.('error', t('attach.channelUnavailable'));
    return false;
  }
  let drafts: readonly ComposerAttachment[] = [];
  try {
    drafts = conversation.createDrafts(sessionId, list);
    if (drafts.length === 0) return false;
    const added = actions.addAttachments(drafts.map((d) => d.id));
    if (!added) conversation.releaseDraftAttachments(drafts);
    return added;
  } catch (error) {
    if (drafts.length > 0) {
      try {
        conversation.releaseDraftAttachments(drafts);
      } catch {
        /* 释放兜底失败静默 */
      }
    }
    onNotify?.('error', errorMessage(error));
    return false;
  }
}

/**
 * 把接管面绑定为会话的文件拾取器（官方 bindFilePicker 契约：官方 InputBar
 * 挂载时绑自己、卸载解绑；slash「添加 · 文件」行的 available =
 * shell.canPickFiles——不绑则接管期间该行消失）。available 恒 true（接管
 * 面挂载期间才绑着），open 打开原生文件对话框、选定即入草稿；取消或解绑时
 * 及时移除隐藏 `<input>`，不在 document.body 残留 DOM。
 * @returns 解绑函数；shell 不可达或宿主无 bindFilePicker 时 undefined。
 */
export function bindSessionFilePicker(sessionId: string): (() => void) | undefined {
  let picker: HTMLInputElement | null = null;
  const removePicker = (target?: HTMLInputElement): void => {
    const el = target ?? picker;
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
        const input = document.createElement('input');
        picker = input;
        input.type = 'file';
        input.multiple = true;
        input.style.display = 'none';
        input.addEventListener('change', () => {
          const files = input.files ? Array.from(input.files) : [];
          removePicker(input);
          try {
            const currentShell = stash.conversation?.input.shell(sessionId);
            const notify =
              typeof currentShell?.notify === 'function'
                ? (level: 'info' | 'error', text: string) => currentShell.notify(level, text)
                : typeof shell.notify === 'function'
                  ? (level: 'info' | 'error', text: string) => shell.notify!(level, text)
                  : undefined;
            addFilesToDraft(sessionId, currentShell ?? undefined, files, notify);
          } catch {
            /* 会话面瞬时不可用：静默 */
          }
        });
        input.addEventListener('cancel', () => removePicker(input));
        document.body.appendChild(input);
        input.click();
      },
    });
    return () => {
      removePicker();
      try {
        unbind?.();
      } catch {
        /* 卸载兜底静默 */
      }
    };
  } catch {
    removePicker();
    return undefined;
  }
}

/** 拖拽中是否带着文件（dragover 阶段 dataTransfer.files 还是空的，只有 types 可读）。 */
export function dragHasFiles(dataTransfer: DataTransfer | null): boolean {
  return dataTransfer !== null && dataTransfer.types.includes('Files');
}

/** 官方 fileExtension：取 basename 最后一个点之后的部分。 */
export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1);
}

/** 官方 fileSizeText 逐值复刻。 */
export function fileSizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)}KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)}GB`;
}
