/**
 * 3D 悬浮空间引擎（纯计算 + 阻尼弹簧状态机，零 DOM 以外依赖）：
 *
 * 视觉模型：
 * 1. 固定球心环绕：以视口正中为球心投影点，悬浮卡片贴在面向用户的内凹球面上。
 *    位于视口中央时倾角严格为 0°（代码编辑最清晰）；向四周移动时按真球面
 *    `atan(offset / R)` + `tanh` 柔饱和朝向中心微倾（Y 轴封顶 ±9.5°，X 轴封顶 ±7.5°），
 *    同时附带极轻微的内凹径向 Z 位移。
 * 2. 拖动惯性浮空：抓起拖动时 Z 轴平稳抬起，并随平滑速度矢量产生迎风压边式的
 *    惯性倾摆（前进侧微微下压入 -Z）；松手后由欠阻尼弹簧自然落回球面位姿，
 *    收敛后立即停止 rAF 循环（静止零开销）。
 * 3. 动态光影与反光：基于当前位姿与球心相对位置实时输出投影偏移/模糊/透明度、
 *    内凹边缘高光方向（rim）与随倾角滑动的镜面微高光中心（glare）。
 */

import { clamp } from './util';

/** 3D 透视视距（px，经 FloatingShell 注入 `--dci-3d-perspective` 给 styles/float.ts 的 perspective()）。 */
export const FLOAT3D_PERSPECTIVE = 1150;
/** 球面静止倾角上限（deg）：克制角度以兼顾空间感与编辑器文字清晰度。 */
export const MAX_SPHERE_ROT_Y = 9.5;
export const MAX_SPHERE_ROT_X = 7.5;
/** 球面四周相对中心的最大径向凸出（px）。 */
export const MAX_SPHERE_Z = 8;
/** 拖动抓取时的 Z 轴浮空高度（px）。 */
export const DRAG_LIFT_Z = 24;
/** 拖动速度叠加的最大惯性倾角（deg）。 */
export const MAX_INERTIA_ROT_Y = 6.5;
export const MAX_INERTIA_ROT_X = 5.5;

const RAD_TO_DEG = 180 / Math.PI;
const ROT_STIFFNESS = 210;
const ROT_DAMPING = 22;
const LIFT_STIFFNESS = 240;
const LIFT_DAMPING = 26;
const VELOCITY_DECAY_RATE = 13;
const VELOCITY_GAIN = 0.0042;
const MAX_DT_SEC = 0.05;
const MIN_DT_SEC = 0.001;

export interface Float3dBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Float3dViewport {
  vw: number;
  vh: number;
}

export interface Float3dTarget {
  rotX: number;
  rotY: number;
  z: number;
  lift: number;
}

export interface Float3dSpringState {
  rotX: number;
  rotY: number;
  z: number;
  lift: number;
  vRotX: number;
  vRotY: number;
  vZ: number;
  vLift: number;
  /** 指数平滑后的拖动速度（px/s）。 */
  velX: number;
  velY: number;
  dragging: boolean;
}

export interface Float3dPose {
  rotX: number;
  rotY: number;
  z: number;
  lift: number;
  shadowX: number;
  shadowY: number;
  shadowBlur: number;
  shadowAlpha: number;
  rimX: number;
  rimY: number;
  glareX: number;
  glareY: number;
  glareOpacity: number;
}

function softCap(value: number, limit: number): number {
  if (limit <= 0 || value === 0) return 0;
  return limit * Math.tanh(value / limit) + 0;
}

/** 视口中心相对偏移（归一化到 [-1, 1]）。 */
function normalizedOffset(box: Float3dBox, vp: Float3dViewport): { dx: number; dy: number; nx: number; ny: number } {
  const vw = Number.isFinite(vp.vw) ? Math.max(1, vp.vw) : 1;
  const vh = Number.isFinite(vp.vh) ? Math.max(1, vp.vh) : 1;
  const bx = Number.isFinite(box.x) ? box.x : 0;
  const by = Number.isFinite(box.y) ? box.y : 0;
  const bw = Number.isFinite(box.w) ? box.w : 0;
  const bh = Number.isFinite(box.h) ? box.h : 0;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const dx = cx - vw / 2;
  const dy = cy - vh / 2;
  return {
    dx,
    dy,
    nx: clamp(dx / Math.max(1, vw / 2), -1, 1),
    ny: clamp(dy / Math.max(1, vh / 2), -1, 1),
  };
}

