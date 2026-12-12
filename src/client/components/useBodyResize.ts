/**
 * 编辑区顶边高度调节 hook：拖拽期间直接写 `--dci-body-h`/`--dci-body-max`，松手再提交并持久化；
 * 订阅 `prefs.composerBodyHeight`，在设置 Reset All 时立即恢复自动增高。
 */

import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { BODY_HEIGHT_MIN, savePrefs, usePref, type CodinputPrefs } from '../prefs';

const selectBodyHeight = (p: CodinputPrefs): number | null => p.composerBodyHeight;

export function useBodyResize(options: {
  bodyRef: { current: HTMLDivElement | null };
  side: boolean | undefined;
  isFloat: boolean;
}): {
  bodyHeight: number | null;
  startDrag: (event: React.PointerEvent<HTMLDivElement>) => void;
  resetBodyHeight: () => void;
} {
  const { bodyRef, side, isFloat } = options;
  const prefBodyHeight = usePref(selectBodyHeight);
  const [bodyHeight, setBodyHeight] = useState<number | null>(prefBodyHeight);
  useEffect(() => {
    setBodyHeight(prefBodyHeight);
  }, [prefBodyHeight]);

  const cleanupDragRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
    },
    [],
  );

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    cleanupDragRef.current?.();
    const pointerId = event.pointerId;
    const handle = event.currentTarget;
    const bodyEl = bodyRef.current;
    const startY = event.clientY;
    const baseH = bodyHeight ?? Math.max(BODY_HEIGHT_MIN, bodyEl?.getBoundingClientRect().height ?? 0);
    const maxH = Math.max(BODY_HEIGHT_MIN, window.innerHeight - 260);
    handle.dataset.dragging = 'true';
    let nextH = bodyHeight;
    let moved = false;
    let committed = false;
    const restoreBodyStyle = (): void => {
      if (!bodyEl) return;
      if (!side && !isFloat && bodyHeight !== null) {
        bodyEl.style.setProperty('--dci-body-h', `${bodyHeight}px`);
        bodyEl.style.setProperty('--dci-body-max', `${bodyHeight}px`);
      } else {
        bodyEl.style.removeProperty('--dci-body-h');
        bodyEl.style.removeProperty('--dci-body-max');
      }
    };
    const onMove = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      moved = true;
      const raw = baseH - (e.clientY - startY);
      nextH = Math.round(Math.min(maxH, Math.max(BODY_HEIGHT_MIN, raw)));
      if (bodyEl) {
        bodyEl.style.setProperty('--dci-body-h', `${nextH}px`);
        bodyEl.style.setProperty('--dci-body-max', `${nextH}px`);
      }
    };
    const detach = (): void => {
      handle.dataset.dragging = 'false';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (cleanupDragRef.current === detach) cleanupDragRef.current = null;
      if (!committed) restoreBodyStyle();
    };
    const onUp = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      committed = moved;
      detach();
      if (moved) {
        setBodyHeight(nextH);
        savePrefs({ composerBodyHeight: nextH });
      }
    };
    cleanupDragRef.current = detach;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      /* 合成事件无活动指针：window 监听兜底 */
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetBodyHeight = (): void => {
    if (side || isFloat || bodyHeight === null) return;
    setBodyHeight(null);
    savePrefs({ composerBodyHeight: null });
  };

  return { bodyHeight, startDrag, resetBodyHeight };
}
