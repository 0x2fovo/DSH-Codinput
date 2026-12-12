/**
 * 自动增高态连按高度稳定器：连按 Enter/Backspace/Delete 时临时锁定 `.dci-body`
 * 高度并按 200ms 阶梯扩展，规避宿主 `seatObserver` 每行触发整页样式重算。
 */

import { EditorView } from '@codemirror/view';

/** 自动增高态连按 Enter 时阶梯扩展的最小间隔（ms）。 */
const REPEAT_GROW_STEP_MS = 200;
/** 连按稳高的兜底释放时长（ms，应对失焦/漏 keyup）。 */
const REPEAT_RELEASE_MS = 180;

export interface HeightLockController {
  engage(view: EditorView, growing: boolean, customLineBreak?: boolean): void;
  release(scroll?: boolean): void;
  isLocked(): boolean;
  isCustomLineBreakLocked(): boolean;
}

export function createHeightLock(deps: {
  getAutoGrow: () => boolean;
  getBodyEl: () => HTMLDivElement | null;
  getView: () => EditorView | null;
}): HeightLockController {
  const { getAutoGrow, getBodyEl, getView } = deps;
  let repeatLockEl: HTMLDivElement | null = null;
  let repeatLockMaxH = 0;
  let repeatLastStepAt = 0;
  let repeatReleaseTimer = 0;
  let repeatLineBreakLocked = false;

  const clearRepeatTimer = (): void => {
    if (repeatReleaseTimer !== 0) {
      window.clearTimeout(repeatReleaseTimer);
      repeatReleaseTimer = 0;
    }
  };

  const release = (scroll = true): void => {
    clearRepeatTimer();
    repeatLineBreakLocked = false;
    const el = repeatLockEl;
    if (!el) return;
    repeatLockEl = null;
    el.style.height = '';
    if (!scroll) return;
    const activeView = getView();
    if (activeView) {
      activeView.dispatch({ effects: EditorView.scrollIntoView(activeView.state.selection.main.head) });
    }
  };

  const engage = (view: EditorView, growing: boolean, customLineBreak = false): void => {
    if (!getAutoGrow()) return;
    const bodyEl = getBodyEl();
    if (!bodyEl) return;
    if (customLineBreak) repeatLineBreakLocked = true;
    const now = performance.now();
    if (repeatLockEl !== bodyEl) {
      const curH = bodyEl.getBoundingClientRect().height;
      const maxRaw = parseFloat(getComputedStyle(bodyEl).maxHeight);
      repeatLockMaxH = Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : window.innerHeight * 0.46;
      // 精确写回当前浮点高度：对宿主 ResizeObserver 造成 0px 变化，不触发任何重算。
      bodyEl.style.height = `${curH}px`;
      repeatLockEl = bodyEl;
      repeatLastStepAt = now;
    } else if (growing && now - repeatLastStepAt >= REPEAT_GROW_STEP_MS) {
      const curLocked = parseFloat(bodyEl.style.height) || 0;
      if (curLocked < repeatLockMaxH - 1) {
        const desired = Math.min(repeatLockMaxH, Math.max(curLocked, view.scrollDOM.scrollHeight));
        if (desired > curLocked + 1) {
          bodyEl.style.height = `${desired}px`;
          repeatLastStepAt = now;
        }
      }
    }
    clearRepeatTimer();
    repeatReleaseTimer = window.setTimeout(() => release(true), REPEAT_RELEASE_MS);
  };

  return {
    engage,
    release,
    isLocked: () => repeatLockEl !== null,
    isCustomLineBreakLocked: () => repeatLineBreakLocked,
  };
}