/**
 * 计算以视口中心为固定球心的目标球面朝向：
 * - 卡片在左（dx < 0）→ rotY > 0（右转面向中心）；在右（dx > 0）→ rotY < 0（左转面向中心）；
 * - 卡片在上（dy < 0）→ rotX < 0（下俯面向中心）；在下（dy > 0）→ rotX > 0（上仰面向中心）；
 * - 居中（dx = 0, dy = 0）→ 严格 0°，保证居中编辑时完全平正清晰。
 */
export function computeSphericalTarget(box: Float3dBox, vp: Float3dViewport): { rotX: number; rotY: number; z: number } {
  const vw = Number.isFinite(vp.vw) ? Math.max(1, vp.vw) : 1;
  const vh = Number.isFinite(vp.vh) ? Math.max(1, vp.vh) : 1;
  const { dx, dy, nx, ny } = normalizedOffset(box, vp);
  const radiusX = Math.max(360, vw * 0.95);
  const radiusY = Math.max(320, vh * 0.95);
  const rawRotY = -Math.atan(dx / radiusX) * RAD_TO_DEG;
  const rawRotX = Math.atan(dy / radiusY) * RAD_TO_DEG;
  const r2 = Math.min(1, nx * nx + ny * ny);
  return {
    rotX: Number.isFinite(rawRotX) ? softCap(rawRotX, MAX_SPHERE_ROT_X) : 0,
    rotY: Number.isFinite(rawRotY) ? softCap(rawRotY, MAX_SPHERE_ROT_Y) : 0,
    z: Number.isFinite(r2) ? MAX_SPHERE_Z * r2 : 0,
  };
}

/**
 * 拖动速度 → 惯性倾角（前进侧边缘微微下压入 -Z，松手归零）：
 * - 向右拖（velX > 0）→ rotY > 0；向左拖 → rotY < 0；
 * - 向下拖（velY > 0）→ rotX < 0；向上拖 → rotX > 0。
 */
export function computeDragInertia(velX: number, velY: number): { rotX: number; rotY: number } {
  return {
    rotX: softCap(-velY * VELOCITY_GAIN, MAX_INERTIA_ROT_X),
    rotY: softCap(velX * VELOCITY_GAIN, MAX_INERTIA_ROT_Y),
  };
}

/** 创建弹簧初始态（默认从零位起跳，开启设置时可见平滑入场；若已处于静止也可按需预置）。 */
export function createFloat3dState(initial?: Partial<Float3dTarget> & { dragging?: boolean }): Float3dSpringState {
  return {
    rotX: initial?.rotX ?? 0,
    rotY: initial?.rotY ?? 0,
    z: initial?.z ?? 0,
    lift: initial?.lift ?? 0,
    vRotX: 0,
    vRotY: 0,
    vZ: 0,
    vLift: 0,
    velX: 0,
    velY: 0,
    dragging: initial?.dragging ?? false,
  };
}

/** 注入一次拖动位移采样，指数平滑更新拖动速度（过滤鼠标采样抖动）。 */
export function recordDragVelocity(state: Float3dSpringState, dx: number, dy: number, dtSec: number): void {
  const dt = clamp(dtSec, 0.004, 0.1);
  const instX = clamp(dx / dt, -5000, 5000);
  const instY = clamp(dy / dt, -5000, 5000);
  const blend = 1 - Math.exp(-dt * 24);
  state.velX += (instX - state.velX) * blend;
  state.velY += (instY - state.velY) * blend;
}

/** 合并球面目标 + 拖动浮空与惯性倾角。 */
export function computeCombinedTarget(
  box: Float3dBox,
  vp: Float3dViewport,
  state: Pick<Float3dSpringState, 'dragging' | 'velX' | 'velY'>,
  reducedMotion: boolean,
): Float3dTarget {
  const sphere = computeSphericalTarget(box, vp);
  if (reducedMotion || !state.dragging) {
    return { rotX: sphere.rotX, rotY: sphere.rotY, z: sphere.z, lift: 0 };
  }
  const inertia = computeDragInertia(state.velX, state.velY);
  return {
    rotX: sphere.rotX + inertia.rotX,
    rotY: sphere.rotY + inertia.rotY,
    z: sphere.z + DRAG_LIFT_Z,
    lift: 1,
  };
}

