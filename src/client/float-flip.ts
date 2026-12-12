/**
 * 模式切换（normal ↔ float / side）全场景 GPU 合成层丝滑过渡编排器：
 *
 * 几何计算与 DOM 锚点发现位于 `float-flip-geom.ts`，本模块负责捕获快照、
 * 在 Frame 0/1 钉死首帧位移、并在下一帧空闲后统一启动 WAAPI 动画与收尾清理。
 */

import {
  DEFAULT_MAX_FLIP_DELTA_PX,
  FLIP_EASING,
  MIN_FLIP_DELTA_PX,
  SEAT_ENTERING_ATTR,
  SEAT_SCALE_VAR,
  SNAPSHOT_TTL_MS,
  computeDockCardDelta,
  computeFlipDelta,
  computeFlipDuration,
  computeSeatEnterScale,
  findToBottomSlot,
  findVisibleChatAnchor,
  readRectBox,
  resolveFlipTarget,
  resolveSeat,
  type DockCardDelta,
  type RectBox,
  type TransitionMode,
} from './float-flip-geom';
import { prefersReducedMotion } from './util';

export {
  computeDockCardDelta,
  computeFlipDelta,
  computeFlipDuration,
  computeSeatEnterScale,
  type DockCardDelta,
  type RectBox,
  type TransitionMode,
};

interface ChatFlipSnapshot {
  anchor: HTMLElement;
  target: HTMLElement;
  scroller: HTMLElement | null;
  seat: HTMLElement;
  beforeTop: number;
  beforeSeatRect: RectBox;
  beforeToBottomEl: HTMLElement | null;
  beforeToBottomTop: number | null;
  floatingCardRect: RectBox | null;
  capturedAt: number;
}

interface ActiveTransition {
  seat: HTMLElement;
  epoch: number;
  rafId: number;
  observer: ResizeObserver | null;
  anims: Animation[];
  chatTarget: HTMLElement | null;
  toBottomEl: HTMLElement | null;
  seatEl: HTMLElement | null;
  cardEl: HTMLElement | null;
  veilEl: HTMLElement | null;
}

const pendingFlips = new Map<HTMLElement, ChatFlipSnapshot>();
let lastPendingSeat: HTMLElement | null = null;
const activeTransitions = new Map<HTMLElement, ActiveTransition>();
let transitionEpoch = 0;

function clearActiveTransition(seat: HTMLElement): void {
  const cur = activeTransitions.get(seat);
  if (!cur) return;
  activeTransitions.delete(seat);
  if (cur.rafId !== 0) window.cancelAnimationFrame(cur.rafId);
  cur.observer?.disconnect();
  for (const anim of cur.anims) {
    try {
      anim.cancel();
    } catch {
      /* 忽略已结束动画的 cancel 异常 */
    }
  }
  if (cur.chatTarget) {
    cur.chatTarget.style.translate = '';
    cur.chatTarget.style.willChange = '';
  }
  if (cur.toBottomEl) {
    cur.toBottomEl.style.translate = '';
    cur.toBottomEl.style.willChange = '';
  }
  if (cur.seatEl) {
    cur.seatEl.removeAttribute(SEAT_ENTERING_ATTR);
    cur.seatEl.style.removeProperty(SEAT_SCALE_VAR);
  }
  if (cur.cardEl) {
    cur.cardEl.style.transform = '';
    cur.cardEl.style.transformOrigin = '';
    cur.cardEl.style.opacity = '';
    cur.cardEl.style.willChange = '';
  }
  if (cur.veilEl) {
    cur.veilEl.remove();
  }
}

function clearAllActiveTransitions(): void {
  for (const seat of [...activeTransitions.keys()]) {
    clearActiveTransition(seat);
  }
}

