/**
 * 视口锚定浮层钩子：供 MenuSurface 与 ContextGauge 共用。
 *
 * - 支持 `top` / `bottom` 溢出自动翻转，以及 `--dsh-frame-top-clearance` 顶栏避让；
 * - 水平/垂直安全夹取（极窄视口下 `Math.max(margin, vw - w - margin)` 不越出左/顶边）；
 * - 纯事件/观察者驱动重定位（ResizeObserver + scroll capture + resize + subscribeFloatMotion），
 *   静止期零 60fps rAF 轮询；
 * - 捕获相位外部点击（`composedPath()`）与 `Escape`（`preventDefault` + `stopPropagation`），
 *   `onClose` 经 ref 稳定引用，避免监听频繁解绑重绑。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { clamp } from '../util';
import { subscribeFloatMotion } from './FloatingShell';

export interface AnchorRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface OverlayPosition {
  readonly left: number;
  readonly top: number;
}

export type OverlayCloseReason = 'escape' | 'outside';

export interface UseAnchoredOverlayOptions {
  open: boolean;
  anchor: HTMLElement | null | RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  onClose(reason?: OverlayCloseReason): void;
  side?: 'top' | 'bottom';
  alignEnd?: boolean;
  /** `side === 'top'` 时与锚点间距（默认 8）。 */
  gap?: number;
  /** `side === 'bottom'` 时与锚点间距（默认 4）。 */
  bottomGap?: number;
  /** 视口四边留距（默认 12）。 */
  margin?: number;
  /** 打开瞬间的锚点矩形快照：首帧布局优先使用，避免点击失焦引起定位跳偏。 */
  initialRect?: AnchorRect | null;
}

export interface MenuAnchorState<T extends HTMLElement = HTMLButtonElement> {
  ref: MutableRefObject<T | null>;
  open: boolean;
  anchor: T | null;
  anchorRect: AnchorRect | null;
  openMenu(): void;
  close(): void;
  toggle(): void;
}

function resolveAnchor(target: HTMLElement | null | RefObject<HTMLElement | null>): HTMLElement | null {
  if (target === null) return null;
  if ('current' in target) return target.current;
  return target;
}

/** 官方 overlayTopMargin：帧顶 clearance（data-fullscreen 归零）+20，与 margin 取大。 */
function readTopMargin(margin: number): number {
  const root = document.documentElement;
  const clearance = Number.parseFloat(
    getComputedStyle(root).getPropertyValue('--dsh-frame-top-clearance'),
  );
  if (Number.isNaN(clearance)) return margin;
  return Math.max(margin, (root.hasAttribute('data-fullscreen') ? 0 : clearance) + 20);
}

/** 菜单/弹层触发器锚点状态与矩形快照（点击瞬间采样）。 */
export function useMenuAnchor<T extends HTMLElement = HTMLButtonElement>(): MenuAnchorState<T> {
  const ref = useRef<T | null>(null);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<T | null>(null);
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const openMenu = useCallback((): void => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setAnchor(el);
    setAnchorRect({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    setOpen(true);
  }, []);

  const close = useCallback((): void => {
    setOpen(false);
  }, []);

  const toggle = useCallback((): void => {
    if (openRef.current) close();
    else openMenu();
  }, [close, openMenu]);

  return { ref, open, anchor, anchorRect, openMenu, close, toggle };
}

export function useAnchoredOverlay(options: UseAnchoredOverlayOptions): OverlayPosition | null {
  const {
    open,
    anchor,
    panelRef,
    onClose,
    side = 'top',
    alignEnd = false,
    gap = 8,
    bottomGap = 4,
    margin = 12,
    initialRect = null,
  } = options;

  const [pos, setPos] = useState<OverlayPosition | null>(null);
  const firstPlaceRef = useRef(true);
  const initialRectRef = useRef(initialRect);
  initialRectRef.current = initialRect;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      firstPlaceRef.current = true;
      return undefined;
    }
    const anchorEl = resolveAnchor(anchor);
    const panel = panelRef.current;
    if (!anchorEl || !panel) return undefined;

    firstPlaceRef.current = true;
    let disposed = false;
    let raf = 0;

    const place = (): void => {
      raf = 0;
      if (disposed) return;
      const currentAnchor = resolveAnchor(anchor);
      const currentPanel = panelRef.current;
      if (!currentAnchor || !currentPanel) return;

      const w = currentPanel.offsetWidth;
      const h = currentPanel.offsetHeight;
      const rect = (firstPlaceRef.current && initialRectRef.current) || currentAnchor.getBoundingClientRect();
      if (rect.right - rect.left === 0 || rect.bottom - rect.top === 0 || w === 0 || h === 0) return;
      firstPlaceRef.current = false;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minTop = readTopMargin(margin);
      const maxBottom = vh - margin;

      const rawX = alignEnd ? rect.right - w : rect.left;
      const idealTop = rect.top - gap - h;
      const idealBottom = rect.bottom + bottomGap;
      const topFits = idealTop >= minTop;
      const bottomFits = idealBottom + h <= maxBottom;
      const availTop = rect.top - gap - minTop;
      const availBottom = maxBottom - (rect.bottom + bottomGap);

      let rawY: number;
      if (side === 'top') {
        if (topFits) rawY = idealTop;
        else if (bottomFits) rawY = idealBottom;
        else rawY = availBottom > availTop ? idealBottom : idealTop;
      } else {
        if (bottomFits) rawY = idealBottom;
        else if (topFits) rawY = idealTop;
        else rawY = availTop > availBottom ? idealTop : idealBottom;
      }

      const left = clamp(rawX, margin, Math.max(margin, vw - w - margin));
      const top = clamp(rawY, minTop, Math.max(minTop, maxBottom - h));
      setPos((prev) =>
        prev && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.top - top) < 0.5
          ? prev
          : { left, top },
      );
    };

    const schedule = (): void => {
      if (disposed || raf !== 0) return;
      raf = window.requestAnimationFrame(place);
    };

    place();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const unsubscribeFloat = subscribeFloatMotion(schedule);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    observer?.observe(panel);
    observer?.observe(anchorEl);

    return () => {
      disposed = true;
      if (raf !== 0) window.cancelAnimationFrame(raf);
      observer?.disconnect();
      unsubscribeFloat();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [open, anchor, panelRef, side, alignEnd, gap, bottomGap, margin]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: PointerEvent): void => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      const panel = panelRef.current;
      const anchorEl = resolveAnchor(anchor);
      const targetNode = event.target instanceof Node ? event.target : null;
      const hitPanel = panel !== null && (path.length > 0 ? path.includes(panel) : targetNode !== null && panel.contains(targetNode));
      if (hitPanel) return;
      if (anchorEl !== null) {
        const hitAnchor = path.length > 0 ? path.includes(anchorEl) : targetNode !== null && anchorEl.contains(targetNode);
        if (hitAnchor) return;
      }
      onCloseRef.current('outside');
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current('escape');
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchor, panelRef]);

  return pos;
}