/**
 * 推进一帧弹簧物理（两子步半隐式欧拉，标量内联更新零元组分配，保证大帧间隔下绝对稳定）。
 * 返回 `true` 表示已完全收敛且无需继续调度下一帧 rAF。
 */
export function stepFloat3dSpring(
  state: Float3dSpringState,
  box: Float3dBox,
  vp: Float3dViewport,
  dtSec: number,
  reducedMotion: boolean,
): boolean {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 1 / 60, MIN_DT_SEC, MAX_DT_SEC);
  if (reducedMotion) {
    const sphere = computeSphericalTarget(box, vp);
    state.rotX = sphere.rotX;
    state.rotY = sphere.rotY;
    state.z = sphere.z;
    state.lift = 0;
    state.vRotX = 0;
    state.vRotY = 0;
    state.vZ = 0;
    state.vLift = 0;
    state.velX = 0;
    state.velY = 0;
    return true;
  }

  // 拖动中途停手时速度指数衰减，避免悬停不动时惯性角卡住不回正。
  const decay = Math.exp(-dt * (state.dragging ? VELOCITY_DECAY_RATE : VELOCITY_DECAY_RATE * 1.8));
  state.velX *= decay;
  state.velY *= decay;
  if (Math.abs(state.velX) < 1) state.velX = 0;
  if (Math.abs(state.velY) < 1) state.velY = 0;

  const target = computeCombinedTarget(box, vp, state, false);
  const subDt = dt * 0.5;
  for (let i = 0; i < 2; i += 1) {
    state.vRotX += ((target.rotX - state.rotX) * ROT_STIFFNESS - state.vRotX * ROT_DAMPING) * subDt;
    state.rotX += state.vRotX * subDt;

    state.vRotY += ((target.rotY - state.rotY) * ROT_STIFFNESS - state.vRotY * ROT_DAMPING) * subDt;
    state.rotY += state.vRotY * subDt;

    state.vZ += ((target.z - state.z) * LIFT_STIFFNESS - state.vZ * LIFT_DAMPING) * subDt;
    state.z += state.vZ * subDt;

    state.vLift += ((target.lift - state.lift) * LIFT_STIFFNESS - state.vLift * LIFT_DAMPING) * subDt;
    state.lift += state.vLift * subDt;
  }
  state.lift = clamp(state.lift, 0, 1.15);

  const settled =
    !state.dragging &&
    Math.abs(state.rotX - target.rotX) < 0.015 &&
    Math.abs(state.rotY - target.rotY) < 0.015 &&
    Math.abs(state.z - target.z) < 0.04 &&
    Math.abs(state.lift - target.lift) < 0.005 &&
    Math.abs(state.vRotX) < 0.05 &&
    Math.abs(state.vRotY) < 0.05 &&
    Math.abs(state.vZ) < 0.1 &&
    Math.abs(state.vLift) < 0.02 &&
    state.velX === 0 &&
    state.velY === 0;

  if (settled) {
    state.rotX = target.rotX;
    state.rotY = target.rotY;
    state.z = target.z;
    state.lift = target.lift;
    state.vRotX = 0;
    state.vRotY = 0;
    state.vZ = 0;
    state.vLift = 0;
  }
  return settled;
}

