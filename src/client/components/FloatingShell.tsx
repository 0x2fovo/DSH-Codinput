/**
 * 悬浮模式：跨重挂载的拖拽会话 + 悬浮壳（移动 + 八向缩放 + 视口变化自动夹取）。
 *
 * 拖拽会话与订阅总线位于 `../float-drag`，3D 弹簧与八向缩放位于 `useFloat3dController`
 * 与 `useFloatResize`，本组件只保留轻量 portal 壳与归位落位反馈。
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadPrefs, usePref, type CodinputPrefs } from '../prefs';
import { t, useT } from '../i18n';
import {
  FLASH_DURATION_MS,
  FLOAT_DEFAULT_W,
  FLOAT_MARGIN,
  beginFloatDrag,
  cancelFloatDrag,
  getDockHintSnapshot,
  getFloatDragSnapshot,
  maxFloatH,
  maxFloatW,
  subscribeDockHint,
  subscribeFloatDragPos,
  subscribeFloatMotion,
  subscribeModeFeedback,
  type DockHintSnapshot,
  type FloatDragContext,
  type ModeFeedbackEvent,
} from '../float-drag';
import { FLOAT3D_PERSPECTIVE } from '../float3d';
import { clamp } from '../util';
import { useFloat3dController } from './useFloat3dController';
import { GRIP_CORNER, GRIP_DIRS, GRIP_EDGE, useFloatResize, type FloatGeom } from './useFloatResize';

export { beginFloatDrag, cancelFloatDrag, subscribeFloatMotion, type FloatDragContext };

const selectFloat3d = (p: CodinputPrefs): boolean => p.float3d;

function initialFloatGeom(): FloatGeom {
  const prefs = loadPrefs();
  return {
    x: prefs.floatX ?? Math.round((window.innerWidth - Math.min(prefs.floatW ?? FLOAT_DEFAULT_W, maxFloatW())) / 2),
    y: prefs.floatY ?? Math.round(window.innerHeight * 0.16),
    w: prefs.floatW ?? FLOAT_DEFAULT_W,
    h: prefs.floatH,
  };
}

/**
 * 悬浮壳：portal 到 body 的固定定位卡片容器。挂载时若拖拽会话进行中
 * （刚从普通模式脱出）则订阅会话位置实时跟手；否则用 prefs 记忆的位置
 * 与尺寸。窗口缩放时自动重夹取，卸载时清掉任何进行中的缩放监听。
 */
