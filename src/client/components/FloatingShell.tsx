/**
 * Floating composer shell: cross-remount drag session, dock zone feedback,
 * 3D spherical/inertia spring driver, and 8-direction resize grips.
 */
import type * as React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadPrefs, savePrefs, usePref, type CodinputPrefs } from '../prefs';
import { t, useT } from '../i18n';
import * as dock from '../float-dock';
import { captureChatFlip } from '../float-flip';
import * as f3d from '../float3d';
import { clamp, prefersReducedMotion, subscribeReducedMotion } from '../util';

const HINT_REVEAL_PX = 3;
const FLASH_MS = 320;
const FLOAT_MARGIN = 12;
const DESKTOP_TITLEBAR_FALLBACK = 40;
const DETACH_PX = 6;
const FLOAT_DEFAULT_W = 720;
const FLOAT_MIN_W = 360;
const FLOAT_MIN_H = 140;
const GRIP_DIRS = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'] as const;

type GripDir = (typeof GRIP_DIRS)[number];
interface FloatGeom { x: number; y: number; w: number; h: number | null }
interface DockHintSnapshot { phase: dock.DockHintPhase; box: dock.DockVisualBox }
interface ModeFeedbackEvent { outcome: Exclude<dock.DragReleaseOutcome, 'move-float'>; sessionId?: string; barRoot?: HTMLElement | null }
interface FloatDragSession {
  grabDX: number; grabDY: number; detached: boolean; fromFloat: boolean;
  moved: boolean; leftDockOnce: boolean; lastX: number; lastY: number;
}
export interface FloatDragContext { sessionId?: string; barRoot?: HTMLElement | null; occurrence?: 'main' | 'embedded' }

export function readFloatMinTop(margin = FLOAT_MARGIN): number {
  if (typeof document === 'undefined' || !document.documentElement) return margin;
  const root = document.documentElement;
  if (root.hasAttribute('data-fullscreen')) return margin;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const clearance = Number.parseFloat(window.getComputedStyle(root).getPropertyValue('--dsh-frame-top-clearance'));
    if (Number.isFinite(clearance) && clearance > 0) return Math.max(margin, Math.ceil(clearance) + margin);
  }
  if (root.hasAttribute('data-windows-titlebar') || root.getAttribute('data-platform') === 'darwin') {
    return Math.max(margin, DESKTOP_TITLEBAR_FALLBACK + margin);
  }
  return margin;
}

const maxFloatW = () => Math.max(FLOAT_MIN_W, window.innerWidth - FLOAT_MARGIN * 2);
const maxFloatH = (minTop = readFloatMinTop()) => Math.max(FLOAT_MIN_H, window.innerHeight - minTop - FLOAT_MARGIN);
const selectFloat3d = (p: CodinputPrefs) => p.float3d;

let floatDrag: FloatDragSession | null = null;
let activeDragCleanup: (() => void) | null = null;
let currentDockHint: DockHintSnapshot | null = null;

const dragPosSubs = new Set<(x: number, y: number) => void>();
const dragStateSubs = new Set<(dragging: boolean) => void>();
const floatMotionSubs = new Set<() => void>();
const dockHintSubs = new Set<(hint: DockHintSnapshot | null) => void>();
const modeFeedbackSubs = new Set<(event: ModeFeedbackEvent) => void>();

function sub<T>(set: Set<T>, fn: T): () => void { set.add(fn); return () => { set.delete(fn); }; }
function listenWindow<K extends keyof WindowEventMap>(handlers: { [P in K]?: (e: WindowEventMap[P]) => void }): () => void {
  const entries = Object.entries(handlers) as Array<[K, (e: WindowEventMap[K]) => void]>;
  for (const [ev, fn] of entries) window.addEventListener(ev, fn);
  return () => { for (const [ev, fn] of entries) window.removeEventListener(ev, fn); };
}

export const subscribeFloatMotion = (listener: () => void): (() => void) => sub(floatMotionSubs, listener);
export const cancelFloatDrag = (): void => { activeDragCleanup?.(); };
const notifyFloatMotion = (): void => { for (const fn of floatMotionSubs) fn(); };

