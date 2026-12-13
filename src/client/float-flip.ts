/**
 * Mode-switch (normal <-> float / side) FLIP geometry, anchor discovery, and WAAPI orchestrator.
 */
import { clamp, prefersReducedMotion } from './util';

const MIN_DELTA = 2;
const DEFAULT_MAX_DELTA = 520;
const SNAPSHOT_TTL_MS = 600;
const FLIP_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SEAT_ENTERING_ATTR = 'data-dci-seat-entering';
const SEAT_SCALE_VAR = '--dci-seat-scale';

export type TransitionMode = 'normal' | 'float' | 'side';
export interface RectBox { left: number; top: number; width: number; height: number }
export interface DockCardDelta { dx: number; dy: number; scale: number }

const readRectBox = (el: Element): RectBox => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};

export function computeFlipDelta(beforeTop: number, afterTop: number, maxAbs = DEFAULT_MAX_DELTA): number {
  if (!Number.isFinite(beforeTop) || !Number.isFinite(afterTop)) return 0;
  const delta = beforeTop - afterTop;
  return Math.abs(delta) < MIN_DELTA || Math.abs(delta) > maxAbs ? 0 : delta;
}

export function computeFlipDuration(distancePx: number): number {
  return !Number.isFinite(distancePx) || distancePx <= 0
    ? 260
    : Math.round(clamp(220 + Math.sqrt(Math.abs(distancePx)) * 9, 240, 380));
}

export function computeSeatEnterScale(beforeH: number, afterH: number): number {
  if (!Number.isFinite(beforeH) || !Number.isFinite(afterH) || afterH <= 0 || afterH - beforeH < MIN_DELTA) return 1;
  return clamp(Math.max(0, beforeH) / afterH, 0.02, 1);
}

/** Magnetic float -> normal card offset; dy <= 0 and scale <= 1 prevent bottom overflow. */
export function computeDockCardDelta(before: RectBox, after: RectBox): DockCardDelta | null {
  if (![before.left, before.top, before.width, after.left, after.top, after.width].every(Number.isFinite) || after.width <= 0) {
    return null;
  }
  const dx = clamp(before.left + before.width / 2 - (after.left + after.width / 2), -320, 320);
  const dy = clamp(before.top - after.top, -280, 0);
  const scale = clamp(before.width / after.width, 0.92, 1);
  return Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.01 ? null : { dx, dy, scale };
}

const hasLayoutBox = (el: HTMLElement): boolean => window.getComputedStyle(el).display !== 'contents';
const isScrollableY = (el: HTMLElement): boolean => /^(auto|scroll|overlay)$/.test(window.getComputedStyle(el).overflowY);

function resolveSeat(seatHint?: Element | null, sessionId?: string): HTMLElement | null {
  const fromHint = seatHint?.closest<HTMLElement>('[data-composer-seat]');
  if (fromHint) return fromHint;
  if (sessionId) {
    for (const p of document.querySelectorAll<HTMLElement>('[data-conversation-session]')) {
      const seat = p.dataset.conversationSession === sessionId ? p.querySelector<HTMLElement>('[data-composer-seat]') : null;
      if (seat) return seat;
    }
  }
  return document.querySelector<HTMLElement>('[data-composer-seat]');
}

function resolveFlipTarget(anchor: HTMLElement, seat: Element, scroller: HTMLElement | null): HTMLElement | null {
  if (scroller) {
    const flow = anchor.closest<HTMLElement>('[data-chat-flow]');
    const start = flow && scroller.contains(flow) && !flow.contains(seat) ? flow : anchor;
    let fallback: HTMLElement | null = hasLayoutBox(start) && !start.contains(seat) ? start : null;
    for (let cur = start.parentElement; cur && cur !== scroller && cur !== document.body && !cur.contains(seat); cur = cur.parentElement) {
      if (!hasLayoutBox(cur)) continue;
      if (window.getComputedStyle(cur).overflowY === 'clip' && cur.childElementCount === 1) return cur;
      fallback ??= cur;
    }
    return fallback;
  }
  let fallback: HTMLElement | null = null;
  for (let cur = anchor.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
    if (cur.contains(seat)) continue;
    if (!fallback && hasLayoutBox(cur)) fallback = cur;
    if (!isScrollableY(cur)) continue;
    let direct: HTMLElement | null = anchor;
    while (direct && direct.parentElement !== cur) direct = direct.parentElement;
    return direct && !direct.contains(seat) && hasLayoutBox(direct) ? direct : fallback;
  }
  return fallback;
}

