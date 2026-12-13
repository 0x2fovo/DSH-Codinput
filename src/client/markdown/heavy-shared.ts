/** Markdown 共用工具：UTF-8 Base64 编解码、安全语言类名与剪贴板写入。 */
import { escapeHtml } from './sanitize';
export { escapeHtml };

const BASE64_CHUNK = 0x8000;
let sharedEncoder: TextEncoder | null = null;
let sharedDecoder: TextDecoder | null = null;

export function encodeBase64Utf8(text: string): string {
  if (typeof btoa !== 'function' || typeof TextEncoder === 'undefined') return '';
  sharedEncoder ??= new TextEncoder();
  try {
    const bytes = sharedEncoder.encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
    }
    return btoa(binary);
  } catch { return ''; }
}

export function decodeBase64Utf8(encoded: string): string {
  if (!encoded || typeof atob !== 'function' || typeof TextDecoder === 'undefined') return '';
  sharedDecoder ??= new TextDecoder();
  try { return sharedDecoder.decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))); } catch { return ''; }
}

export const safeLanguageClass = (language: string): string =>
  /^[a-z0-9_+#.-]{1,40}$/iu.test(language) ? language.toLowerCase() : '';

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
      area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(area);
      area.select();
      return document.execCommand('copy');
    } catch { return false; } finally { area?.remove(); }
  }
}
