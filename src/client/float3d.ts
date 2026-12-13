/**
 * 3D floating card physics & projection engine: spherical orientation, drag inertia + damped spring,
 * dynamic lighting/glare CSS variables, and inverse homography for pointer unprojection.
 */
import { clamp } from './util';

export const FLOAT3D_PERSPECTIVE = 1150;
export const MAX_SPHERE_ROT_Y = 9.5;
export const MAX_SPHERE_ROT_X = 7.5;
export const MAX_SPHERE_Z = 8;
export const DRAG_LIFT_Z = 24;
export const MAX_INERTIA_ROT_Y = 6.5;
export const MAX_INERTIA_ROT_X = 5.5;

const RAD_TO_DEG = 180 / Math.PI;
const ROT_STIFF = 210;
const ROT_DAMP = 22;
const LIFT_STIFF = 240;
const LIFT_DAMP = 26;
const VEL_DECAY = 13;
const VEL_GAIN = 0.0042;

export interface Float3dBox { x: number; y: number; w: number; h: number }
export interface Float3dViewport { vw: number; vh: number }
export interface Float3dTarget { rotX: number; rotY: number; z: number; lift: number }
export interface Float3dSpringState extends Float3dTarget {
  vRotX: number; vRotY: number; vZ: number; vLift: number; velX: number; velY: number; dragging: boolean;
}
export interface Float3dPose extends Float3dTarget {
  shadowX: number; shadowY: number; shadowBlur: number; shadowAlpha: number;
  rimX: number; rimY: number; glareX: number; glareY: number; glareOpacity: number;
}
export interface PlaneHomography {
  readonly m11: number; readonly m12: number; readonly m14: number;
  readonly m21: number; readonly m22: number; readonly m24: number;
  readonly m41: number; readonly m42: number; readonly m44: number;
}

const softCap = (v: number, lim: number): number => (lim <= 0 || v === 0 ? 0 : lim * Math.tanh(v / lim) + 0);
const fin = (v: number): number => (Number.isFinite(v) ? v : 0);

function normalizedOffset(box: Float3dBox, vp: Float3dViewport) {
  const vw = Number.isFinite(vp.vw) ? Math.max(1, vp.vw) : 1;
  const vh = Number.isFinite(vp.vh) ? Math.max(1, vp.vh) : 1;
  const dx = fin(box.x) + fin(box.w) / 2 - vw / 2;
  const dy = fin(box.y) + fin(box.h) / 2 - vh / 2;
  return { vw, vh, dx, dy, nx: clamp(dx / Math.max(1, vw / 2), -1, 1), ny: clamp(dy / Math.max(1, vh / 2), -1, 1) };
}

export function computeSphericalTarget(box: Float3dBox, vp: Float3dViewport): { rotX: number; rotY: number; z: number } {
  const { vw, vh, dx, dy, nx, ny } = normalizedOffset(box, vp);
  const rawRotY = -Math.atan(dx / Math.max(360, vw * 0.95)) * RAD_TO_DEG;
  const rawRotX = Math.atan(dy / Math.max(320, vh * 0.95)) * RAD_TO_DEG;
  const r2 = Math.min(1, nx * nx + ny * ny);
  return {
    rotX: Number.isFinite(rawRotX) ? softCap(rawRotX, MAX_SPHERE_ROT_X) : 0,
    rotY: Number.isFinite(rawRotY) ? softCap(rawRotY, MAX_SPHERE_ROT_Y) : 0,
    z: Number.isFinite(r2) ? MAX_SPHERE_Z * r2 : 0,
  };
}

export function computeDragInertia(velX: number, velY: number): { rotX: number; rotY: number } {
  return { rotX: softCap(-velY * VEL_GAIN, MAX_INERTIA_ROT_X), rotY: softCap(velX * VEL_GAIN, MAX_INERTIA_ROT_Y) };
}

export function createFloat3dState(init?: Partial<Float3dTarget> & { dragging?: boolean }): Float3dSpringState {
  return {
    rotX: init?.rotX ?? 0, rotY: init?.rotY ?? 0, z: init?.z ?? 0, lift: init?.lift ?? 0,
    vRotX: 0, vRotY: 0, vZ: 0, vLift: 0, velX: 0, velY: 0, dragging: init?.dragging ?? false,
  };
}

export function recordDragVelocity(state: Float3dSpringState, dx: number, dy: number, dtSec: number): void {
  const dt = clamp(dtSec, 0.004, 0.1);
  const blend = 1 - Math.exp(-dt * 24);
  state.velX += (clamp(dx / dt, -5000, 5000) - state.velX) * blend;
  state.velY += (clamp(dy / dt, -5000, 5000) - state.velY) * blend;
}

