/**
 * 样式：dci- 前缀，注入一次（各域规则已拆入 `src/client/styles/*`）。
 * 保留 `.dci-overlay-anchor` 与自适应宿主规则在本文件内以满足契约检查。
 */

import { composerStyles } from './styles/composer';
import { floatStyles } from './styles/float';
import { legacyStyles } from './styles/legacy';
import { menuStyles } from './styles/menu';
import { settingsStyles } from './styles/settings';
import { statsStyles } from './styles/stats';
import { userMessageStyles } from './styles/user-message';
import { markdownStyles } from './markdown';
import { heavyMarkdownStyles } from './markdown/heavy';

const STYLE_ID = 'dsh-codinput-styles';

export const CSS = `
/* 官方 InputBar overlayAnchor 同构：覆盖 conversation.input.overlay 座位的零高绝对定位条。 */
.dci-overlay-anchor { position: absolute; inset: 0 0 auto; height: 0; }
/* float / side 形态：官方 overlay 座位锚点改为固定自适应宿主（见 overlay-host.ts）。 */
.dci-overlay-anchor[data-adaptive] { position: fixed; inset: auto; left: 0; top: 0; z-index: 950;
  width: 0; height: 0; visibility: hidden; }
.dci-overlay-anchor[data-adaptive][data-mode="dd"] > [data-dci-overlay-dd] {
  max-height: var(--dci-overlay-maxh, 400px) !important;
}
` +
  composerStyles +
  floatStyles +
  menuStyles +
  settingsStyles +
  statsStyles +
  userMessageStyles +
  legacyStyles +
  markdownStyles +
  heavyMarkdownStyles;

export function injectStyles(): () => void {
  if (typeof document === 'undefined' || !document.head) return () => {};
  let tag = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  // 已有本插件样式（宿主热替换/原地更新插件后重 apply）时按内容原位刷新：
  // 旧 <style> 还挂着会让新版新增的类（如 dci-umsg-*）永远注入不进去。
  if (tag) {
    if (tag.textContent !== CSS) tag.textContent = CSS;
  } else {
    tag = document.createElement('style');
    tag.id = STYLE_ID;
    tag.textContent = CSS;
    document.head.appendChild(tag);
  }
  const owned = tag;
  return () => {
    if (owned.isConnected && document.getElementById(STYLE_ID) === owned) {
      owned.remove();
    }
  };
}