export function FloatingShell(props: {
  children: JSX.Element;
  occurrence?: 'main' | 'embedded';
}): JSX.Element {
  const { children, occurrence } = props;
  const embedded =
    occurrence === 'embedded' ||
    (children.props as { occurrence?: 'main' | 'embedded' } | undefined)?.occurrence === 'embedded';
  const float3d = usePref(selectFloat3d) && !embedded;
  useT();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [dockHint, setDockHintState] = useState<DockHintSnapshot | null>(() => getDockHintSnapshot());
  const [detachFlash, setDetachFlash] = useState<boolean>(() => {
    const drag = getFloatDragSnapshot();
    return drag !== null && !drag.fromFloat;
  });
  const [geom, setGeom] = useState<FloatGeom>(() => {
    const drag = getFloatDragSnapshot();
    if (drag) {
      const base = initialFloatGeom();
      return { ...base, x: drag.lastX, y: drag.lastY };
    }
    return initialFloatGeom();
  });
  const [, bumpViewport] = useState(0);
  /** 最新几何：缩放/移动的实时读数（不进 React 状态，避免闭包过期）。 */
  const geomRef = useRef(geom);
  geomRef.current = geom;

  // 刚从普通模式脱出时的瞬时脉冲提示，播完即收起。
  useEffect(() => {
    if (!detachFlash) return undefined;
    const timer = window.setTimeout(() => setDetachFlash(false), FLASH_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [detachFlash]);

  // 订阅底部归位区离散状态（只在进入/离开归位区时更新，拖动热路径零额外重渲染）。
  useLayoutEffect(() => {
    const onHint = (hint: DockHintSnapshot | null): void => setDockHintState(hint);
    setDockHintState(getDockHintSnapshot());
    return subscribeDockHint(onHint);
  }, []);

  // 渲染时夹取：窗口缩小后悬浮卡片不被推出视口。
  const w = Math.min(geom.w, maxFloatW());
  const h = geom.h === null ? null : Math.min(geom.h, maxFloatH());
  const left = clamp(geom.x, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerWidth - w - FLOAT_MARGIN));
  const top = clamp(geom.y, FLOAT_MARGIN, Math.max(FLOAT_MARGIN, window.innerHeight - 96));

  /** 夹取后的最新 2D 布局盒（3D 球面/惯性引擎每帧读取，不触碰 children）。 */
  const boxRef = useRef<{ x: number; y: number; w: number; h: number | null }>({ x: left, y: top, w, h });
  boxRef.current = { x: left, y: top, w, h };

  // 拖拽位置走模块级全局订阅（只碰包裹层，children 元素引用不变，子树 bail-out）。
  useLayoutEffect(() => {
    return subscribeFloatDragPos((x, y) => setGeom((prev) => ({ ...prev, x, y })));
  }, []);

  // 浏览器窗口缩放时重跑夹取，防止悬浮卡片留在视口外。
  useEffect(() => {
    const onViewportResize = (): void => bumpViewport((n) => n + 1);
    window.addEventListener('resize', onViewportResize);
    return () => window.removeEventListener('resize', onViewportResize);
  }, []);

  useFloat3dController({ embedded, float3d, wrapRef, stageRef, boxRef, left, top, w, h });
  const onGripPointerDown = useFloatResize({ wrapRef, boxRef, geomRef, setGeom });

  if (embedded) return children;

  const dockLabel =
    dockHint?.phase === 'pulling'
      ? t('float.dockPulling')
      : dockHint?.phase === 'armed'
        ? t('float.dockArmed')
        : t('float.dockIdle');

  return createPortal(
    <>
      {dockHint ? (
        <div
          className="dci-dock-zone"
          data-state={dockHint.phase}
          aria-hidden="true"
          style={{
            left: dockHint.box.left,
            top: dockHint.box.top,
            width: dockHint.box.width,
            height: dockHint.box.height,
          }}
        >
          <span className="dci-dock-zone-pill">
            <DockArrowIcon up={dockHint.phase === 'pulling'} />
            <span>{dockLabel}</span>
          </span>
        </div>
      ) : null}
      <div
        className="dci-float"
        ref={wrapRef}
        data-sized={h !== null ? 'true' : undefined}
        data-float-3d={float3d ? 'true' : undefined}
        data-dragging={dockHint !== null ? 'true' : undefined}
        data-dock-armed={dockHint?.phase === 'armed' ? 'true' : undefined}
        data-detach-flash={detachFlash ? 'true' : undefined}
        style={{
          left,
          top,
          width: w,
          height: h ?? undefined,
          ['--dci-grip-edge' as string]: `${GRIP_EDGE}px`,
          ['--dci-grip-corner' as string]: `${GRIP_CORNER}px`,
          ['--dci-3d-perspective' as string]: `${FLOAT3D_PERSPECTIVE}px`,
        }}
      >
        <div className="dci-float-stage" ref={stageRef}>
          {children}
          {GRIP_DIRS.map((dir) => (
            <div key={dir} className="dci-float-grip" data-dir={dir} onPointerDown={onGripPointerDown} />
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** 归位区 / 轻提示的小图标（纯内联 SVG，避免外部依赖）。 */
function DockArrowIcon(props: { up?: boolean }): JSX.Element {
  const { up } = props;
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      {up ? (
        <>
          <path d="M8 12.5V3.5M4.5 7L8 3.5L11.5 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 13.5H13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.55" />
        </>
      ) : (
        <>
          <path d="M8 3V10.5M4.5 7L8 10.5L11.5 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 13H13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function findCardForSession(sessionId: string | undefined): HTMLElement | null {
  const cards = document.querySelectorAll<HTMLElement>('[data-composer-card="codinput"]');
  if (sessionId !== undefined) {
    for (const card of cards) {
      if (card.dataset.sessionId === sessionId && card.dataset.occurrence !== 'embedded') return card;
    }
  }
  for (const card of cards) {
    if (card.dataset.occurrence !== 'embedded') return card;
  }
  return cards[0] ?? null;
}

/**
 * 归位落位反馈（挂载在 CodinputBar 内，跨 normal ↔ float 重挂载存活）：
 * 仅在归位普通模式（`dock` / `cancel-detach`）时给主卡片打瞬时 `data-dock-flash`
 * 落位脉冲，不弹多余文字提示。
 */
export function FloatModeFeedback(props?: {
  sessionId?: string;
  barRootRef?: { current: HTMLElement | null };
}): null {
  const sessionId = props?.sessionId;
  const barRootRef = props?.barRootRef;
  const flashTimerRef = useRef(0);
  const rafRef = useRef(0);
  const flashedCardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearFlash = (): void => {
      if (flashTimerRef.current !== 0) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = 0;
      }
      if (flashedCardRef.current) {
        delete flashedCardRef.current.dataset.dockFlash;
        flashedCardRef.current = null;
      }
    };

    const onFeedback = (event: ModeFeedbackEvent): void => {
      if (event.outcome !== 'dock' && event.outcome !== 'cancel-detach') return;
      if (sessionId !== undefined && event.sessionId !== undefined && sessionId !== event.sessionId) return;
      if (rafRef.current !== 0) window.cancelAnimationFrame(rafRef.current);
      clearFlash();
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        const root = barRootRef?.current ?? event.barRoot;
        const card =
          root?.querySelector<HTMLElement>('[data-composer-card="codinput"]') ??
          findCardForSession(sessionId ?? event.sessionId);
        if (!card) return;
        card.dataset.dockFlash = 'true';
        flashedCardRef.current = card;
        flashTimerRef.current = window.setTimeout(clearFlash, FLASH_DURATION_MS + 40);
      });
    };

    const unsub = subscribeModeFeedback(onFeedback);
    return () => {
      unsub();
      if (rafRef.current !== 0) window.cancelAnimationFrame(rafRef.current);
      clearFlash();
    };
  }, [sessionId, barRootRef]);

  return null;
}
