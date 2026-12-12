/**
 * 悬浮壳 3D 球面/惯性弹簧控制器：直接写舞台元素 CSS 变量（零 React 重渲染），收敛即停 rAF。
 */

import { useLayoutEffect, useRef } from 'react';
import {
  applyFloat3dPose,
  clearFloat3dPose,
  computeSphericalTarget,
  createFloat3dState,
  poseFromState,
  recordDragVelocity,
  stepFloat3dSpring,
  type Float3dBox,
  type Float3dViewport,
} from '../float3d';
import {
  FLOAT_MIN_H,
  getFloatDragSnapshot,
  notifyFloatMotion,
  subscribeFloatDragPos,
  subscribeFloatDragState,
} from '../float-drag';
import { prefersReducedMotion, subscribeReducedMotion } from '../util';

export interface Float3dBoxRefValue {
  x: number;
  y: number;
  w: number;
  h: number | null;
}

export function useFloat3dController(options: {
  embedded: boolean;
  float3d: boolean;
  wrapRef: { current: HTMLDivElement | null };
  stageRef: { current: HTMLDivElement | null };
  boxRef: { current: Float3dBoxRefValue };
  left: number;
  top: number;
  w: number;
  h: number | null;
}): void {
  const { embedded, float3d, wrapRef, stageRef, boxRef, left, top, w, h } = options;
  const prevFloat3dRef = useRef(float3d);
  const kick3dRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const toggledOn = !prevFloat3dRef.current && float3d;
    prevFloat3dRef.current = float3d;
    if (!float3d) {
      kick3dRef.current = null;
      if (stage) clearFloat3dPose(stage);
      return undefined;
    }
    if (!stage) return undefined;

    let reducedMotion = prefersReducedMotion();

    const readBox = (): Float3dBox => {
      const b = boxRef.current;
      const measuredH = b.h ?? (wrapRef.current && wrapRef.current.offsetHeight > 0 ? wrapRef.current.offsetHeight : FLOAT_MIN_H);
      return { x: b.x, y: b.y, w: b.w, h: measuredH };
    };
    const readViewport = (): Float3dViewport => ({ vw: window.innerWidth, vh: window.innerHeight });

    const initialBox = readBox();
    const initialVp = readViewport();
    const initialSphere = computeSphericalTarget(initialBox, initialVp);
    const activeDrag = getFloatDragSnapshot() !== null;
    // 在设置里现场打开开关时从 0° 平滑弹簧入场；页面重载或脱出悬浮时直接落到球面基准再叠加浮空。
    const spring = createFloat3dState(
      toggledOn && !reducedMotion
        ? { rotX: 0, rotY: 0, z: 0, lift: 0, dragging: activeDrag }
        : { rotX: initialSphere.rotX, rotY: initialSphere.rotY, z: initialSphere.z, lift: 0, dragging: activeDrag },
    );

    let rafId = 0;
    let lastTs = 0;
    let lastDragX = initialBox.x;
    let lastDragY = initialBox.y;
    let lastDragTs = performance.now();

    const paint = (): void => {
      applyFloat3dPose(stage, poseFromState(spring, readBox(), readViewport()));
    };

    const tick = (ts: number): void => {
      rafId = 0;
      const dtSec = lastTs > 0 ? (ts - lastTs) / 1000 : 1 / 60;
      lastTs = ts;
      const box = readBox();
      const vp = readViewport();
      const settled = stepFloat3dSpring(spring, box, vp, dtSec, reducedMotion);
      applyFloat3dPose(stage, poseFromState(spring, box, vp));
      if (!settled) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        lastTs = 0;
      }
    };

    const kick = (): void => {
      if (reducedMotion) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTs = 0;
        stepFloat3dSpring(spring, readBox(), readViewport(), 1 / 60, true);
        paint();
        return;
      }
      if (rafId !== 0) return;
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    kick3dRef.current = kick;
    paint();
    if (toggledOn || activeDrag) kick();

    const unsubMove = subscribeFloatDragPos((x, y) => {
      const now = performance.now();
      const dtSec = (now - lastDragTs) / 1000;
      const dx = x - lastDragX;
      const dy = y - lastDragY;
      lastDragX = x;
      lastDragY = y;
      lastDragTs = now;
      boxRef.current = { ...boxRef.current, x, y };
      if (!reducedMotion && spring.dragging) recordDragVelocity(spring, dx, dy, dtSec);
      kick();
    });

    const unsubState = subscribeFloatDragState((dragging) => {
      spring.dragging = dragging;
      const b = readBox();
      lastDragX = b.x;
      lastDragY = b.y;
      lastDragTs = performance.now();
      kick();
    });

    const unsubMotion = subscribeReducedMotion((reduced) => {
      reducedMotion = reduced;
      if (reducedMotion && rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        lastTs = 0;
      }
      kick();
    });

    window.addEventListener('resize', kick);
    const resizeObserver =
      typeof ResizeObserver === 'function' && wrapRef.current ? new ResizeObserver(() => kick()) : null;
    if (resizeObserver && wrapRef.current) resizeObserver.observe(wrapRef.current);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      kick3dRef.current = null;
      unsubMove();
      unsubState();
      unsubMotion();
      window.removeEventListener('resize', kick);
      resizeObserver?.disconnect();
    };
  }, [float3d, wrapRef, stageRef, boxRef]);

  // 手动缩放或视口变化后同步触发 3D 球面朝向平滑收敛；几何提交后通知浮层跟随。
  useLayoutEffect(() => {
    if (embedded) return;
    if (float3d && getFloatDragSnapshot() === null) kick3dRef.current?.();
    notifyFloatMotion();
  }, [embedded, float3d, left, top, w, h]);
}
