/**
 * 编辑器键盘裁决：触发菜单拦截、输入法合成守卫、空格 claim、发送/换行快捷键及连按高度锁。
 */

import type { EditorView } from '@codemirror/view';
import type { InputTriggerController } from '../host-types';
import { adjudicateSpace, arbitrateForMenu } from '../triggers';
import { loadPrefs } from '../prefs';
import { matchEvent } from '../hotkey';
import { isDocCommand } from './editor-track';
import type { HeightLockController } from './editor-height-lock';

export function createEditorKeyHandlers(deps: {
  getTriggers: () => InputTriggerController | undefined;
  isComposing: () => boolean;
  flushDraft: () => void;
  flushAndTrack: () => void;
  onSendGesture: () => void;
  heightLock: HeightLockController;
}): {
  onKeydown: (view: EditorView, event: KeyboardEvent) => boolean;
  onKeyup: (view: EditorView, event: KeyboardEvent) => void;
} {
  const { getTriggers, isComposing, flushDraft, flushAndTrack, onSendGesture, heightLock } = deps;

  const onKeydown = (view: EditorView, event: KeyboardEvent): boolean => {
    const triggers = getTriggers();
    const menuOpen = triggers?.menu.getSnapshot().open === true;
    const composing = isComposing() || event.isComposing || event.keyCode === 229;
    // 1) 候选菜单打开时的键盘裁决：只有会**改草稿**的 Enter/Tab 需要先
    //    同步（pick/claim 走宿主 span + draftRev）；方向键/Esc 只动菜单。
    if (menuOpen && (event.key === 'Enter' || event.key === 'Tab')) flushAndTrack();
    if (arbitrateForMenu(triggers, event, composing)) {
      event.preventDefault();
      return true;
    }
    // 2) 输入法 composition 状态守卫：中文选词回车绝不触发发送。
    if (composing) return false;
    // 3) 空格裁决：真 = 输入机已应用 claim。只有命令草稿才可能 claim（O(1) 判定）。
    if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (isDocCommand(view.state.doc)) {
        flushAndTrack();
        if (adjudicateSpace(triggers)) {
          event.preventDefault();
          return true;
        }
      }
    }
    // 4) 发送/换行手势（彻底自定义：偏好里存任意组合串，逐键精确匹配；
    //    换行组合若非普通 Enter 需显式替换选区插入换行，普通 Enter 走默认插入）。
    const prefsNow = loadPrefs();
    if (matchEvent(prefsNow.sendHotkey, event)) {
      heightLock.release(true);
      flushDraft(); // 发送读宿主当拍 draft/revision：先补最后一版
      event.preventDefault();
      onSendGesture();
      return true;
    }
    const customLineBreak = matchEvent(prefsNow.lineBreakHotkey, event) && prefsNow.lineBreakHotkey !== 'enter';
    if (event.repeat) {
      if (customLineBreak || event.key === 'Enter') {
        heightLock.engage(view, true, customLineBreak);
      } else if (event.key === 'Backspace' || event.key === 'Delete') {
        heightLock.engage(view, false);
      }
    }
    if (customLineBreak) {
      event.preventDefault();
      const sel = view.state.selection.main;
      // 显式替换当前选区并把光标移到新行首，与原生 Enter 行为一致。
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: '\n' },
        selection: { anchor: sel.from + 1 },
        scrollIntoView: true,
      });
      return true;
    }
    return false;
  };

  const onKeyup = (_view: EditorView, event: KeyboardEvent): void => {
    if (
      heightLock.isLocked() &&
      (heightLock.isCustomLineBreakLocked() ||
        event.key === 'Enter' ||
        event.key === 'Backspace' ||
        event.key === 'Delete' ||
        matchEvent(loadPrefs().lineBreakHotkey, event))
    ) {
      heightLock.release(true);
    }
  };

  return { onKeydown, onKeyup };
}
