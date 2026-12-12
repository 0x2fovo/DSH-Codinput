/**
 * 悬浮模式跨重挂载拖拽会话与位置/归位区订阅总线。
 */

import type * as React from 'react';
import { loadPrefs, savePrefs } from './prefs';
import { clamp } from './util';
import {
  computeDockVisualBox,
  computeDockZone,
  isPointInDockZone,
  resolveDockHintPhase,
  resolveReleaseOutcome,
  type DockHintPhase,
  type DockRect,
  type DockVisualBox,
  type DragReleaseOutcome,
} from './float-dock';
import { captureChatFlip } from './float-flip';

/** 悬浮态起拖后移动超过该距离再显示底部归位区，避免原地轻点空白区闪烁提示。 */
export const HINT_REVEAL_THRESHOLD = 3;
/** 脱出/归位卡片脉冲反馈时长（ms）。 */
export const FLASH_DURATION_MS = 320;

export const FLOAT_MARGIN = 12;
export const DETACH_THRESHOLD = 6;
/** 悬浮默认宽（未手动缩放时）；手动缩放后取 prefs.floatW。 */
export const FLOAT_DEFAULT_W = 720;
/** 缩放下限/上限：与窗口一致的最小可用尺寸。 */
export const FLOAT_MIN_W = 360;
export const FLOAT_MIN_H = 140;

/** 悬浮宽/高上限：视口内留边；小窗自适应。 */
export function maxFloatW(): number {
  return Math.max(FLOAT_MIN_W, window.innerWidth - FLOAT_MARGIN * 2);
}

export function maxFloatH(): number {
  return Math.max(FLOAT_MIN_H, window.innerHeight - FLOAT_MARGIN * 2);
}

export interface FloatDragSession {
  grabDX: number;
  grabDY: number;
  /** 已脱出为悬浮（越过起拖阈值）。 */
  detached: boolean;
  /** 从悬浮态开始拖（此时无脱出判定，直接跟手）。 */
  fromFloat: boolean;
  /** 指针已实际移动（悬浮态轻点不弹出归位区提示）。 */
  moved: boolean;
  /** 本次拖动是否曾离开过底部归位区（区分「刚向上拉出」与「拖回吸附」）。 */
  leftDockOnce: boolean;
  lastX: number;
  lastY: number;
}

export interface DockHintSnapshot {
  phase: DockHintPhase;
  box: DockVisualBox;
}

export type ModeFeedbackOutcome = Exclude<DragReleaseOutcome, 'move-float'>;

export interface ModeFeedbackEvent {
  outcome: ModeFeedbackOutcome;
  sessionId?: string;
  barRoot?: HTMLElement | null;
}

export interface FloatDragContext {
  sessionId?: string;
  barRoot?: HTMLElement | null;
  occurrence?: 'main' | 'embedded';
}

let floatDrag: FloatDragSession | null = null;
let activeDragCleanup: (() => void) | null = null;
let currentDockHint: DockHintSnapshot | null = null;
const floatDragListeners = new Set<(x: number, y: number) => void>();
const floatDragStateListeners = new Set<(dragging: boolean) => void>();
const floatMotionListeners = new Set<() => void>();
const dockHintListeners = new Set<(hint: DockHintSnapshot | null) => void>();
const modeFeedbackListeners = new Set<(event: ModeFeedbackEvent) => void>();

export function getFloatDragSnapshot(): FloatDragSession | null {
  return floatDrag;
}

export function getDockHintSnapshot(): DockHintSnapshot | null {
  return currentDockHint;
}

export function subscribeFloatDragPos(listener: (x: number, y: number) => void): () => void {
  floatDragListeners.add(listener);
  return () => {
    floatDragListeners.delete(listener);
  };
}

export function subscribeFloatDragState(listener: (dragging: boolean) => void): () => void {
  floatDragStateListeners.add(listener);
  return () => {
    floatDragStateListeners.delete(listener);
  };
}

export function subscribeDockHint(listener: (hint: DockHintSnapshot | null) => void): () => void {
  dockHintListeners.add(listener);
  return () => {
    dockHintListeners.delete(listener);
  };
}

export function subscribeModeFeedback(listener: (event: ModeFeedbackEvent) => void): () => void {
  modeFeedbackListeners.add(listener);
  return () => {
    modeFeedbackListeners.delete(listener);
  };
}

/** 订阅悬浮卡片位置/尺寸变化（拖动/缩放移动与结束），供浮层与锚定弹层事件驱动重算。 */
export function subscribeFloatMotion(listener: () => void): () => void {
  floatMotionListeners.add(listener);
  return () => {
    floatMotionListeners.delete(listener);
  };
}