/** 挂载退出 normal 时的瞬时底部幕布（仅当下方有被遮消息将瞬间露出时使用）。 */
function mountExitVeil(scrollerRect: RectBox, beforeSeatRect: RectBox, afterSeatRect: RectBox): {
  root: HTMLDivElement;
  inner: HTMLDivElement;
  height: number;
} | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const height = Math.round(afterSeatRect.top - beforeSeatRect.top);
  if (height < 8 || scrollerRect.width <= 0) return null;
  const root = document.createElement('div');
  root.className = 'dci-chat-veil';
  root.setAttribute('aria-hidden', 'true');
  root.style.left = `${scrollerRect.left.toFixed(1)}px`;
  root.style.top = `${beforeSeatRect.top.toFixed(1)}px`;
  root.style.width = `${scrollerRect.width.toFixed(1)}px`;
  root.style.height = `${height}px`;

  const inner = document.createElement('div');
  inner.className = 'dci-chat-veil-inner';
  root.appendChild(inner);
  document.body.appendChild(root);
  return { root, inner, height };
}

/**
 * 切换前快照：在 `savePrefs` / `claimSidebarInput` / `carry.release` 之前调用。
 * 记录消息当前真实屏幕位置（若上次过渡未结束，getBoundingClientRect 自动含当前中间位，
 * 实现中途折返 0px 跳变），以及悬浮卡片、底栏、回底按钮的几何。
 */
export function captureChatFlip(seatHint?: Element | null, sessionId?: string): void {
  const targetSeat = resolveSeat(seatHint, sessionId);
  if (targetSeat) {
    pendingFlips.delete(targetSeat);
    if (lastPendingSeat === targetSeat) lastPendingSeat = null;
  }
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const seat = targetSeat;
  if (!seat) return;
  const found = findVisibleChatAnchor(seat);
  if (!found) return;
  const target = resolveFlipTarget(found.anchor, seat, found.scroller);
  if (!target) return;

  const toBottomEl = findToBottomSlot(target, seat);
  // 优先读外层 .dci-float 未经 3D 透视投影的 2D 几何，保证开启 3D 悬浮时磁吸归位依然精准。
  const floatShell = document.querySelector<HTMLElement>('.dci-float');
  const floatingCard = floatShell?.querySelector('[data-composer-card="codinput"]') ? floatShell : null;

  pendingFlips.set(seat, {
    anchor: found.anchor,
    target,
    scroller: found.scroller,
    seat,
    beforeTop: found.anchor.getBoundingClientRect().top,
    beforeSeatRect: readRectBox(seat),
    beforeToBottomEl: toBottomEl,
    beforeToBottomTop: toBottomEl ? toBottomEl.getBoundingClientRect().top : null,
    floatingCardRect: floatingCard ? readRectBox(floatingCard) : null,
    capturedAt: performance.now(),
  });
  lastPendingSeat = seat;
}

/**
 * 切换后编排：在 `CodinputBar` 的 `useLayoutEffect` 中调用（首帧绘制之前）。
 */