function setDockHint(next: DockHintSnapshot | null): void {
  const p = currentDockHint;
  if (p === next || (p && next && p.phase === next.phase &&
    p.box.left === next.box.left && p.box.top === next.box.top &&
    p.box.width === next.box.width && p.box.height === next.box.height)) return;
  currentDockHint = next;
  for (const fn of dockHintSubs) fn(next);
}

function measureDock(barRoot?: HTMLElement | null): { zone: dock.DockRect; visual: dock.DockVisualBox } {
  const seat = barRoot?.closest('[data-composer-seat]') ?? document.querySelector('[data-composer-seat]');
  const r = seat?.getBoundingClientRect();
  const seatRect: dock.DockRect | null = r && !(r.width === 0 && r.height === 0) && r.bottom > 0
    ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
  const statsEl = barRoot?.querySelector<HTMLElement>('[data-composer-stats="codinput"]') ??
    seat?.querySelector<HTMLElement>('[data-composer-stats="codinput"]') ??
    document.querySelector<HTMLElement>('[data-composer-stats="codinput"]');
  const sr = statsEl?.getBoundingClientRect();
  const zone = dock.computeDockZone(seatRect, window.innerWidth, window.innerHeight);
  return { zone, visual: dock.computeDockVisualBox(seatRect, zone, window.innerWidth, window.innerHeight, sr && sr.height > 0 ? sr.top : null) };
}

