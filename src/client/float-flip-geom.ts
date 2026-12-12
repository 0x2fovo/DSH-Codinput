/**
 * 模式切换（normal ↔ float / side）FLIP 几何计算与 DOM 锚点发现（纯计算 + 只读 DOM 查询）。
 */

import { clamp } from './util';

export const MIN_FLIP_DELTA_PX = 2;
export const DEFAULT_MAX_FLIP_DELTA_PX = 520;
export const SNAPSHOT_TTL_MS = 600;
export const FLIP_MIN_DURATION_MS = 240;
export const FLIP_MAX_DURATION_MS = 380;
/** Expo-Out（Apple/Linear 同款）：起手跟手无迟滞，末段超长柔刹，彻底消除急停顿挫。 */
export const FLIP_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const SEAT_ENTERING_ATTR = 'data-dci-seat-entering';
export const SEAT_SCALE_VAR = '--dci-seat-scale';

export type TransitionMode = 'normal' | 'float' | 'side';

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DockCardDelta {
  dx: number;
  dy: number;
  scale: number;
}

export function readRectBox(el: Element): RectBox {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** 纯位移计算：忽略亚像素抖动与异常大跳变。 */
export function computeFlipDelta(
  beforeTop: number,
  afterTop: number,
  maxAbs: number = DEFAULT_MAX_FLIP_DELTA_PX,
): number {
  if (!Number.isFinite(beforeTop) || !Number.isFinite(afterTop)) return 0;
  const delta = beforeTop - afterTop;
  const abs = Math.abs(delta);
  if (abs < MIN_FLIP_DELTA_PX || abs > maxAbs) return 0;
  return delta;
}

/** 距离自适应时长（240–380ms）：小位移干脆、大位移（拉高编辑器）有充足缓冲。 */
export function computeFlipDuration(distancePx: number): number {
  if (!Number.isFinite(distancePx) || distancePx <= 0) return 260;
  return Math.round(clamp(220 + Math.sqrt(Math.abs(distancePx)) * 9, FLIP_MIN_DURATION_MS, FLIP_MAX_DURATION_MS));
}

/** 进入 normal 时 `composerSeat::before` 底板初始纵向缩放比（严格落在 (0, 1]，不产生溢出）。 */
export function computeSeatEnterScale(beforeHeight: number, afterHeight: number): number {
  if (!Number.isFinite(beforeHeight) || !Number.isFinite(afterHeight) || afterHeight <= 0) return 1;
  if (afterHeight - beforeHeight < MIN_FLIP_DELTA_PX) return 1;
  return clamp(Math.max(0, beforeHeight) / afterHeight, 0.02, 1);
}

/**
 * 悬浮归位（float → normal）卡片磁吸起止偏移：
 * 按中心 X + 顶边 Y 对齐；`dy` 上限钳至 `0`、`scale` 上限钳至 `1`（配合底缘原点），
 * 确保归位卡片动画期间绝不向下越出 `.composerSeat` 底边，避免撑大 `.scrollBody.scrollHeight`
 * 触发宿主二次跳滚。
 */
export function computeDockCardDelta(before: RectBox, after: RectBox): DockCardDelta | null {
  if (
    !Number.isFinite(before.left) ||
    !Number.isFinite(before.top) ||
    !Number.isFinite(before.width) ||
    !Number.isFinite(after.left) ||
    !Number.isFinite(after.top) ||
    !Number.isFinite(after.width) ||
    after.width <= 0
  ) {
    return null;
  }
  const beforeCx = before.left + before.width / 2;
  const afterCx = after.left + after.width / 2;
  const dx = clamp(beforeCx - afterCx, -320, 320);
  const dy = clamp(before.top - after.top, -280, 0);
  const scale = clamp(before.width / after.width, 0.92, 1);
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.01) return null;
  return { dx, dy, scale };
}

function isScrollableY(el: HTMLElement): boolean {
  const oy = window.getComputedStyle(el).overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
}