function findToBottomSlot(target: HTMLElement, seat: Element): HTMLElement | null {
  const next = target.nextElementSibling;
  if (!(next instanceof HTMLElement) || next.contains(seat) || !next.querySelector('button')) return null;
  return /^(sticky|absolute)$/.test(window.getComputedStyle(next).position) ? next : null;
}

function readAnchorRect(el: HTMLElement, seat: HTMLElement): DOMRect | null {
  if (seat.contains(el) || el.hasAttribute('hidden')) return null;
  const r = el.getBoundingClientRect();
  return r.height >= 4 ? r : null;
}

function findVisibleChatAnchor(seat: HTMLElement): { anchor: HTMLElement; scroller: HTMLElement | null } | null {
  const scroller = seat.closest<HTMLElement>('[data-conversation-scroll]');
  if (seat.closest<HTMLElement>('[data-conversation-content]')?.dataset.contentPhase === 'hero') return null;
  if (scroller?.querySelector('[data-conversation-composer-overlay]')) return null;

  let root: ParentNode | null = scroller?.querySelector<HTMLElement>('[data-chat-flow]') ?? scroller;
  for (let d = 0, p = seat.parentElement; !root && d < 6 && p && p !== document.body; d += 1, p = p.parentElement) {
    if (p.querySelector('[data-chat-flow-kind], [data-chat-group-key]')) root = p;
  }
  const items = root?.querySelectorAll<HTMLElement>('[data-chat-flow-kind], [data-chat-group-key]');
  if (!items?.length) return null;

  const vp = scroller?.getBoundingClientRect();
  const vpTop = vp ? vp.top : 0;
  const vpBottom = vp ? vp.bottom : window.innerHeight;
  const seatTop = seat.getBoundingClientRect().top;
  const visBottom = Math.min(vpBottom, seatTop > vpTop + 20 ? seatTop : vpBottom);

  let lo = 0;
  let hi = items.length - 1;
  let lastBefore = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    let probe = -1;
    let rect: DOMRect | null = null;
    for (let off = 0; probe === -1 && (mid - off >= lo || mid + off <= hi); off += 1) {
      for (const idx of off === 0 ? [mid] : [mid + off, mid - off]) {
        if (idx >= lo && idx <= hi && (rect = readAnchorRect(items[idx], seat))) { probe = idx; break; }
      }
    }
    if (probe === -1 || !rect) break;
    if (rect.top < visBottom) { lastBefore = probe; lo = probe + 1; } else hi = probe - 1;
  }
  const scan = (start: number, step: number, stop: (r: DOMRect) => boolean, hit: (r: DOMRect) => boolean) => {
    for (let i = start; i >= 0 && i < items.length; i += step) {
      const r = readAnchorRect(items[i], seat);
      if (!r) continue;
      if (stop(r)) break;
      if (hit(r)) return { anchor: items[i], scroller };
    }
    return null;
  };
  return scan(lastBefore, -1, (r) => r.bottom <= vpTop, (r) => r.top < visBottom) ??
    scan(Math.max(0, lastBefore + 1), 1, (r) => r.top >= vpBottom, (r) => r.bottom > vpTop);
}

interface ChatFlipSnapshot {
  anchor: HTMLElement; target: HTMLElement; scroller: HTMLElement | null; seat: HTMLElement;
  beforeTop: number; beforeSeatRect: RectBox; beforeToBottomEl: HTMLElement | null;
  beforeToBottomTop: number | null; floatingCardRect: RectBox | null; capturedAt: number;
}

interface ActiveTransition {
  seat: HTMLElement; epoch: number; rafId: number; observer: ResizeObserver | null; anims: Animation[];
  chatTarget: HTMLElement | null; toBottomEl: HTMLElement | null;
  seatEl: HTMLElement | null; cardEl: HTMLElement | null; veilEl: HTMLElement | null;
}