export function computeCombinedTarget(
  box: Float3dBox,
  vp: Float3dViewport,
  state: Pick<Float3dSpringState, 'dragging' | 'velX' | 'velY'>,
  reducedMotion: boolean,
): Float3dTarget {
  const sphere = computeSphericalTarget(box, vp);
  if (reducedMotion || !state.dragging) return { ...sphere, lift: 0 };
  const inertia = computeDragInertia(state.velX, state.velY);
  return { rotX: sphere.rotX + inertia.rotX, rotY: sphere.rotY + inertia.rotY, z: sphere.z + DRAG_LIFT_Z, lift: 1 };
}

/** Advance spring physics by 2 semi-implicit Euler sub-steps; returns true when settled. */
export function stepFloat3dSpring(
  s: Float3dSpringState, box: Float3dBox, vp: Float3dViewport, dtSec: number, reducedMotion: boolean,
): boolean {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 1 / 60, 0.001, 0.05);
  if (reducedMotion) {
    Object.assign(s, computeSphericalTarget(box, vp), { lift: 0, vRotX: 0, vRotY: 0, vZ: 0, vLift: 0, velX: 0, velY: 0 });
    return true;
  }
  const decay = Math.exp(-dt * (s.dragging ? VEL_DECAY : VEL_DECAY * 1.8));
  s.velX = Math.abs(s.velX * decay) < 1 ? 0 : s.velX * decay;
  s.velY = Math.abs(s.velY * decay) < 1 ? 0 : s.velY * decay;

  const t = computeCombinedTarget(box, vp, s, false);
  const h = dt * 0.5;
  for (let i = 0; i < 2; i += 1) {
    s.vRotX += ((t.rotX - s.rotX) * ROT_STIFF - s.vRotX * ROT_DAMP) * h; s.rotX += s.vRotX * h;
    s.vRotY += ((t.rotY - s.rotY) * ROT_STIFF - s.vRotY * ROT_DAMP) * h; s.rotY += s.vRotY * h;
    s.vZ += ((t.z - s.z) * LIFT_STIFF - s.vZ * LIFT_DAMP) * h; s.z += s.vZ * h;
    s.vLift += ((t.lift - s.lift) * LIFT_STIFF - s.vLift * LIFT_DAMP) * h; s.lift += s.vLift * h;
  }
  s.lift = clamp(s.lift, 0, 1.15);

  const settled =
    !s.dragging && s.velX === 0 && s.velY === 0 &&
    Math.abs(s.rotX - t.rotX) < 0.015 && Math.abs(s.rotY - t.rotY) < 0.015 &&
    Math.abs(s.z - t.z) < 0.04 && Math.abs(s.lift - t.lift) < 0.005 &&
    Math.abs(s.vRotX) < 0.05 && Math.abs(s.vRotY) < 0.05 && Math.abs(s.vZ) < 0.1 && Math.abs(s.vLift) < 0.02;
  if (settled) Object.assign(s, t, { vRotX: 0, vRotY: 0, vZ: 0, vLift: 0 });
  return settled;
}

export function poseFromState(
  s: Pick<Float3dSpringState, 'rotX' | 'rotY' | 'z' | 'lift'>, box: Float3dBox, vp: Float3dViewport,
): Float3dPose {
  const { nx, ny } = normalizedOffset(box, vp);
  const lift = clamp(s.lift, 0, 1.15);
  const tilt = Math.hypot(s.rotX, s.rotY);
  return {
    rotX: s.rotX, rotY: s.rotY, z: s.z, lift,
    shadowX: nx * 16 - s.rotY * 0.65,
    shadowY: 12 + ny * 10 + s.rotX * 0.55 + lift * 16,
    shadowBlur: 30 + lift * 24 + tilt * 0.7,
    shadowAlpha: clamp(0.24 + lift * 0.08 + tilt * 0.003, 0.2, 0.38),
    rimX: clamp(-s.rotY * 0.13, -1.3, 1.3),
    rimY: clamp(0.65 + s.rotX * 0.12, -1.1, 1.35),
    glareX: clamp(50 + s.rotY * 3.8, 8, 92),
    glareY: clamp(24 - s.rotX * 3.8, 6, 92),
    glareOpacity: clamp(0.32 + tilt * 0.045 + lift * 0.25, 0.3, 1),
  };
}

const CSS_VARS = [
  '--dci-3d-rx', '--dci-3d-ry', '--dci-3d-tz',
  '--dci-3d-sx', '--dci-3d-sy', '--dci-3d-sblur', '--dci-3d-salpha',
  '--dci-3d-rim-x', '--dci-3d-rim-y', '--dci-3d-gx', '--dci-3d-gy', '--dci-3d-galpha',
] as const;

