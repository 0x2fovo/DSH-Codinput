import { useCallback, useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { clamp } from '../util';
import { subscribeFloatMotion } from './FloatingShell';

export interface AnchorRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; }
export interface OverlayPosition { readonly left: number; readonly top: number; }
export type OverlayCloseReason = 'escape' | 'outside';
export interface UseAnchoredOverlayOptions {
  open: boolean; anchor: HTMLElement | null | RefObject<HTMLElement | null>; panelRef: RefObject<HTMLElement | null>;
  onClose(reason?: OverlayCloseReason): void; side?: 'top' | 'bottom'; alignEnd?: boolean;
  gap?: number; bottomGap?: number; margin?: number; initialRect?: AnchorRect | null;
}
export interface MenuAnchorState<T extends HTMLElement = HTMLButtonElement> {
  ref: MutableRefObject<T | null>; open: boolean; anchor: T | null; anchorRect: AnchorRect | null;
  openMenu(): void; close(): void; toggle(): void;
}

const resolveAnchor = (t: HTMLElement | null | RefObject<HTMLElement | null>): HTMLElement | null =>
  t === null ? null : 'current' in t ? t.current : t;
const hitNode = (el: HTMLElement | null, path: EventTarget[], target: Node | null): boolean =>
  el !== null && (path.length > 0 ? path.includes(el) : target !== null && el.contains(target));

function readTopMargin(margin: number): number {
  const root = document.documentElement;
  const clearance = Number.parseFloat(getComputedStyle(root).getPropertyValue('--dsh-frame-top-clearance'));
  return Number.isNaN(clearance) ? margin : Math.max(margin, (root.hasAttribute('data-fullscreen') ? 0 : clearance) + 20);
}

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
    const { left, top, right, bottom } = el.getBoundingClientRect();
    setAnchor(el);
    setAnchorRect({ left, top, right, bottom });
    setOpen(true);
  }, []);
  const close = useCallback((): void => setOpen(false), []);
  const toggle = useCallback((): void => { if (openRef.current) close(); else openMenu(); }, [close, openMenu]);
  return { ref, open, anchor, anchorRect, openMenu, close, toggle };
}

export function useAnchoredOverlay(options: UseAnchoredOverlayOptions): OverlayPosition | null {
  const { open, anchor, panelRef, onClose, side = 'top', alignEnd = false, gap = 8, bottomGap = 4, margin = 12, initialRect = null } = options;
  const [pos, setPos] = useState<OverlayPosition | null>(null);
  const firstRef = useRef(true);
  const initRectRef = useRef(initialRect);
  initRectRef.current = initialRect;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) { setPos(null); firstRef.current = true; return undefined; }
    const onDown = (e: PointerEvent): void => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const target = e.target instanceof Node ? e.target : null;
      if (!hitNode(panelRef.current, path, target) && !hitNode(resolveAnchor(anchor), path, target)) onCloseRef.current('outside');
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current('escape');
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    const removeDismiss = (): void => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
    const anchorEl = resolveAnchor(anchor);
    const panel = panelRef.current;
    if (!anchorEl || !panel) return removeDismiss;

    firstRef.current = true;
    let disposed = false;
    let raf = 0;
    const place = (): void => {
      raf = 0;
      if (disposed) return;
      const curA = resolveAnchor(anchor);
      const curP = panelRef.current;
      if (!curA || !curP) return;
      const { offsetWidth: w, offsetHeight: h } = curP;
      const r = (firstRef.current && initRectRef.current) || curA.getBoundingClientRect();
      if (r.right - r.left === 0 || r.bottom - r.top === 0 || w === 0 || h === 0) return;
      firstRef.current = false;
      const minTop = readTopMargin(margin);
      const maxBottom = window.innerHeight - margin;
      const idealTop = r.top - gap - h;
      const idealBottom = r.bottom + bottomGap;
      const topFits = idealTop >= minTop;
      const bottomFits = idealBottom + h <= maxBottom;
      const rawY = side === 'top'
        ? topFits ? idealTop : bottomFits ? idealBottom : (maxBottom - idealBottom > r.top - gap - minTop ? idealBottom : idealTop)
        : bottomFits ? idealBottom : topFits ? idealTop : (r.top - gap - minTop > maxBottom - idealBottom ? idealTop : idealBottom);
      const left = clamp(alignEnd ? r.right - w : r.left, margin, Math.max(margin, window.innerWidth - w - margin));
      const top = clamp(rawY, minTop, Math.max(minTop, maxBottom - h));
      setPos((p) => (p && Math.abs(p.left - left) < 0.5 && Math.abs(p.top - top) < 0.5 ? p : { left, top }));
    };

    const schedule = (): void => { if (!disposed && raf === 0) raf = window.requestAnimationFrame(place); };
    place();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const unsubFloat = subscribeFloatMotion(schedule);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    ro?.observe(panel);
    ro?.observe(anchorEl);
    return () => {
      disposed = true;
      if (raf !== 0) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      unsubFloat();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      removeDismiss();
    };
  }, [open, anchor, panelRef, side, alignEnd, gap, bottomGap, margin]);

  return pos;
}