const pendingFlips = new Map<HTMLElement, ChatFlipSnapshot>();
let lastPendingSeat: HTMLElement | null = null;
const activeTransitions = new Map<HTMLElement, ActiveTransition>();
let transitionEpoch = 0;

function dropPending(seat: HTMLElement): ChatFlipSnapshot | null {
  const snap = pendingFlips.get(seat) ?? null;
  pendingFlips.delete(seat);
  if (lastPendingSeat === seat) lastPendingSeat = null;
  return snap;
}

function clearActiveTransition(seat: HTMLElement): void {
  const cur = activeTransitions.get(seat);
  if (!cur) return;
  activeTransitions.delete(seat);
  if (cur.rafId !== 0) window.cancelAnimationFrame(cur.rafId);
  cur.observer?.disconnect();
  for (const anim of cur.anims) { try { anim.cancel(); } catch { /* already finished */ } }
  for (const el of [cur.chatTarget, cur.toBottomEl]) if (el) Object.assign(el.style, { translate: '', willChange: '' });
  if (cur.seatEl) { cur.seatEl.removeAttribute(SEAT_ENTERING_ATTR); cur.seatEl.style.removeProperty(SEAT_SCALE_VAR); }
  if (cur.cardEl) Object.assign(cur.cardEl.style, { transform: '', transformOrigin: '', opacity: '', willChange: '' });
  cur.veilEl?.remove();
}

export function captureChatFlip(seatHint?: Element | null, sessionId?: string): void {
  const seat = resolveSeat(seatHint, sessionId);
  if (seat) dropPending(seat);
  if (!seat || typeof document === 'undefined' || prefersReducedMotion()) return;
  const found = findVisibleChatAnchor(seat);
  const target = found ? resolveFlipTarget(found.anchor, seat, found.scroller) : null;
  if (!found || !target) return;

  const toBottomEl = findToBottomSlot(target, seat);
  const floatShell = document.querySelector<HTMLElement>('.dci-float');
  const floatingCard = floatShell?.querySelector('[data-composer-card="codinput"]') ? floatShell : null;
  pendingFlips.set(seat, {
    anchor: found.anchor, target, scroller: found.scroller, seat,
    beforeTop: found.anchor.getBoundingClientRect().top,
    beforeSeatRect: readRectBox(seat),
    beforeToBottomEl: toBottomEl,
    beforeToBottomTop: toBottomEl ? toBottomEl.getBoundingClientRect().top : null,
    floatingCardRect: floatingCard ? readRectBox(floatingCard) : null,
    capturedAt: performance.now(),
  });
  lastPendingSeat = seat;
}