/** Drag zone pointerdown entry: detach from normal mode into float, or dock back at bottom. */
export function beginFloatDrag(event: React.PointerEvent<HTMLDivElement>, context?: FloatDragContext): void {
  const zone = event.currentTarget;
  if (event.button !== 0 || context?.occurrence === 'embedded' || zone.closest('[data-occurrence="embedded"]') !== null) return;
  activeDragCleanup?.();

  const pointerId = event.pointerId;
  const shell = zone.closest('.dci-float');
  const fromFloat = !!shell;
  const barNode = zone.closest('.dci-bar-root');
  const barRoot = context?.barRoot ?? (barNode instanceof HTMLElement ? barNode : null);
  const sessionId = context?.sessionId ?? zone.closest<HTMLElement>('[data-session-id]')?.dataset.sessionId;
  const anchorRect = (fromFloat ? shell : zone.closest('[data-composer-card]'))?.getBoundingClientRect();
  const targetFloatW = Math.min(loadPrefs().floatW ?? FLOAT_DEFAULT_W, maxFloatW());
  const width = fromFloat ? (anchorRect?.width || targetFloatW) : targetFloatW;
  const minTop = readFloatMinTop();
  const clampX = (x: number) => clamp(x, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerWidth - width - FLOAT_MARGIN));
  const clampY = (y: number) => clamp(y, minTop, Math.max(minTop, window.innerHeight - 96));
  const rawDX = event.clientX - (anchorRect?.left ?? event.clientX);
  const grabDX = fromFloat ? clamp(rawDX, 0, width) : clamp((rawDX / (anchorRect?.width || width)) * width, 0, width);
  const grabDY = clamp(event.clientY - (anchorRect?.top ?? event.clientY), 0, anchorRect?.height || FLOAT_MIN_H);

  event.preventDefault();
  zone.dataset.dragging = 'true';
  let cachedDock = measureDock(barRoot);
  let dockDirty = false;
  const getDock = () => (dockDirty ? ((dockDirty = false), (cachedDock = measureDock(barRoot))) : cachedDock);

  const session: FloatDragSession = {
    grabDX, grabDY, detached: fromFloat, fromFloat, moved: false,
    leftDockOnce: fromFloat ? !dock.isPointInDockZone(event.clientX, event.clientY, cachedDock.zone) : false,
    lastX: clampX(event.clientX - grabDX), lastY: clampY(event.clientY - grabDY),
  };

  let unlisten = () => {};
  const cleanup = () => {
    delete zone.dataset.dragging; unlisten();
    if (activeDragCleanup === cleanup) activeDragCleanup = null;
    if (floatDrag === session) floatDrag = null;
    for (const fn of dragStateSubs) fn(false);
    setDockHint(null);
  };
  const onAbort = () => {
    if (floatDrag !== session) return;
    const wasDetached = session.detached;
    cleanup();
    if (wasDetached && session.fromFloat) savePrefs({ floatX: session.lastX, floatY: session.lastY });
    if (wasDetached) notifyFloatMotion();
  };
  const onMove = (e: PointerEvent) => {
    if (floatDrag !== session || e.pointerId !== pointerId) return;
    const justDetached = !session.detached;
    const dx = Math.abs(e.clientX - event.clientX);
    const dy = Math.abs(e.clientY - event.clientY);
    if (justDetached) {
      if (dx < DETACH_PX && dy < DETACH_PX) return;
      session.detached = session.moved = true;
    } else if (!session.moved && (dx >= HINT_REVEAL_PX || dy >= HINT_REVEAL_PX)) {
      session.moved = true;
    }
    session.lastX = clampX(e.clientX - session.grabDX);
    session.lastY = clampY(e.clientY - session.grabDY);
    if (justDetached) {
      captureChatFlip(zone);
      savePrefs({ mode: 'float', floatX: session.lastX, floatY: session.lastY });
      for (const fn of dragStateSubs) fn(true);
    }
    for (const fn of dragPosSubs) fn(session.lastX, session.lastY);
    notifyFloatMotion();
    if (session.moved) {
      const { zone: dockRect, visual } = getDock();
      const inDock = dock.isPointInDockZone(e.clientX, e.clientY, dockRect);
      if (!inDock) session.leftDockOnce = true;
      setDockHint({ phase: dock.resolveDockHintPhase(session.fromFloat, inDock, session.leftDockOnce), box: visual });
    }
    if (justDetached) dockDirty = true;
  };
  const onUp = (e: PointerEvent) => {
    if (floatDrag !== session || e.pointerId !== pointerId) return;
    cleanup();
    if (!session.detached) return;
    const outcome = dock.resolveReleaseOutcome(session.fromFloat, dock.isPointInDockZone(e.clientX, e.clientY, getDock().zone));
    if (outcome === 'dock' || outcome === 'cancel-detach') {
      captureChatFlip(); savePrefs({ mode: 'normal' });
      for (const fn of modeFeedbackSubs) fn({ outcome, sessionId, barRoot });
    } else {
      savePrefs({ floatX: session.lastX, floatY: session.lastY });
    }
    notifyFloatMotion();
  };

  floatDrag = session; activeDragCleanup = cleanup;
  if (fromFloat) for (const fn of dragStateSubs) fn(true);
  unlisten = listenWindow({ pointermove: onMove, pointerup: onUp, pointercancel: onUp, blur: onAbort, resize: () => { dockDirty = true; } });
}

function initialFloatGeom(): FloatGeom {
  const p = loadPrefs();
  return {
    x: p.floatX ?? Math.round((window.innerWidth - Math.min(p.floatW ?? FLOAT_DEFAULT_W, maxFloatW())) / 2),
    y: p.floatY ?? Math.round(window.innerHeight * 0.16),
    w: p.floatW ?? FLOAT_DEFAULT_W,
    h: p.floatH,
  };
}