function hasLayoutBox(el: HTMLElement): boolean {
  return window.getComputedStyle(el).display !== 'contents';
}

/** 按会话 id 定位对应会话面板的 composerSeat（兼容主会话与嵌套会话）。 */
export function resolveSeat(seatHint?: Element | null, sessionId?: string): HTMLElement | null {
  const fromHint = seatHint?.closest<HTMLElement>('[data-composer-seat]');
  if (fromHint) return fromHint;
  if (sessionId) {
    const panels = document.querySelectorAll<HTMLElement>('[data-conversation-session]');
    for (let i = 0; i < panels.length; i += 1) {
      if (panels[i].dataset.conversationSession === sessionId) {
        const seat = panels[i].querySelector<HTMLElement>('[data-composer-seat]');
        if (seat) return seat;
      }
    }
  }
  return document.querySelector<HTMLElement>('[data-composer-seat]');
}

/**
 * 解析聊天区 FLIP 目标容器（绝不命中 `display: contents` 的 slot 锚点）：
 * 1. 在共享滚动容器 `[data-conversation-scroll]` 下，从 `[data-chat-flow]` 向上找
 *    `overflow-y: clip` 的 `.root` 包装层——变换 `.root` 自身可避免正向位移被 `.root`
 *    裁切，同时不包裹同级 `TurnNavigator` 与回底浮动按钮（保持它们 `position: sticky`）；
 * 2. 若宿主结构不同，退回到 `[data-chat-flow]` 或独立滚动容器下第一个有盒子的内容根。
 */
export function resolveFlipTarget(anchor: HTMLElement, seat: Element, scroller: HTMLElement | null): HTMLElement | null {
  if (scroller) {
    const flow = anchor.closest<HTMLElement>('[data-chat-flow]');
    const start = flow && scroller.contains(flow) && !flow.contains(seat) ? flow : anchor;
    let fallback: HTMLElement | null = hasLayoutBox(start) && !start.contains(seat) ? start : null;
    let cur: HTMLElement | null = start.parentElement;
    while (cur && cur !== scroller && cur !== document.body) {
      if (cur.contains(seat)) break;
      if (hasLayoutBox(cur)) {
        const cs = window.getComputedStyle(cur);
        // 命中宿主 ChatView `.root`（overflow-y: clip，单子包裹 .scroll）
        if (cs.overflowY === 'clip' && cur.childElementCount === 1) {
          return cur;
        }
        if (!fallback) fallback = cur;
      }
      cur = cur.parentElement;
    }
    return fallback;
  }

  // 非共享滚动容器（旧宿主/独立视图）：向上找不含 seat 的可滚容器，取其直接内容子层。
  let ownScroller: HTMLElement | null = null;
  let cur: HTMLElement | null = anchor.parentElement;
  while (cur && cur !== document.body) {
    if (!cur.contains(seat) && isScrollableY(cur)) {
      ownScroller = cur;
      break;
    }
    cur = cur.parentElement;
  }
  if (ownScroller) {
    let direct: HTMLElement | null = anchor;
    while (direct && direct.parentElement !== ownScroller) direct = direct.parentElement;
    if (direct && !direct.contains(seat) && hasLayoutBox(direct)) return direct;
  }

  // 兜底：最近一个有真实布局盒且不含 seat 的祖先。
  let parent = anchor.parentElement;
  while (parent && parent !== document.body) {
    if (!parent.contains(seat) && hasLayoutBox(parent)) return parent;
    parent = parent.parentElement;
  }
  return null;
}

/** 查找与聊天根层 `.root` 同级的回底浮动按钮容器（`.toBottomSlot`），不依赖构建哈希类名。 */
export function findToBottomSlot(target: HTMLElement, seat: Element): HTMLElement | null {
  const next = target.nextElementSibling;
  if (!(next instanceof HTMLElement) || next.contains(seat)) return null;
  if (!next.querySelector('button')) return null;
  const pos = window.getComputedStyle(next).position;
  if (pos !== 'sticky' && pos !== 'absolute') return null;
  return next;
}