export function playChatFlip(
  fromMode?: TransitionMode, toMode?: TransitionMode, seatHint?: Element | null, sessionId?: string,
): void {
  const targetSeat = resolveSeat(seatHint, sessionId) ?? lastPendingSeat;
  const snap = targetSeat ? dropPending(targetSeat) : null;
  if (targetSeat) clearActiveTransition(targetSeat);
  if (!snap || typeof document === 'undefined' || prefersReducedMotion() || performance.now() - snap.capturedAt > SNAPSHOT_TTL_MS) return;
  const { anchor, target, scroller, seat, beforeTop, beforeSeatRect, beforeToBottomEl, beforeToBottomTop, floatingCardRect } = snap;
  if (!anchor.isConnected || !target.isConnected || !seat.isConnected || window.getComputedStyle(target).translate !== 'none') return;

  const epoch = ++transitionEpoch;
  const maxAbs = Math.max(DEFAULT_MAX_DELTA, Math.round(window.innerHeight * 0.85));
  const afterSeatRect = readRectBox(seat);
  const seatDelta = afterSeatRect.height - beforeSeatRect.height;
  const enteringNormal = toMode === 'normal' || (toMode === undefined && seatDelta > MIN_DELTA);
  const leavingNormal = fromMode === 'normal' || (fromMode === undefined && seatDelta < -MIN_DELTA);
  const state: ActiveTransition = {
    seat, epoch, rafId: 0, observer: null, anims: [],
    chatTarget: null, toBottomEl: null, seatEl: null, cardEl: null, veilEl: null,
  };
  activeTransitions.set(seat, state);

  const measureDeltas = () => {
    target.style.translate = '';
    const chatDelta = computeFlipDelta(beforeTop, anchor.getBoundingClientRect().top, maxAbs);
    let btnDelta = 0;
    if (beforeToBottomEl?.isConnected && beforeToBottomTop !== null) {
      beforeToBottomEl.style.translate = '';
      btnDelta = computeFlipDelta(beforeToBottomTop, beforeToBottomEl.getBoundingClientRect().top, maxAbs);
    }
    return { chatDelta, btnDelta };
  };
  const applyTranslate = (
    el: HTMLElement | null, delta: number, slot: 'chatTarget' | 'toBottomEl', animate?: (e: Element, kf: Keyframe[]) => void,
  ): void => {
    if (el && delta !== 0) {
      el.style.willChange = 'translate';
      state[slot] = el;
      if (animate) animate(el, [{ translate: `0px ${delta.toFixed(1)}px` }, { translate: '0px 0px' }]);
      else el.style.translate = `0px ${delta.toFixed(1)}px`;
    } else if (state[slot]) {
      state[slot].style.willChange = '';
      state[slot] = null;
    }
  };
  const pinAll = (): number => {
    const { chatDelta, btnDelta } = measureDeltas();
    applyTranslate(target, chatDelta, 'chatTarget');
    applyTranslate(beforeToBottomEl, btnDelta, 'toBottomEl');
    return chatDelta;
  };
  const initialChatDelta = pinAll();

  let seatScale0 = 1;
  let cardStartTransform: string | null = null;
  let cardFadeIn = false;
  if (enteringNormal) {
    seatScale0 = computeSeatEnterScale(beforeSeatRect.height, afterSeatRect.height);
    if (seatScale0 < 0.99) {
      seat.setAttribute(SEAT_ENTERING_ATTR, 'true');
      seat.style.setProperty(SEAT_SCALE_VAR, seatScale0.toFixed(4));
      state.seatEl = seat;
    }
    const dockCard = seat.querySelector<HTMLElement>('[data-composer-card="codinput"]');
    if (dockCard) {
      const cd = fromMode === 'float' && floatingCardRect ? computeDockCardDelta(floatingCardRect, readRectBox(dockCard)) : null;
      if (cd) cardStartTransform = `translate3d(${cd.dx.toFixed(1)}px, ${cd.dy.toFixed(1)}px, 0) scale(${cd.scale.toFixed(4)})`;
      else if (fromMode === 'side') { cardStartTransform = 'scale(0.965)'; cardFadeIn = true; }
      if (cardStartTransform) {
        Object.assign(dockCard.style, {
          transformOrigin: '50% 100%', willChange: cardFadeIn ? 'transform, opacity' : 'transform',
          transform: cardStartTransform, ...(cardFadeIn ? { opacity: '0' } : {}),
        });
        state.cardEl = dockCard;
      }
    }
  }

  let veil: { root: HTMLDivElement; inner: HTMLDivElement; height: number } | null = null;
  if (leavingNormal && scroller && document.body && beforeSeatRect.height - afterSeatRect.height > Math.abs(initialChatDelta) + 8) {
    const scRect = readRectBox(scroller);
    const height = Math.round(afterSeatRect.top - beforeSeatRect.top);
    if (height >= 8 && scRect.width > 0) {
      const root = document.createElement('div');
      root.className = 'dci-chat-veil';
      root.setAttribute('aria-hidden', 'true');
      Object.assign(root.style, {
        left: `${scRect.left.toFixed(1)}px`, top: `${beforeSeatRect.top.toFixed(1)}px`,
        width: `${scRect.width.toFixed(1)}px`, height: `${height}px`,
      });
      const inner = root.appendChild(Object.assign(document.createElement('div'), { className: 'dci-chat-veil-inner' }));
      document.body.appendChild(root);
      veil = { root, inner, height };
      state.veilEl = root;
    }
  }

  let launched = false;
  const launchAnimations = (): void => {
    if (launched || activeTransitions.get(seat) !== state) return;
    launched = true;
    if (state.rafId !== 0) { window.cancelAnimationFrame(state.rafId); state.rafId = 0; }
    state.observer?.disconnect();
    state.observer = null;
    if (!anchor.isConnected || !target.isConnected || !seat.isConnected) { clearActiveTransition(seat); return; }

    const { chatDelta, btnDelta } = measureDeltas();
    const latestSeatH = seat.getBoundingClientRect().height;
    const timing: KeyframeAnimationOptions = {
      duration: computeFlipDuration(Math.max(Math.abs(chatDelta), Math.abs(latestSeatH - beforeSeatRect.height), Math.abs(btnDelta))),
      easing: FLIP_EASING,
    };
    const pushAnim = (el: Element, keyframes: Keyframe[], opts = timing): void => {
      if (typeof el.animate !== 'function') return;
      try { state.anims.push(el.animate(keyframes, opts)); } catch { /* ignore unsupported WAAPI option */ }
    };

    applyTranslate(target, chatDelta, 'chatTarget', pushAnim);
    applyTranslate(beforeToBottomEl, btnDelta, 'toBottomEl', pushAnim);
    if (state.seatEl && seatScale0 < 0.99) {
      seat.style.setProperty(SEAT_SCALE_VAR, '1');
      pushAnim(seat, [{ transform: `scaleY(${seatScale0.toFixed(4)})` }, { transform: 'scaleY(1)' }], { ...timing, pseudoElement: '::before' });
    }
    if (state.cardEl && cardStartTransform) {
      Object.assign(state.cardEl.style, { transform: '', opacity: '' });
      pushAnim(state.cardEl, cardFadeIn
        ? [{ transform: cardStartTransform, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }]
        : [{ transform: cardStartTransform }, { transform: 'translate3d(0px, 0px, 0px) scale(1)' }]);
    }
    if (veil) {
      const valid = veil.root.isConnected && veil.inner.isConnected && (scroller?.isConnected ?? false) &&
        beforeSeatRect.height - latestSeatH > Math.abs(chatDelta) + 8;
      if (valid) {
        pushAnim(veil.inner, [
          { transform: 'translate3d(0px, 0px, 0px)', opacity: 1, offset: 0 },
          { transform: `translate3d(0px, ${(veil.height * 0.78).toFixed(1)}px, 0px)`, opacity: 0.72, offset: 0.65 },
          { transform: `translate3d(0px, ${veil.height.toFixed(1)}px, 0px)`, opacity: 0, offset: 1 },
        ]);
      } else {
        veil.root.remove();
        if (state.veilEl === veil.root) state.veilEl = null;
      }
    }
    if (state.anims.length === 0) { clearActiveTransition(seat); return; }
    void Promise.allSettled(state.anims.map((a) => a.finished)).then(() => {
      if (activeTransitions.get(seat) === state && transitionEpoch === epoch) clearActiveTransition(seat);
    });
  };

  const scheduleLaunch = () => {
    if (state.rafId !== 0) window.cancelAnimationFrame(state.rafId);
    state.rafId = window.requestAnimationFrame(() => { state.rafId = 0; launchAnimations(); });
  };
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      ro.disconnect();
      if (state.observer === ro) state.observer = null;
      if (launched || activeTransitions.get(seat) !== state) return;
      if (!anchor.isConnected || !target.isConnected || !seat.isConnected) { clearActiveTransition(seat); return; }
      pinAll(); scheduleLaunch();
    });
    state.observer = ro; ro.observe(seat);
    state.rafId = window.requestAnimationFrame(() => { if (!launched && activeTransitions.get(seat) === state) scheduleLaunch(); });
  } else {
    scheduleLaunch();
  }
}

export function cancelChatFlip(seatHint?: Element | null, sessionId?: string): void {
  if (seatHint === undefined && sessionId === undefined) {
    pendingFlips.clear(); lastPendingSeat = null;
    for (const seat of [...activeTransitions.keys()]) clearActiveTransition(seat);
    return;
  }
  const seat = resolveSeat(seatHint, sessionId);
  if (seat) { dropPending(seat); clearActiveTransition(seat); }
}