const poseVarCache = new WeakMap<HTMLElement, string[]>();

export function applyFloat3dPose(el: HTMLElement, p: Float3dPose): void {
  let prev = poseVarCache.get(el);
  if (!prev) poseVarCache.set(el, (prev = new Array<string>(CSS_VARS.length)));
  const vals = [
    `${p.rotX.toFixed(2)}deg`, `${p.rotY.toFixed(2)}deg`, `${p.z.toFixed(2)}px`,
    `${p.shadowX.toFixed(1)}px`, `${p.shadowY.toFixed(1)}px`, `${p.shadowBlur.toFixed(1)}px`,
    p.shadowAlpha.toFixed(3), `${p.rimX.toFixed(2)}px`, `${p.rimY.toFixed(2)}px`,
    `${p.glareX.toFixed(1)}%`, `${p.glareY.toFixed(1)}%`, p.glareOpacity.toFixed(3),
  ];
  for (let i = 0; i < CSS_VARS.length; i += 1) {
    if (prev[i] !== vals[i]) { prev[i] = vals[i]; el.style.setProperty(CSS_VARS[i], vals[i]); }
  }
}

export function clearFloat3dPose(el: HTMLElement): void {
  poseVarCache.delete(el);
  for (const name of CSS_VARS) el.style.removeProperty(name);
}

const MATRIX_RE = /^matrix(3d)?\(\s*([^)]+)\s*\)$/;

export function parseCssTransformPlane(transform: string): PlaneHomography | null {
  const match = MATRIX_RE.exec(transform.trim());
  if (!match) return null;
  const is3d = match[1] === '3d';
  const n = match[2].split(',').map((s) => Number(s.trim()));
  if (n.length !== (is3d ? 16 : 6) || !n.every(Number.isFinite)) return null;
  const p: PlaneHomography = is3d
    ? { m11: n[0], m12: n[1], m14: n[3], m21: n[4], m22: n[5], m24: n[7], m41: n[12], m42: n[13], m44: n[15] }
    : { m11: n[0], m12: n[1], m14: 0, m21: n[2], m22: n[3], m24: 0, m41: n[4], m42: n[5], m44: 1 };
  const identity =
    Math.abs(p.m11 - 1) < 1e-6 && Math.abs(p.m22 - 1) < 1e-6 && Math.abs(p.m44 - 1) < 1e-6 &&
    Math.abs(p.m12) < 1e-6 && Math.abs(p.m21) < 1e-6 && Math.abs(p.m14) < 1e-9 &&
    Math.abs(p.m24) < 1e-9 && Math.abs(p.m41) < 1e-6 && Math.abs(p.m42) < 1e-6;
  return identity ? null : p;
}

const ORIGIN_KEYWORDS: Record<string, number> = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 };

function parseOriginAxis(token: string | undefined, size: number, axis: 'x' | 'y'): number {
  const safe = Number.isFinite(size) ? size : 0;
  if (!token) return safe / 2;
  const lower = token.toLowerCase();
  if (lower in ORIGIN_KEYWORDS && (lower === 'center' || (axis === 'x' ? lower === 'left' || lower === 'right' : lower === 'top' || lower === 'bottom'))) {
    return ORIGIN_KEYWORDS[lower] * safe;
  }
  const num = parseFloat(lower.endsWith('%') ? lower.slice(0, -1) : lower);
  return Number.isFinite(num) ? (lower.endsWith('%') ? (num / 100) * safe : num) : safe / 2;
}

export function parseTransformOrigin(origin: string, fallbackW: number, fallbackH: number): { x: number; y: number } {
  const parts = origin.trim() ? origin.trim().split(/\s+/) : [];
  return { x: parseOriginAxis(parts[0], fallbackW, 'x'), y: parseOriginAxis(parts[1], fallbackH, 'y') };
}

/** Inverse-project a screen point under a CSS 3D transform back onto the unrotated z = 0 plane. */
export function unprojectFloat3dPoint(
  screenX: number, screenY: number, originX: number, originY: number, p: PlaneHomography,
): { x: number; y: number } | null {
  const sx = screenX - originX;
  const sy = screenY - originY;
  const a = p.m11 - sx * p.m14;
  const b = p.m21 - sx * p.m24;
  const e = sx * p.m44 - p.m41;
  const c = p.m12 - sy * p.m14;
  const d = p.m22 - sy * p.m24;
  const f = sy * p.m44 - p.m42;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const u = (e * d - b * f) / det;
  const v = (a * f - e * c) / det;
  const w = p.m14 * u + p.m24 * v + p.m44;
  return Number.isFinite(u) && Number.isFinite(v) && Number.isFinite(w) && w > 1e-6 ? { x: originX + u, y: originY + v } : null;
}