export function playChatFlip(
  fromMode?: TransitionMode,
  toMode?: TransitionMode,
  seatHint?: Element | null,
  sessionId?: string,
): void {
  const targetSeat = resolveSeat(seatHint, sessionId) ?? lastPendingSeat;
  const snap = targetSeat ? pendingFlips.get(targetSeat) ?? null : null;
  if (targetSeat) {
    pendingFlips.delete(targetSeat);
    if (lastPendingSeat === targetSeat) lastPendingSeat = null;
    clearActiveTransition(targetSeat);
  }
  if (!snap || typeof document === 'undefined' || prefersReducedMotion()) return;
  if (performance.now() - snap.capturedAt > SNAPSHOT_TTL_MS) return;
  if (!snap.anchor.isConnected || !snap.target.isConnected || !snap.seat.isConnected) return;

  const { anchor, target, scroller, seat, beforeTop, beforeSeatRect, beforeToBottomEl, beforeToBottomTop, floatingCardRect } = snap;
  if (window.getComputedStyle(target).translate !== 'none') return;

  const epoch = ++transitionEpoch;
  const maxAbs = Math.max(DEFAULT_MAX_FLIP_DELTA_PX, Math.round(window.innerHeight * 0.85));
  const afterSeatRect = readRectBox(seat);
  const seatDelta = afterSeatRect.height - beforeSeatRect.height;
  const enteringNormal = toMode === 'normal' || (toMode === undefined && seatDelta > MIN_FLIP_DELTA_PX);
  const leavingNormal = fromMode === 'normal' || (fromMode === undefined && seatDelta < -MIN_FLIP_DELTA_PX);

  const state: ActiveTransition = {
    seat,
    epoch,
    rafId: 0,
    observer: null,
    anims: [],
    chatTarget: null,
    toBottomEl: null,
    seatEl: null,
    cardEl: null,
    veilEl: null,
  };
  activeTransitions.set(seat, state);

  const pinChat = (delta: number): void => {
    if (delta === 0) return;
    target.style.willChange = 'translate';
    target.style.translate = `0px ${delta.toFixed(1)}px`;
    state.chatTarget = target;
  };

  const pinToBottom = (): void => {
    if (!beforeToBottomEl || !beforeToBottomEl.isConnected || beforeToBottomTop === null) return;
    const prev = beforeToBottomEl.style.translate;
    if (prev) beforeToBottomEl.style.translate = '';
    const d = computeFlipDelta(beforeToBottomTop, beforeToBottomEl.getBoundingClientRect().top, maxAbs);
    if (d !== 0) {
      beforeToBottomEl.style.willChange = 'translate';
      beforeToBottomEl.style.translate = `0px ${d.toFixed(1)}px`;
      state.toBottomEl = beforeToBottomEl;
    } else if (prev) {
      beforeToBottomEl.style.willChange = '';
      if (state.toBottomEl === beforeToBottomEl) state.toBottomEl = null;
    }
  };

  const initialChatDelta = computeFlipDelta(beforeTop, anchor.getBoundingClientRect().top, maxAbs);
  pinChat(initialChatDelta);
  pinToBottom();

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
      if (fromMode === 'float' && floatingCardRect) {
        const cd = computeDockCardDelta(floatingCardRect, readRectBox(dockCard));
        if (cd) {
          cardStartTransform = `translate3d(${cd.dx.toFixed(1)}px, ${cd.dy.toFixed(1)}px, 0) scale(${cd.scale.toFixed(4)})`;
          dockCard.style.transformOrigin = '50% 100%';
          dockCard.style.willChange = 'transform';
          dockCard.style.transform = cardStartTransform;
          state.cardEl = dockCard;
        }
      } else if (fromMode === 'side') {
        cardStartTransform = 'scale(0.965)';
        cardFadeIn = true;
        dockCard.style.transformOrigin = '50% 100%';
        dockCard.style.willChange = 'transform, opacity';
        dockCard.style.transform = cardStartTransform;
        dockCard.style.opacity = '0';
        state.cardEl = dockCard;
      }
    }
  }

  let veil: { root: HTMLDivElement; inner: HTMLDivElement; height: number } | null = null;
  if (leavingNormal && scroller) {
    const vacated = beforeSeatRect.height - afterSeatRect.height;
    if (vacated > Math.abs(initialChatDelta) + 8) {
      veil = mountExitVeil(readRectBox(scroller), beforeSeatRect, afterSeatRect);
      if (veil) state.veilEl = veil.root;
    }
  }

  let launched = false;
  const launchAnimations = (): void => {
    if (launched || activeTransitions.get(seat) !== state) return;
    launched = true;
    if (state.rafId !== 0) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    state.observer?.disconnect();
    state.observer = null;
    if (!anchor.isConnected || !target.isConnected || !seat.isConnected) {
      clearActiveTransition(seat);
      return;
    }

    target.style.translate = '';
    const chatDelta = computeFlipDelta(beforeTop, anchor.getBoundingClientRect().top, maxAbs);

    let btnDelta = 0;
    if (beforeToBottomEl && beforeToBottomEl.isConnected && beforeToBottomTop !== null) {
      beforeToBottomEl.style.translate = '';
      btnDelta = computeFlipDelta(beforeToBottomTop, beforeToBottomEl.getBoundingClientRect().top, maxAbs);
    }

    const latestSeatRect = seat.getBoundingClientRect();
    const latestSeatDelta = latestSeatRect.height - beforeSeatRect.height;
    const distance = Math.max(Math.abs(chatDelta), Math.abs(latestSeatDelta), Math.abs(btnDelta));
    const duration = computeFlipDuration(distance);
    const timing: KeyframeAnimationOptions = { duration, easing: FLIP_EASING };

    const pushAnim = (el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions = timing): void => {
      if (typeof el.animate !== 'function') return;
      try {
        state.anims.push(el.animate(keyframes, opts));
      } catch {
        /* 忽略不支持特定 WAAPI 选项的环境 */
      }
    };

    if (chatDelta !== 0) {
      target.style.willChange = 'translate';
      state.chatTarget = target;
      pushAnim(target, [{ translate: `0px ${chatDelta.toFixed(1)}px` }, { translate: '0px 0px' }]);
    } else if (state.chatTarget === target) {
      target.style.willChange = '';
      state.chatTarget = null;
    }

    if (beforeToBottomEl && btnDelta !== 0) {
      beforeToBottomEl.style.willChange = 'translate';
      state.toBottomEl = beforeToBottomEl;
      pushAnim(beforeToBottomEl, [{ translate: `0px ${btnDelta.toFixed(1)}px` }, { translate: '0px 0px' }]);
    } else if (state.toBottomEl) {
      state.toBottomEl.style.willChange = '';
      state.toBottomEl = null;
    }

    if (state.seatEl && seatScale0 < 0.99) {
      seat.style.setProperty(SEAT_SCALE_VAR, '1');
      pushAnim(
        seat,
        [{ transform: `scaleY(${seatScale0.toFixed(4)})` }, { transform: 'scaleY(1)' }],
        { duration, easing: FLIP_EASING, pseudoElement: '::before' },
      );
    }

    if (state.cardEl && cardStartTransform) {
      const card = state.cardEl;
      card.style.transform = '';
      card.style.opacity = '';
      if (cardFadeIn) {
        pushAnim(card, [
          { transform: cardStartTransform, opacity: 0 },
          { transform: 'scale(1)', opacity: 1 },
        ]);
      } else {
        pushAnim(card, [
          { transform: cardStartTransform },
          { transform: 'translate3d(0px, 0px, 0px) scale(1)' },
        ]);
      }
    }

    if (veil) {
      const latestVacated = beforeSeatRect.height - latestSeatRect.height;
      const veilValid =
        veil.root.isConnected &&
        veil.inner.isConnected &&
        (scroller?.isConnected ?? false) &&
        latestVacated > Math.abs(chatDelta) + 8;
      if (veilValid) {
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

    if (state.anims.length === 0) {
      clearActiveTransition(seat);
      return;
    }

    void Promise.allSettled(state.anims.map((anim) => anim.finished)).then(() => {
      if (activeTransitions.get(seat) === state && transitionEpoch === epoch) {
        clearActiveTransition(seat);
      }
    });
  };

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      ro.disconnect();
      if (state.observer === ro) state.observer = null;
      if (launched || activeTransitions.get(seat) !== state) return;
      if (!anchor.isConnected || !target.isConnected || !seat.isConnected) {
        clearActiveTransition(seat);
        return;
      }
      target.style.translate = '';
      const d = computeFlipDelta(beforeTop, anchor.getBoundingClientRect().top, maxAbs);
      if (d !== 0) {
        pinChat(d);
      } else if (state.chatTarget === target) {
        target.style.willChange = '';
        state.chatTarget = null;
      }
      pinToBottom();
      if (state.rafId !== 0) window.cancelAnimationFrame(state.rafId);
      state.rafId = window.requestAnimationFrame(() => {
        state.rafId = 0;
        launchAnimations();
      });
    });
    state.observer = ro;
    ro.observe(seat);
    state.rafId = window.requestAnimationFrame(() => {
      if (launched || activeTransitions.get(seat) !== state) return;
      state.rafId = window.requestAnimationFrame(() => {
        state.rafId = 0;
        launchAnimations();
      });
    });
  } else {
    state.rafId = window.requestAnimationFrame(() => {
      state.rafId = 0;
      launchAnimations();
    });
  }
}

/** 组件卸载或会话切换时清理残留快照与动画（无参时清理全部，供插件卸载回收）。 */
export function cancelChatFlip(seatHint?: Element | null, sessionId?: string): void {
  if (seatHint === undefined && sessionId === undefined) {
    pendingFlips.clear();
    lastPendingSeat = null;
    clearAllActiveTransitions();
    return;
  }
  const seat = resolveSeat(seatHint, sessionId);
  if (seat) {
    pendingFlips.delete(seat);
    if (lastPendingSeat === seat) lastPendingSeat = null;
    clearActiveTransition(seat);
  }
}
