import { clamp } from './util';

export interface DockRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface DockVisualBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type DockHintPhase = 'pulling' | 'idle' | 'armed';
export type DragReleaseOutcome = 'enter-float' | 'dock' | 'cancel-detach' | 'move-float';

const DOCK_ZONE_H = 300;
const DOCK_BOTTOM_PAD = 120;
const DOCK_SIDE_SLOP = 40;
const VISUAL_MARGIN = 12;

const safePos = (v: number): number => (Number.isFinite(v) ? Math.max(1, v) : 1);

/** Bottom dock hit zone: 300px tall above seat bottom + pad, ±40px around seat width. */
export function computeDockZone(seat: DockRect | null, vw: number, vh: number): DockRect {
  const safeW = safePos(vw);
  const safeH = safePos(vh);
  const left = seat && Number.isFinite(seat.left) ? seat.left : 0;
  const right = seat && Number.isFinite(seat.right) ? seat.right : safeW;
  const bottom = Math.min(safeH, (seat && Number.isFinite(seat.bottom) ? seat.bottom : safeH) + DOCK_BOTTOM_PAD);
  return { left: left - DOCK_SIDE_SLOP, right: right + DOCK_SIDE_SLOP, top: Math.max(0, bottom - DOCK_ZONE_H), bottom };
}

export function isPointInDockZone(x: number, y: number, zone: DockRect): boolean {
  return x >= zone.left && x <= zone.right && y >= zone.top && y <= zone.bottom;
}

/** Visual dock outline box aligned to the composer card and lifted above StatsRow when present. */
export function computeDockVisualBox(
  seat: DockRect | null,
  zone: DockRect,
  vw: number,
  vh: number,
  statsTop?: number | null,
): DockVisualBox {
  const safeW = safePos(vw);
  const safeH = safePos(vh);
  const hasSeat = seat !== null && Number.isFinite(seat.left) && Number.isFinite(seat.right);
  const colL = hasSeat ? clamp(seat.left, 0, safeW) : 0;
  const colR = hasSeat ? clamp(seat.right, colL, safeW) : safeW;
  const colW = Math.max(0, colR - colL);
  const prefW = colW > 0 ? Math.min(760, Math.max(220, colW - VISUAL_MARGIN * 2)) : 760;
  const width = Math.round(Math.min(prefW, Math.max(1, safeW - VISUAL_MARGIN * 2)));
  const cx = colW > 0 ? (colL + colR) / 2 : safeW / 2;
  const left = Math.round(clamp(cx - width / 2, VISUAL_MARGIN, Math.max(VISUAL_MARGIN, safeW - width - VISUAL_MARGIN)));
  const height = Math.round(clamp(Math.min(124, zone.bottom - zone.top), 64, Math.max(64, safeH - VISUAL_MARGIN * 2)));
  const defaultBottom = zone.bottom - VISUAL_MARGIN;
  const anchorBottom = typeof statsTop === 'number' && Number.isFinite(statsTop) ? Math.min(defaultBottom, statsTop - 2) : defaultBottom;
  const top = Math.round(clamp(anchorBottom - height, VISUAL_MARGIN, Math.max(VISUAL_MARGIN, safeH - height - VISUAL_MARGIN)));
  return { left, top, width, height };
}

export function resolveDockHintPhase(fromFloat: boolean, inDock: boolean, leftDockOnce: boolean): DockHintPhase {
  if (!inDock) return 'idle';
  return fromFloat || leftDockOnce ? 'armed' : 'pulling';
}

export function resolveReleaseOutcome(fromFloat: boolean, inDock: boolean): DragReleaseOutcome {
  if (inDock) return fromFloat ? 'dock' : 'cancel-detach';
  return fromFloat ? 'move-float' : 'enter-float';
}