export function notifyFloatMotion(): void {
  for (const fn of floatMotionListeners) fn();
}

/** 插件卸载或重入拖拽时立即清理任何进行中的悬浮拖拽会话与全局监听。 */
export function cancelFloatDrag(): void {
  activeDragCleanup?.();
}

function notifyFloatDrag(x: number, y: number): void {
  for (const fn of floatDragListeners) fn(x, y);
}

function notifyFloatDragState(dragging: boolean): void {
  for (const fn of floatDragStateListeners) fn(dragging);
}

function setDockHint(next: DockHintSnapshot | null): void {
  if (
    currentDockHint === next ||
    (currentDockHint !== null &&
      next !== null &&
      currentDockHint.phase === next.phase &&
      currentDockHint.box.left === next.box.left &&
      currentDockHint.box.top === next.box.top &&
      currentDockHint.box.width === next.box.width &&
      currentDockHint.box.height === next.box.height)
  ) {
    return;
  }
  currentDockHint = next;
  for (const fn of dockHintListeners) fn(next);
}

function emitModeFeedback(event: ModeFeedbackEvent): void {
  for (const fn of modeFeedbackListeners) fn(event);
}

/** 量取底部归位命中区 + 可见落区轮廓（两者同源；虚框避让原地常驻的底部状态栏）。 */
function measureDock(barRoot?: HTMLElement | null): { zone: DockRect; visual: DockVisualBox } {
  const seat = barRoot?.closest('[data-composer-seat]') ?? document.querySelector('[data-composer-seat]');
  const r = seat?.getBoundingClientRect();
  const seatRect: DockRect | null =
    r && !(r.width === 0 && r.height === 0) && r.bottom > 0
      ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
      : null;
  const statsEl =
    barRoot?.querySelector<HTMLElement>('[data-composer-stats="codinput"]') ??
    seat?.querySelector<HTMLElement>('[data-composer-stats="codinput"]') ??
    document.querySelector<HTMLElement>('[data-composer-stats="codinput"]');
  const sr = statsEl?.getBoundingClientRect();
  const statsTop = sr && sr.height > 0 ? sr.top : null;
  const zone = computeDockZone(seatRect, window.innerWidth, window.innerHeight);
  const visual = computeDockVisualBox(seatRect, zone, window.innerWidth, window.innerHeight, statsTop);
  return { zone, visual };
}