/** 由当前弹簧状态 + 位置推导完整视觉位姿（3D 旋转/浮空 + 动态投影 + 边缘反光 + 玻璃高光）。 */
export function poseFromState(
  state: Pick<Float3dSpringState, 'rotX' | 'rotY' | 'z' | 'lift'>,
  box: Float3dBox,
  vp: Float3dViewport,
): Float3dPose {
  const { nx, ny } = normalizedOffset(box, vp);
  const lift = clamp(state.lift, 0, 1.15);
  const tiltMag = Math.hypot(state.rotX, state.rotY);

  // 动态投影：光源在视口正中偏上，卡片向四周移动时阴影向外侧偏出，浮空时拉远变柔。
  const shadowX = nx * 16 - state.rotY * 0.65;
  const shadowY = 12 + ny * 10 + state.rotX * 0.55 + lift * 16;
  const shadowBlur = 30 + lift * 24 + tiltMag * 0.7;
  const shadowAlpha = clamp(0.24 + lift * 0.08 + tiltMag * 0.003, 0.2, 0.38);

  // 边缘玻璃反光（inset 方向）：面向中心光源的一侧缘面受光更亮。
  const rimX = clamp(-state.rotY * 0.13, -1.3, 1.3);
  const rimY = clamp(0.65 + state.rotX * 0.12, -1.1, 1.35);

  // 镜面微高光中心：随 3D 倾角平滑游走，静止居中时温和停在偏上方。
  const glareX = clamp(50 + state.rotY * 3.8, 8, 92);
  const glareY = clamp(24 - state.rotX * 3.8, 6, 92);
  const glareOpacity = clamp(0.32 + tiltMag * 0.045 + lift * 0.25, 0.3, 1);

  return {
    rotX: state.rotX,
    rotY: state.rotY,
    z: state.z,
    lift,
    shadowX,
    shadowY,
    shadowBlur,
    shadowAlpha,
    rimX,
    rimY,
    glareX,
    glareY,
    glareOpacity,
  };
}

const CSS_VARS = [
  '--dci-3d-rx',
  '--dci-3d-ry',
  '--dci-3d-tz',
  '--dci-3d-sx',
  '--dci-3d-sy',
  '--dci-3d-sblur',
  '--dci-3d-salpha',
  '--dci-3d-rim-x',
  '--dci-3d-rim-y',
  '--dci-3d-gx',
  '--dci-3d-gy',
  '--dci-3d-galpha',
] as const;

const poseVarCache = new WeakMap<HTMLElement, string[]>();

/** 直接写舞台元素的 CSS 变量（零 React 重渲染，跳过未变化字段以减少 CSSOM 写入）。 */
export function applyFloat3dPose(el: HTMLElement, pose: Float3dPose): void {
  const s = el.style;
  let prev = poseVarCache.get(el);
  if (!prev) {
    prev = new Array<string>(CSS_VARS.length);
    poseVarCache.set(el, prev);
  }
  const write = (index: number, value: string): void => {
    if (prev[index] === value) return;
    prev[index] = value;
    s.setProperty(CSS_VARS[index], value);
  };
  write(0, `${pose.rotX.toFixed(2)}deg`);
  write(1, `${pose.rotY.toFixed(2)}deg`);
  write(2, `${pose.z.toFixed(2)}px`);
  write(3, `${pose.shadowX.toFixed(1)}px`);
  write(4, `${pose.shadowY.toFixed(1)}px`);
  write(5, `${pose.shadowBlur.toFixed(1)}px`);
  write(6, pose.shadowAlpha.toFixed(3));
  write(7, `${pose.rimX.toFixed(2)}px`);
  write(8, `${pose.rimY.toFixed(2)}px`);
  write(9, `${pose.glareX.toFixed(1)}%`);
  write(10, `${pose.glareY.toFixed(1)}%`);
  write(11, pose.glareOpacity.toFixed(3));
}

/** 关闭 3D 悬浮时清除所有内联 CSS 变量，还原纯净平面悬浮。 */
export function clearFloat3dPose(el: HTMLElement): void {
  poseVarCache.delete(el);
  const s = el.style;
  for (const name of CSS_VARS) s.removeProperty(name);
}

/** 3D 变换作用在 z = 0 平面上的 3×3 齐次单应矩阵（列向量按 CSS matrix3d 列主序映射）。 */
export interface PlaneHomography {
  readonly m11: number;
  readonly m12: number;
  readonly m14: number;
  readonly m21: number;
  readonly m22: number;
  readonly m24: number;
  readonly m41: number;
  readonly m42: number;
  readonly m44: number;
}

const MATRIX2D_RE = /^matrix\(\s*([^)]+)\s*\)$/;
const MATRIX3D_RE = /^matrix3d\(\s*([^)]+)\s*\)$/;

function isIdentityPlane(p: PlaneHomography): boolean {
  return (
    Math.abs(p.m11 - 1) < 1e-6 &&
    Math.abs(p.m22 - 1) < 1e-6 &&
    Math.abs(p.m44 - 1) < 1e-6 &&
    Math.abs(p.m12) < 1e-6 &&
    Math.abs(p.m21) < 1e-6 &&
    Math.abs(p.m14) < 1e-9 &&
    Math.abs(p.m24) < 1e-9 &&
    Math.abs(p.m41) < 1e-6 &&
    Math.abs(p.m42) < 1e-6
  );
}

