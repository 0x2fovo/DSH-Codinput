import { useLayoutEffect, useRef, type RefObject } from 'react';
import { clamp } from '../util';
import { subscribeFloatMotion } from './FloatingShell';

export const VIEWPORT_MARGIN = 12;
export const CARD_GAP = 4;
export const MENU_MAX_HEIGHT = 400;
export const POPUP_MAX_HEIGHT = 320;
export const MIN_HEIGHT = 120;
export const SIDE_MAX_WIDTH = 360;
export const SIDE_MIN_WIDTH = 180;

export interface ViewportSize { vw: number; vh: number; }
export interface OverlayPlacement { left: number; top: number; width: number; maxHeight: number; }
export interface NaturalHeights { wide: number; side: number; wideWidth: number; sideWidth: number; cap: number; }
export interface CardRect { left: number; top: number; right: number; bottom: number; width: number; height: number; }
export type Side = 'top' | 'bottom' | 'left' | 'right';
export interface Candidate { side: Side; space: number; fits: boolean; menuTop: number; placement: OverlayPlacement; }
interface NaturalCache { wide: number; side: number | null; wideWidth: number; sideWidth: number; cap: number; }

const vHeight = (space: number, wanted: number): number =>
  Math.round(wanted <= space ? wanted : clamp(space, MIN_HEIGHT, wanted));

export function buildCandidates(card: CardRect, natural: NaturalHeights, vp: ViewportSize): Candidate[] {
  const m = VIEWPORT_MARGIN;
  const g = CARD_GAP;
  const wideW = Math.round(clamp(card.width, 1, Math.max(1, vp.vw - m * 2)));
  const alignedL = Math.round(clamp(card.left, m, Math.max(m, vp.vw - m - wideW)));
  const topSpace = card.top - g - m;
  const bottomSpace = vp.vh - card.bottom - g - m;
  const sideSpace = Math.max(0, vp.vh - m * 2);
  const topH = vHeight(topSpace, natural.wide);
  const bottomH = vHeight(bottomSpace, natural.wide);
  const sideH = vHeight(sideSpace, natural.side);
  const sideFits = Math.min(natural.side, natural.cap) <= sideSpace;
  const sideMaxW = Math.min(wideW, SIDE_MAX_WIDTH);
  const leftSpace = card.left - g - m;
  const rightSpace = vp.vw - card.right - g - m;
  const sideW = (s: number): number => Math.round(Math.max(SIDE_MIN_WIDTH, Math.min(sideMaxW, Math.max(s, 0))));
  const leftW = sideW(leftSpace);
  const rightW = sideW(rightSpace);
  const sideTop = Math.round(clamp(card.top, m, Math.max(m, vp.vh - m - sideH)));
  const wideCap = Math.min(natural.wide, natural.cap);
  const mk = (side: Side, space: number, fits: boolean, menuTop: number, left: number, width: number, maxHeight: number): Candidate =>
    ({ side, space, fits, menuTop, placement: { left, top: 0, width, maxHeight } });
  return [
    mk('top', topSpace, wideCap <= topSpace, Math.round(card.top - g - topH), alignedL, wideW, topH),
    mk('bottom', bottomSpace, wideCap <= bottomSpace, Math.round(card.bottom + g), alignedL, wideW, bottomH),
    mk('left', leftSpace, leftSpace >= SIDE_MIN_WIDTH && sideFits, sideTop, Math.round(card.left - g - leftW), leftW, sideH),
    mk('right', rightSpace, rightSpace >= SIDE_MIN_WIDTH && sideFits, sideTop, Math.round(card.right + g), rightW, sideH),
  ];
}

