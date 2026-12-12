/**
 * 剪贴板写入叶子模块：独立于 `index.ts` 与 `code.ts`，避免代码块扩展反向依赖 barrel 入口。
 */

/** 剪贴板写入（含旧 API 兜底；保留官方复制钮同款实现）。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    let area: HTMLTextAreaElement | null = null;
    try {
      area = document.createElement('textarea');
      area.value = text;
      area.readOnly = true;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      area.style.pointerEvents = 'none';
      document.body.appendChild(area);
      area.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area?.remove();
    }
  }
}