/** 拖动区 pointerdown 入口：普通模式一拖脱出悬浮，悬浮模式拖回底部回普通。 */
export function beginFloatDrag(event: React.PointerEvent<HTMLDivElement>, context?: FloatDragContext): void {
  if (event.button !== 0) return;
  const zone = event.currentTarget;
  if (context?.occurrence === 'embedded' || zone.closest('[data-occurrence="embedded"]') !== null) return;
  activeDragCleanup?.();
  const pointerId = event.pointerId;
  const card = zone.closest('[data-composer-card]');
  const shell = zone.closest('.dci-float');
  const fromFloat = !!shell;
  const barNode = zone.closest('.dci-bar-root');
  const barRoot = context?.barRoot ?? (barNode instanceof HTMLElement ? barNode : null);
  const sessionHost = zone.closest<HTMLElement>('[data-session-id]');
  const sessionId = context?.sessionId ?? sessionHost?.dataset.sessionId;
  // 悬浮态读外层 .dci-float 的未变换几何（3D 旋转只加在内层 .dci-float-stage，
  // 若读 card 的投影外接框会导致起拖瞬间跳偏）。
  const anchorRect = (fromFloat ? shell : card)?.getBoundingClientRect();
  const cardLeft = anchorRect?.left ?? event.clientX;
  const cardTop = anchorRect?.top ?? event.clientY;
  const targetFloatW = Math.min(loadPrefs().floatW ?? FLOAT_DEFAULT_W, maxFloatW());
  const width = fromFloat
    ? (anchorRect && anchorRect.width > 0 ? anchorRect.width : targetFloatW)
    : targetFloatW;
  const height = anchorRect && anchorRect.height > 0 ? anchorRect.height : FLOAT_MIN_H;
  const sourceW = anchorRect && anchorRect.width > 0 ? anchorRect.width : width;
  // clampX/clampY 约束的是「卡片在视口里的坐标」；grabDX/grabDY 是「指针相对卡片
  // 左上角的局部偏移」，普通模式脱出时需按目标悬浮宽度等比缩放并夹取，避免宽卡抓右侧脱出跳偏。
  const clampX = (x: number): number => clamp(x, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerWidth - width - FLOAT_MARGIN));
  const clampY = (y: number): number => clamp(y, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerHeight - 96));
  const rawDX = event.clientX - cardLeft;
  const grabDX = fromFloat ? clamp(rawDX, 0, width) : clamp((rawDX / sourceW) * width, 0, width);
  const grabDY = clamp(event.clientY - cardTop, 0, height);
  event.preventDefault();
  zone.dataset.dragging = 'true';
  const startX = event.clientX;
  const startY = event.clientY;
  let cachedDock = measureDock(barRoot);
  let dockDirty = false;
  const getDock = (): { zone: DockRect; visual: DockVisualBox } => {
    if (dockDirty) {
      cachedDock = measureDock(barRoot);
      dockDirty = false;
    }
    return cachedDock;
  };
  const initialInDock = isPointInDockZone(startX, startY, cachedDock.zone);
  const session: FloatDragSession = {
    grabDX,
    grabDY,
    detached: fromFloat,
    fromFloat,
    moved: false,
    leftDockOnce: fromFloat ? !initialInDock : false,
    lastX: clampX(event.clientX - grabDX),
    lastY: clampY(event.clientY - grabDY),
  };
  const syncDockHint = (clientX: number, clientY: number): void => {
    const { zone: dockRect, visual } = getDock();
    const inDock = isPointInDockZone(clientX, clientY, dockRect);
    if (!inDock) session.leftDockOnce = true;
    const phase = resolveDockHintPhase(session.fromFloat, inDock, session.leftDockOnce);
    setDockHint({ phase, box: visual });
  };
  const onResize = (): void => {
    dockDirty = true;
  };
  const cleanup = (): void => {
    delete zone.dataset.dragging;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('blur', onAbort);
    window.removeEventListener('resize', onResize);
    if (activeDragCleanup === cleanup) activeDragCleanup = null;
    if (floatDrag === session) floatDrag = null;
    notifyFloatDragState(false);
    setDockHint(null);
  };
  const onAbort = (): void => {
    if (floatDrag !== session) return;
    const wasDetached = session.detached;
    cleanup();
    if (wasDetached && session.fromFloat) {
      savePrefs({ floatX: session.lastX, floatY: session.lastY });
    }
    if (wasDetached) notifyFloatMotion();
  };
  const onMove = (e: PointerEvent): void => {
    if (floatDrag !== session || e.pointerId !== pointerId) return;
    if (!session.detached) {
      if (Math.abs(e.clientX - startX) < DETACH_THRESHOLD && Math.abs(e.clientY - startY) < DETACH_THRESHOLD) return;
      session.detached = true;
      session.moved = true;
      // 脱出：先截取聊天锚点用于 GPU FLIP 平滑衔接，再由 prefs 驱动重挂载为悬浮窗。
      session.lastX = clampX(e.clientX - session.grabDX);
      session.lastY = clampY(e.clientY - session.grabDY);
      captureChatFlip(zone);
      savePrefs({ mode: 'float', floatX: session.lastX, floatY: session.lastY });
      notifyFloatDragState(true);
      notifyFloatDrag(session.lastX, session.lastY);
      notifyFloatMotion();
      syncDockHint(e.clientX, e.clientY);
      dockDirty = true;
      return;
    }
    if (!session.moved && (Math.abs(e.clientX - startX) >= HINT_REVEAL_THRESHOLD || Math.abs(e.clientY - startY) >= HINT_REVEAL_THRESHOLD)) {
      session.moved = true;
    }
    session.lastX = clampX(e.clientX - session.grabDX);
    session.lastY = clampY(e.clientY - session.grabDY);
    notifyFloatDrag(session.lastX, session.lastY);
    notifyFloatMotion();
    if (session.moved) syncDockHint(e.clientX, e.clientY);
  };
  const onUp = (e: PointerEvent): void => {
    if (floatDrag !== session || e.pointerId !== pointerId) return;
    cleanup();
    if (!session.detached) return; // 原地轻点：无事发生
    const { zone: dockRect } = getDock();
    const inDock = isPointInDockZone(e.clientX, e.clientY, dockRect);
    const outcome = resolveReleaseOutcome(session.fromFloat, inDock);
    if (outcome === 'dock' || outcome === 'cancel-detach') {
      captureChatFlip();
      savePrefs({ mode: 'normal' }); // 拖回底部输入区：回普通模式（悬浮位置/尺寸保留）
      emitModeFeedback({ outcome, sessionId, barRoot });
      notifyFloatMotion();
      return;
    }
    savePrefs({ floatX: session.lastX, floatY: session.lastY });
    notifyFloatMotion();
  };
  floatDrag = session;
  activeDragCleanup = cleanup;
  if (fromFloat) notifyFloatDragState(true);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', onAbort);
  window.addEventListener('resize', onResize);
}