export function choosePlacement(card: CardRect, natural: NaturalHeights, vp: ViewportSize): OverlayPlacement & { side: Side } {
  const m = VIEWPORT_MARGIN;
  const candidates = buildCandidates(card, natural, vp);
  const fitting = candidates.filter((c) => c.fits);
  const best = (fitting.length > 0 ? fitting : candidates).reduce((a, b) => (b.space > a.space ? b : a));
  const width = Math.round(clamp(best.placement.width, 1, Math.max(1, vp.vw - m * 2)));
  const maxHeight = Math.round(clamp(best.placement.maxHeight, 1, Math.max(1, vp.vh - m * 2)));
  const left = Math.round(clamp(best.placement.left, m, Math.max(m, vp.vw - m - width)));
  const menuTop = Math.round(clamp(best.menuTop, m, Math.max(m, vp.vh - m - maxHeight)));
  return { left, top: menuTop + maxHeight + CARD_GAP, width, maxHeight, side: best.side };
}

function isDropdownEntry(el: Element): boolean {
  const s = window.getComputedStyle(el);
  return s.position === 'absolute' && s.bottom !== 'auto' && s.left === '0px' && s.right === '0px';
}

function measureNaturalHeight(host: HTMLElement, entry: HTMLElement, width: number, cap: number): number {
  const prevW = host.style.width;
  const prevCap = host.style.getPropertyValue('--dci-overlay-maxh');
  try {
    host.style.width = `${Math.max(1, Math.round(width))}px`;
    host.style.setProperty('--dci-overlay-maxh', `${cap}px`);
    return Math.round(clamp(entry.getBoundingClientRect().height, 1, cap));
  } finally {
    host.style.width = prevW;
    if (prevCap === '') host.style.removeProperty('--dci-overlay-maxh');
    else host.style.setProperty('--dci-overlay-maxh', prevCap);
  }
}

function resetHost(host: HTMLElement): void {
  host.removeAttribute('data-mode');
  Object.assign(host.style, { left: '0px', top: '0px', width: '0px', visibility: 'hidden' });
  host.style.setProperty('--dci-overlay-maxh', `${MENU_MAX_HEIGHT}px`);
}

const samePlacement = (a: OverlayPlacement | null, b: OverlayPlacement): boolean =>
  a !== null && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1
    && Math.abs(a.width - b.width) < 1 && Math.abs(a.maxHeight - b.maxHeight) < 1;

function applyFixedPosition(host: HTMLElement, targetLeft: number, targetTop: number): void {
  let left = targetLeft;
  let top = targetTop;
  Object.assign(host.style, { left: `${left}px`, top: `${top}px` });
  for (let pass = 0; pass < 2; pass += 1) {
    const r = host.getBoundingClientRect();
    const dx = Math.round(r.left - targetLeft);
    const dy = Math.round(r.top - targetTop);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) break;
    Object.assign(host.style, { left: `${(left -= dx)}px`, top: `${(top -= dy)}px` });
  }
}