export function FloatingShell(props: { children: JSX.Element; occurrence?: 'main' | 'embedded' }): JSX.Element {
  const { children, occurrence } = props;
  const embedded = occurrence === 'embedded' ||
    (children.props as { occurrence?: 'main' | 'embedded' } | undefined)?.occurrence === 'embedded';
  const float3d = usePref(selectFloat3d) && !embedded;
  useT();

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cleanupResizeRef = useRef<(() => void) | null>(null);
  const prevFloat3dRef = useRef(float3d);
  const kick3dRef = useRef<(() => void) | null>(null);

  const [dockHint, setDockHintState] = useState<DockHintSnapshot | null>(() => currentDockHint);
  const [detachFlash, setDetachFlash] = useState(() => floatDrag !== null && !floatDrag.fromFloat);
  const [geom, setGeom] = useState<FloatGeom>(() => {
    const base = initialFloatGeom();
    return floatDrag ? { ...base, x: floatDrag.lastX, y: floatDrag.lastY } : base;
  });
  const [, bumpViewport] = useState(0);
  const geomRef = useRef(geom);
  geomRef.current = geom;

  useEffect(() => {
    if (!detachFlash) return undefined;
    const timer = window.setTimeout(() => setDetachFlash(false), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [detachFlash]);

  useLayoutEffect(() => {
    setDockHintState(currentDockHint);
    const unsubHint = sub(dockHintSubs, setDockHintState);
    const unsubPos = sub(dragPosSubs, (x, y) => setGeom((prev) => ({ ...prev, x, y })));
    return () => { unsubHint(); unsubPos(); };
  }, []);

  useEffect(() => {
    const unlisten = listenWindow({ resize: () => bumpViewport((n) => n + 1) });
    return () => { unlisten(); cleanupResizeRef.current?.(); cleanupResizeRef.current = null; };
  }, []);

  const minTop = readFloatMinTop();
  const w = Math.min(geom.w, maxFloatW());
  const h = geom.h === null ? null : Math.min(geom.h, maxFloatH(minTop));
  const left = clamp(geom.x, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerWidth - w - FLOAT_MARGIN));
  const top = clamp(geom.y, minTop, Math.max(minTop, window.innerHeight - 96));
  const boxRef = useRef<FloatGeom>({ x: left, y: top, w, h });
  boxRef.current = { x: left, y: top, w, h };

  // 3D spherical/inertia spring driver (writes CSS vars directly; stops rAF on settle).
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const toggledOn = !prevFloat3dRef.current && float3d;
    prevFloat3dRef.current = float3d;
    if (!float3d || !stage) {
      kick3dRef.current = null;
      if (stage) f3d.clearFloat3dPose(stage);
      return undefined;
    }

    let reducedMotion = prefersReducedMotion();
    const readBox = (): f3d.Float3dBox => {
      const b = boxRef.current;
      return { x: b.x, y: b.y, w: b.w, h: b.h ?? (wrapRef.current?.offsetHeight || FLOAT_MIN_H) };
    };
    const readVp = () => ({ vw: window.innerWidth, vh: window.innerHeight });

    const initBox = readBox();
    const activeDrag = floatDrag !== null;
    const spring = f3d.createFloat3dState(
      toggledOn && !reducedMotion
        ? { rotX: 0, rotY: 0, z: 0, lift: 0, dragging: activeDrag }
        : { ...f3d.computeSphericalTarget(initBox, readVp()), lift: 0, dragging: activeDrag },
    );

    let rafId = 0; let lastTs = 0;
    let lastDragX = initBox.x; let lastDragY = initBox.y; let lastDragTs = performance.now();

    const stopRaf = () => { if (rafId !== 0) { window.cancelAnimationFrame(rafId); rafId = 0; } lastTs = 0; };
    const tick = (ts: number) => {
      rafId = 0;
      const dtSec = lastTs > 0 ? (ts - lastTs) / 1000 : 1 / 60;
      lastTs = ts;
      const box = readBox(); const vp = readVp();
      const settled = f3d.stepFloat3dSpring(spring, box, vp, dtSec, reducedMotion);
      f3d.applyFloat3dPose(stage, f3d.poseFromState(spring, box, vp));
      if (!settled) rafId = window.requestAnimationFrame(tick);
      else lastTs = 0;
    };
    const kick = () => {
      if (reducedMotion) {
        stopRaf();
        const box = readBox(); const vp = readVp();
        f3d.stepFloat3dSpring(spring, box, vp, 1 / 60, true);
        f3d.applyFloat3dPose(stage, f3d.poseFromState(spring, box, vp));
      } else if (rafId === 0) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    kick3dRef.current = kick;
    f3d.applyFloat3dPose(stage, f3d.poseFromState(spring, initBox, readVp()));
    if (toggledOn || activeDrag) kick();

    const unsubMove = sub(dragPosSubs, (x, y) => {
      const now = performance.now();
      if (!reducedMotion && spring.dragging) f3d.recordDragVelocity(spring, x - lastDragX, y - lastDragY, (now - lastDragTs) / 1000);
      lastDragX = x; lastDragY = y; lastDragTs = now;
      boxRef.current = { ...boxRef.current, x, y };
      kick();
    });
    const unsubState = sub(dragStateSubs, (dragging) => {
      spring.dragging = dragging;
      const b = readBox();
      lastDragX = b.x; lastDragY = b.y; lastDragTs = performance.now();
      kick();
    });
    const unsubMotion = subscribeReducedMotion((reduced) => { reducedMotion = reduced; if (reduced) stopRaf(); kick(); });
    const unlistenResize = listenWindow({ resize: kick });
    const ro = typeof ResizeObserver === 'function' && wrapRef.current ? new ResizeObserver(kick) : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);

    return () => { stopRaf(); kick3dRef.current = null; unsubMove(); unsubState(); unsubMotion(); unlistenResize(); ro?.disconnect(); };
  }, [float3d]);

  useLayoutEffect(() => {
    if (embedded) return;
    if (float3d && floatDrag === null) kick3dRef.current?.();
    notifyFloatMotion();
  }, [embedded, float3d, left, top, w, h]);

  const onGripPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    const rawDir = event.currentTarget.dataset.dir;
    if (event.button !== 0 || !rawDir || !(GRIP_DIRS as readonly string[]).includes(rawDir)) return;
    const dir = rawDir as GripDir;
    event.preventDefault(); event.stopPropagation();
    cleanupResizeRef.current?.();

    const pointerId = event.pointerId;
    const start = boxRef.current;
    const shell = wrapRef.current;
    const rect = shell?.getBoundingClientRect();
    const startW = (shell?.offsetWidth || rect?.width) ?? start.w;
    const startH = (shell?.offsetHeight || rect?.height) ?? start.h ?? FLOAT_MIN_H;
    const right = start.x + startW;
    const bottom = start.y + startH;
    const resizesH = dir.includes('n') || dir.includes('s');
    const resizeMinTop = readFloatMinTop();
    let moved = false;

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - event.clientX; const dy = e.clientY - event.clientY;
      if (!moved && dx === 0 && dy === 0) return;
      moved = true;
      let nextW = startW; let nextH = startH; let x = start.x; let y = start.y;
      if (dir.includes('e')) nextW = clamp(startW + dx, FLOAT_MIN_W, Math.max(FLOAT_MIN_W, window.innerWidth - FLOAT_MARGIN - start.x));
      if (dir.includes('w')) { x = clamp(start.x + dx, FLOAT_MARGIN, right - FLOAT_MIN_W); nextW = right - x; }
      if (dir.includes('s')) nextH = clamp(startH + dy, FLOAT_MIN_H, Math.max(FLOAT_MIN_H, window.innerHeight - FLOAT_MARGIN - start.y));
      if (dir.includes('n')) { y = clamp(start.y + dy, resizeMinTop, Math.max(resizeMinTop, bottom - FLOAT_MIN_H)); nextH = Math.max(FLOAT_MIN_H, bottom - y); }
      setGeom({ x, y, w: Math.round(nextW), h: resizesH ? Math.round(nextH) : start.h });
      notifyFloatMotion();
    };
    let unlisten = () => {};
    const detach = () => { unlisten(); if (cleanupResizeRef.current === detach) cleanupResizeRef.current = null; };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      detach();
      if (moved) { const g = geomRef.current; savePrefs({ floatX: g.x, floatY: g.y, floatW: g.w, floatH: g.h }); }
      notifyFloatMotion();
    };
    cleanupResizeRef.current = detach;
    try { event.currentTarget.setPointerCapture(pointerId); } catch { /* synthetic event fallback */ }
    unlisten = listenWindow({ pointermove: onMove, pointerup: onUp, pointercancel: onUp });
  };

  if (embedded) return children;
  const pulling = dockHint?.phase === 'pulling';
  const dockLabel = pulling ? t('float.dockPulling') : dockHint?.phase === 'armed' ? t('float.dockArmed') : t('float.dockIdle');
  const arrowPath = pulling ? 'M8 12.5V3.5M4.5 7L8 3.5L11.5 7' : 'M8 3V10.5M4.5 7L8 10.5L11.5 7';

  return createPortal(
    <>
      {dockHint ? (
        <div
          className="dci-dock-zone" data-state={dockHint.phase} aria-hidden="true"
          style={{ left: dockHint.box.left, top: dockHint.box.top, width: dockHint.box.width, height: dockHint.box.height }}
        >
          <span className="dci-dock-zone-pill">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d={arrowPath} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              <path
                d={pulling ? 'M3 13.5H13' : 'M3 13H13'} stroke="currentColor"
                strokeWidth={pulling ? '1.3' : '1.4'} strokeLinecap="round" opacity={pulling ? '0.55' : undefined}
              />
            </svg>
            <span>{dockLabel}</span>
          </span>
        </div>
      ) : null}
      <div
        className="dci-float" ref={wrapRef}
        data-sized={h !== null ? 'true' : undefined}
        data-float-3d={float3d ? 'true' : undefined}
        data-dragging={dockHint !== null ? 'true' : undefined}
        data-dock-armed={dockHint?.phase === 'armed' ? 'true' : undefined}
        data-detach-flash={detachFlash ? 'true' : undefined}
        style={{
          left, top, width: w, height: h ?? undefined,
          ['--dci-grip-edge' as string]: '6px',
          ['--dci-grip-corner' as string]: '12px',
          ['--dci-3d-perspective' as string]: `${f3d.FLOAT3D_PERSPECTIVE}px`,
        }}
      >
        <div className="dci-float-stage" ref={stageRef}>
          {children}
          {GRIP_DIRS.map((dir) => <div key={dir} className="dci-float-grip" data-dir={dir} onPointerDown={onGripPointerDown} />)}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** Dock landing pulse mounted inside CodinputBar (survives normal <-> float remounts). */
export function FloatModeFeedback(props?: { sessionId?: string; barRootRef?: { current: HTMLElement | null } }): null {
  const sessionId = props?.sessionId;
  const barRootRef = props?.barRootRef;
  const timerRef = useRef(0);
  const rafRef = useRef(0);
  const cardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clear = () => {
      if (timerRef.current !== 0) { window.clearTimeout(timerRef.current); timerRef.current = 0; }
      if (cardRef.current) { delete cardRef.current.dataset.dockFlash; cardRef.current = null; }
    };
    const unsub = sub(modeFeedbackSubs, (event) => {
      if (event.outcome !== 'dock' && event.outcome !== 'cancel-detach') return;
      if (sessionId !== undefined && event.sessionId !== undefined && sessionId !== event.sessionId) return;
      if (rafRef.current !== 0) window.cancelAnimationFrame(rafRef.current);
      clear();
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        const root = barRootRef?.current ?? event.barRoot;
        const sid = sessionId ?? event.sessionId;
        const cards = [...document.querySelectorAll<HTMLElement>('[data-composer-card="codinput"]')];
        const card = root?.querySelector<HTMLElement>('[data-composer-card="codinput"]') ??
          (sid !== undefined ? cards.find((c) => c.dataset.sessionId === sid && c.dataset.occurrence !== 'embedded') : undefined) ??
          cards.find((c) => c.dataset.occurrence !== 'embedded') ?? cards[0] ?? null;
        if (!card) return;
        card.dataset.dockFlash = 'true';
        cardRef.current = card;
        timerRef.current = window.setTimeout(clear, FLASH_MS + 40);
      });
    });
    return () => { unsub(); if (rafRef.current !== 0) window.cancelAnimationFrame(rafRef.current); clear(); };
  }, [sessionId, barRootRef]);

  return null;
}