/** 解析 `getComputedStyle(el).transform` 为平面单应矩阵；无变换或恒等变换返回 `null`。 */
export function parseCssTransformPlane(transform: string): PlaneHomography | null {
  if (!transform) return null;
  const trimmed = transform.trim();
  if (!trimmed || trimmed === 'none') return null;

  const m2d = MATRIX2D_RE.exec(trimmed);
  if (m2d) {
    const nums = m2d[1].split(',').map((s) => Number(s.trim()));
    if (nums.length !== 6 || !nums.every(Number.isFinite)) return null;
    const plane: PlaneHomography = {
      m11: nums[0],
      m12: nums[1],
      m14: 0,
      m21: nums[2],
      m22: nums[3],
      m24: 0,
      m41: nums[4],
      m42: nums[5],
      m44: 1,
    };
    return isIdentityPlane(plane) ? null : plane;
  }

  const m3d = MATRIX3D_RE.exec(trimmed);
  if (m3d) {
    const nums = m3d[1].split(',').map((s) => Number(s.trim()));
    if (nums.length !== 16 || !nums.every(Number.isFinite)) return null;
    const plane: PlaneHomography = {
      m11: nums[0],
      m12: nums[1],
      m14: nums[3],
      m21: nums[4],
      m22: nums[5],
      m24: nums[7],
      m41: nums[12],
      m42: nums[13],
      m44: nums[15],
    };
    return isIdentityPlane(plane) ? null : plane;
  }

  return null;
}

function parseOriginAxis(token: string | undefined, size: number, axis: 'x' | 'y'): number {
  const safeSize = Number.isFinite(size) ? size : 0;
  if (!token) return safeSize / 2;
  const lower = token.toLowerCase();
  if (lower === 'center') return safeSize / 2;
  if (axis === 'x') {
    if (lower === 'left') return 0;
    if (lower === 'right') return safeSize;
  } else {
    if (lower === 'top') return 0;
    if (lower === 'bottom') return safeSize;
  }
  if (lower.endsWith('%')) {
    const pct = parseFloat(lower.slice(0, -1));
    return Number.isFinite(pct) ? (pct / 100) * safeSize : safeSize / 2;
  }
  const px = parseFloat(lower);
  return Number.isFinite(px) ? px : safeSize / 2;
}

/** 解析 `getComputedStyle(el).transformOrigin` 的局部坐标（px，含百分比/关键字）；非有限数回退到元素中心。 */
export function parseTransformOrigin(origin: string, fallbackW: number, fallbackH: number): { x: number; y: number } {
  const trimmed = origin.trim();
  const parts = trimmed ? trimmed.split(/\s+/) : [];
  return {
    x: parseOriginAxis(parts[0], fallbackW, 'x'),
    y: parseOriginAxis(parts[1], fallbackH, 'y'),
  };
}

/**
 * 将 3D 透视投影后的视口屏幕坐标 `(screenX, screenY)` 逆映射回未变换的平面坐标。
 * 用于让 CodeMirror 在 3D 倾角下做精确的 `posAtCoords` 点击/选区命中判定。
 */
export function unprojectFloat3dPoint(
  screenX: number,
  screenY: number,
  originX: number,
  originY: number,
  plane: PlaneHomography,
): { x: number; y: number } | null {
  const sx = screenX - originX;
  const sy = screenY - originY;
  const a = plane.m11 - sx * plane.m14;
  const b = plane.m21 - sx * plane.m24;
  const e = sx * plane.m44 - plane.m41;
  const c = plane.m12 - sy * plane.m14;
  const d = plane.m22 - sy * plane.m24;
  const f = sy * plane.m44 - plane.m42;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const u = (e * d - b * f) / det;
  const v = (a * f - e * c) / det;
  const w = plane.m14 * u + plane.m24 * v + plane.m44;
  if (!Number.isFinite(u) || !Number.isFinite(v) || !Number.isFinite(w) || w <= 1e-6) return null;
  return { x: originX + u, y: originY + v };
}