function readAnchorRect(el: HTMLElement, seat: HTMLElement): DOMRect | null {
  if (seat.contains(el) || el.hasAttribute('hidden')) return null;
  const r = el.getBoundingClientRect();
  return r.height >= 4 ? r : null;
}

/**
 * 查找与输入座同属一个会话面板、当前视口内最靠下的一条可见消息。
 * 用二分查找定位到 `visibleBottom` 附近，避免长对话向上翻看历史时对屏外消息逐一做布局读取。
 */
export function findVisibleChatAnchor(
  seat: HTMLElement,
): { anchor: HTMLElement; scroller: HTMLElement | null } | null {
  const scroller = seat.closest<HTMLElement>('[data-conversation-scroll]');
  // Hero 新会话态或 composer overlay 视图（如 Trajectory）无常规聊天流，直接跳过。
  const contentRoot = seat.closest<HTMLElement>('[data-conversation-content]');
  if (contentRoot?.dataset.contentPhase === 'hero') return null;
  if (scroller?.querySelector('[data-conversation-composer-overlay]')) return null;

  const flow = scroller?.querySelector<HTMLElement>('[data-chat-flow]') ?? null;
  let searchRoot: ParentNode | null = flow ?? scroller;
  if (!searchRoot) {
    let pane: HTMLElement | null = seat.parentElement;
    for (let depth = 0; depth < 6 && pane && pane !== document.body; depth += 1) {
      if (pane.querySelector('[data-chat-flow-kind], [data-chat-group-key]')) {
        searchRoot = pane;
        break;
      }
      pane = pane.parentElement;
    }
  }
  if (!searchRoot) return null;

  const items = searchRoot.querySelectorAll<HTMLElement>('[data-chat-flow-kind], [data-chat-group-key]');
  if (items.length === 0) return null;

  const vpRect = scroller?.getBoundingClientRect();
  const vpTop = vpRect ? vpRect.top : 0;
  const vpBottom = vpRect ? vpRect.bottom : window.innerHeight;
  const seatTop = seat.getBoundingClientRect().top;
  const visibleBottom = Math.min(vpBottom, seatTop > vpTop + 20 ? seatTop : vpBottom);

  let lo = 0;
  let hi = items.length - 1;
  let lastBeforeBottom = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    let probe = -1;
    let probeRect: DOMRect | null = null;
    for (let offset = 0; mid - offset >= lo || mid + offset <= hi; offset += 1) {
      const rightIdx = mid + offset;
      if (rightIdx <= hi) {
        const r = readAnchorRect(items[rightIdx], seat);
        if (r) {
          probe = rightIdx;
          probeRect = r;
          break;
        }
      }
      const leftIdx = mid - offset;
      if (offset > 0 && leftIdx >= lo) {
        const r = readAnchorRect(items[leftIdx], seat);
        if (r) {
          probe = leftIdx;
          probeRect = r;
          break;
        }
      }
    }
    if (probe === -1 || !probeRect) break;
    if (probeRect.top < visibleBottom) {
      lastBeforeBottom = probe;
      lo = probe + 1;
    } else {
      hi = probe - 1;
    }
  }

  for (let i = lastBeforeBottom; i >= 0; i -= 1) {
    const r = readAnchorRect(items[i], seat);
    if (!r) continue;
    if (r.bottom <= vpTop) break;
    if (r.top < visibleBottom) return { anchor: items[i], scroller };
  }

  for (let i = Math.max(0, lastBeforeBottom + 1); i < items.length; i += 1) {
    const r = readAnchorRect(items[i], seat);
    if (!r) continue;
    if (r.top >= vpBottom) break;
    if (r.bottom > vpTop) return { anchor: items[i], scroller };
  }

  return null;
}
