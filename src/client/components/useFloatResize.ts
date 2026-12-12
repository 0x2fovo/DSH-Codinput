/**
 * 悬浮壳八向缩放指针处理：单一 pointerdown 处理器按 `data-dir` 分发，
 * 从已夹取的 `boxRef.current` 起算，水平缩放保留自动高度，仅实际移动后写偏好。
 */

import type * as React from 'react';
import { useEffect, useRef } from 'react';
import { savePrefs } from '../prefs';
import { FLOAT_MARGIN, FLOAT_MIN_H, FLOAT_MIN_W, notifyFloatMotion } from '../float-drag';
import { clamp } from '../util';
import type { Float3dBoxRefValue } from './useFloat3dController';

export type GripDir = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export const GRIP_DIRS: readonly GripDir[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
export const GRIP_EDGE = 6;
export const GRIP_CORNER = 12;

export interface FloatGeom {
  x: number;
  y: number;
  w: number;
  h: number | null;
}

function isGripDir(value: string | undefined): value is GripDir {
  return value !== undefined && (GRIP_DIRS as readonly string[]).includes(value);
}

export function useFloatResize(options: {
  wrapRef: { current: HTMLDivElement | null };
  boxRef: { current: Float3dBoxRefValue };
  geomRef: { current: FloatGeom };
  setGeom: React.Dispatch<React.SetStateAction<FloatGeom>>;
}): (event: React.PointerEvent<HTMLDivElement>) => void {
  const { wrapRef, boxRef, geomRef, setGeom } = options;
  const cleanupResizeRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanupResizeRef.current?.();
      cleanupResizeRef.current = null;
    },
    [],
  );

  return (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const rawDir = event.currentTarget.dataset.dir;
    if (!isGripDir(rawDir)) return;
    const dir = rawDir;
    event.preventDefault();
    event.stopPropagation();
    cleanupResizeRef.current?.();
    const pointerId = event.pointerId;
    const start = boxRef.current;
    const shell = wrapRef.current;
    const rect = shell?.getBoundingClientRect();
    // 优先读外层 .dci-float 的布局尺寸（未受内层 3D 变换影响），避免起缩跳变。
    const startW = (shell && shell.offsetWidth > 0 ? shell.offsetWidth : rect?.width) ?? start.w;
    const startH = (shell && shell.offsetHeight > 0 ? shell.offsetHeight : rect?.height) ?? start.h ?? FLOAT_MIN_H;
    const startX = start.x;
    const startY = start.y;
    const right = startX + startW;
    const bottom = startY + startH;
    const pointerX = event.clientX;
    const pointerY = event.clientY;
    const resizesHeight = dir.includes('n') || dir.includes('s');
    let moved = false;

    const onMove = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - pointerX;
      const dy = e.clientY - pointerY;
      if (!moved && dx === 0 && dy === 0) return;
      moved = true;
      let nextW = startW;
      let nextH = startH;
      let x = startX;
      let y = startY;
      if (dir.includes('e')) nextW = clamp(startW + dx, FLOAT_MIN_W, Math.max(FLOAT_MIN_W, window.innerWidth - FLOAT_MARGIN - startX));
      if (dir.includes('w')) {
        x = clamp(startX + dx, FLOAT_MARGIN, right - FLOAT_MIN_W);
        nextW = right - x;
      }
      if (dir.includes('s')) nextH = clamp(startH + dy, FLOAT_MIN_H, Math.max(FLOAT_MIN_H, window.innerHeight - FLOAT_MARGIN - startY));
      if (dir.includes('n')) {
        y = clamp(startY + dy, FLOAT_MARGIN, bottom - FLOAT_MIN_H);
        nextH = bottom - y;
      }
      setGeom({
        x,
        y,
        w: Math.round(nextW),
        h: resizesHeight ? Math.round(nextH) : start.h,
      });
      notifyFloatMotion();
    };

    const detach = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (cleanupResizeRef.current === detach) cleanupResizeRef.current = null;
    };

    const onUp = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      detach();
      if (moved) {
        const g = geomRef.current;
        savePrefs({ floatX: g.x, floatY: g.y, floatW: g.w, floatH: g.h });
      }
      notifyFloatMotion();
    };

    cleanupResizeRef.current = detach;
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      /* 合成事件无活动指针：window 监听兜底 */
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
}