export function useAdaptiveOverlayHost(
  hostRef: RefObject<HTMLElement | null>,
  cardRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  const appliedRef = useRef<OverlayPlacement | null>(null);
  const naturalRef = useRef<NaturalCache | null>(null);
  const modeRef = useRef<'dd' | 'plain' | 'idle'>('idle');

  useLayoutEffect(() => {
    const clearRefs = (): void => { appliedRef.current = null; naturalRef.current = null; modeRef.current = 'idle'; };
    const host = enabled ? hostRef.current : null;
    if (!host) { clearRefs(); return undefined; }

    let frame = 0;
    let disposed = false;
    const observed: [HTMLElement | null, HTMLElement | null] = [null, null];
    let ro: ResizeObserver | null = null;
    const setMode = (mode: 'dd' | 'plain' | 'idle'): void => {
      if (modeRef.current === mode) return;
      modeRef.current = mode;
      if (mode === 'idle') host.removeAttribute('data-mode');
      else host.dataset.mode = mode;
    };

    const recalc = (): void => {
      if (disposed) return;
      const card = cardRef.current;
      const children = Array.from(host.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
      const entry = children.find(isDropdownEntry) ?? null;
      if (ro) {
        [card, entry].forEach((next, i) => {
          if (observed[i] === next) return;
          if (observed[i]) ro!.unobserve(observed[i]!);
          observed[i] = next;
          if (next) ro!.observe(next);
        });
      }
      if (!entry || !card) {
        children.forEach((c) => c.removeAttribute('data-dci-overlay-dd'));
        if (!entry && children.length > 0) {
          setMode('plain');
          delete host.dataset.placement;
          const cr = card?.getBoundingClientRect();
          if (cr && cr.width >= 1 && cr.height >= 1) {
            Object.assign(host.style, { width: `${Math.round(cr.width)}px`, visibility: 'visible' });
            applyFixedPosition(host, Math.round(cr.left), Math.round(cr.top));
          } else Object.assign(host.style, { left: '0px', top: '0px', width: '0px', visibility: 'visible' });
        } else {
          setMode('idle');
          resetHost(host);
          if (!entry) delete host.dataset.placement;
        }
        appliedRef.current = null;
        return;
      }
      const r = card.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) { host.style.visibility = 'hidden'; return; }
      setMode('dd');
      children.forEach((c) => c.toggleAttribute('data-dci-overlay-dd', c === entry));

      const vp: ViewportSize = { vw: window.innerWidth, vh: window.innerHeight };
      const cap = entry.hasAttribute('data-trigger-menu') ? MENU_MAX_HEIGHT : POPUP_MAX_HEIGHT;
      const wideW = Math.min(r.width, vp.vw - VIEWPORT_MARGIN * 2);
      const sideW = Math.min(wideW, SIDE_MAX_WIDTH);
      let cached = naturalRef.current;
      if (!cached || cached.cap !== cap || Math.abs(cached.wideWidth - wideW) >= 1) {
        naturalRef.current = cached = { wide: measureNaturalHeight(host, entry, wideW, cap), side: null, wideWidth: wideW, sideWidth: sideW, cap };
      }
      const fitsTB = Math.min(cached.wide, cap) <= Math.max(r.top, vp.vh - r.bottom) - CARD_GAP - VIEWPORT_MARGIN;
      let sideH = cached.side;
      if (!fitsTB && (sideH === null || Math.abs(cached.sideWidth - sideW) >= 1)) {
        sideH = Math.abs(sideW - wideW) < 1 ? cached.wide : measureNaturalHeight(host, entry, sideW, cap);
        naturalRef.current = cached = { ...cached, side: sideH, sideWidth: sideW };
      }
      const placed = choosePlacement(r, { wide: cached.wide, side: sideH ?? cached.wide, wideWidth: cached.wideWidth, sideWidth: sideW, cap }, vp);
      if (!samePlacement(appliedRef.current, placed)) {
        appliedRef.current = placed;
        host.dataset.placement = placed.side;
        Object.assign(host.style, { width: `${placed.width}px`, visibility: 'visible' });
        host.style.setProperty('--dci-overlay-maxh', `${placed.maxHeight}px`);
        applyFixedPosition(host, placed.left, placed.top);
      }
    };

    const schedule = (): void => { if (!disposed && frame === 0) frame = window.requestAnimationFrame(() => { frame = 0; recalc(); }); };
    const invalidate = (): void => { naturalRef.current = null; schedule(); };
    ro = typeof ResizeObserver === 'function'
      ? new ResizeObserver((es) => { if (es.some((e) => e.target === observed[1])) naturalRef.current = null; schedule(); })
      : null;
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(invalidate) : null;
    mo?.observe(host, { childList: true, subtree: true });
    window.addEventListener('resize', invalidate);
    window.addEventListener('scroll', schedule, true);
    const unsubFloat = subscribeFloatMotion(schedule);
    resetHost(host);
    schedule();
    return () => {
      disposed = true;
      if (frame !== 0) window.cancelAnimationFrame(frame);
      ro?.disconnect();
      mo?.disconnect();
      unsubFloat();
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('scroll', schedule, true);
      Array.from(host.children).forEach((c) => c.removeAttribute('data-dci-overlay-dd'));
      host.removeAttribute('data-mode');
      delete host.dataset.placement;
      Object.assign(host.style, { left: '', top: '', width: '', visibility: '' });
      host.style.removeProperty('--dci-overlay-maxh');
      clearRefs();
    };
  }, [enabled, hostRef, cardRef]);
}
