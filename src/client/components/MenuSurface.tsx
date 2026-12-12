/**
 * 官方 Menu 容器复刻：fixed 定位、锚点上方弹出、r20 卡片、视口约束。
 *
 * 定位复刻官方 ModelSelect 的 place()：
 *   y = anchor.top - 8 - h（side=top）/ anchor.bottom + 4（side=bottom），
 *   x/y 各夹进 [12, innerWidth - w - 12] / [12, innerHeight - h - 12]。
 * place 随**内容尺寸每次变化**重跑（ResizeObserver 挂卡片本体）+ 页面
 * scroll/resize 重跑——官方同款监听。旧实现只在打开瞬间定位一次，钻入
 * 更长的子页（模型/推理强度列表）时卡片保持小菜单的 top 向下生长，
 * 表现为「向下弹出」且列表伸出视口外够不着。
 *
 * 锚点按元素实时读取：早期实现把 getBoundingClientRect 快照塞进 state，
 * 重算时读同一份快照，scroll/resize 监听等于空转——布局一变菜单就停在打开
 * 瞬间的位置（表现为「菜单飘到屏幕角落」）。现在每次 place 都读实时 rect，
 * 并在打开期间逐帧比对锚点位置，兜住「不触发 scroll/resize 的重排」。
 *
 * 滚动复刻官方两级结构：卡片 overflow:hidden +
 * max-height: min(360px, 100vh - 96px)，列表在 .dci-viewport 内滚，
 * 细滚动条由卡片注入的 --dsh-scrollbar-thumb(l2) 变量着色（官方
 * ModelSelect .menu 同款）。
 */

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  useAnchoredOverlay,
  type AnchorRect,
  type OverlayCloseReason,
} from './useAnchoredOverlay';

export interface MenuSurfaceProps {
  /** 触发器元素：每次重算都读实时 rect，锚点移动后菜单跟随。 */
  anchor: HTMLElement | null;
  /**
   * 打开瞬间的锚点矩形。点击本身可能触发布局变化（输入框失焦、卡片换型），
   * layout effect 时读到的 rect 已不是用户点下去时看到的那个——首次定位优先
   * 用它，保证菜单位置与点击时的按钮重合。
   */
  initialRect?: AnchorRect | null;
  onClose(): void;
  children: ReactNode;
  /** 右对齐锚点（trailing 控件用）。 */
  alignEnd?: boolean;
  minWidth?: number;
  /** 弹出方向：top = 锚点上方（默认，官方 ModelSelect/Menu 同款），bottom = 锚点下方（设置区下拉）。 */
  side?: 'top' | 'bottom';
  /** 默认由 MenuSurface 提供滚动 viewport；固定头部菜单可自行提供唯一 viewport。 */
  wrapViewport?: boolean;
  /** ARIA 角色（菜单默认 `'menu'`；带搜索框/表单的字体选择器等用 `'dialog'`）。 */
  role?: 'menu' | 'dialog';
  /** 容器可访问名称。 */
  ariaLabel?: string;
}

/** 官方 place() 的视口留距。 */
const MARGIN = 12;

const ITEM_SELECTOR =
  '.dci-item:not(:disabled), .dci-cell:not(:disabled), [role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)';

export function MenuSurface(props: MenuSurfaceProps): JSX.Element {
  const {
    anchor,
    initialRect,
    onClose,
    children,
    alignEnd,
    minWidth = 218,
    side = 'top',
    wrapViewport = true,
    role = 'menu',
    ariaLabel,
  } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closedByOutsideRef = useRef(false);
  const didFocusRef = useRef(false);

  const handleClose = useCallback((reason?: OverlayCloseReason): void => {
    closedByOutsideRef.current = reason === 'outside';
    onCloseRef.current();
  }, []);

  const pos = useAnchoredOverlay({
    open: Boolean(anchor),
    anchor,
    panelRef: ref,
    onClose: handleClose,
    side,
    alignEnd,
    gap: 8,
    bottomGap: 4,
    margin: MARGIN,
    initialRect,
  });

  useEffect(() => {
    if (didFocusRef.current || !pos) return;
    const el = ref.current;
    if (!el) return;
    didFocusRef.current = true;
    if (el.contains(document.activeElement)) return;
    if (role === 'dialog') {
      const target = el.querySelector<HTMLElement>('[autofocus], input:not(:disabled), button:not(:disabled)') ?? el;
      target.focus({ preventScroll: true });
      return;
    }
    const target =
      el.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
      el.querySelector<HTMLElement>(ITEM_SELECTOR) ??
      el;
    target.focus({ preventScroll: true });
  }, [pos, role]);

  useEffect(
    () => () => {
      if (closedByOutsideRef.current) return;
      const target = anchorRef.current;
      if (!target || !target.isConnected) return;
      if (target instanceof HTMLButtonElement && target.disabled) return;
      if (target.hasAttribute('disabled')) return;
      target.focus({ preventScroll: true });
    },
    [],
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target;
    const isTextInput = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (role === 'dialog' && isTextInput && event.key !== 'ArrowDown') return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    const container = ref.current;
    if (!container) return;
    const items = Array.from(container.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
    if (items.length === 0) return;

    event.preventDefault();
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const currentIndex = active ? items.indexOf(active) : -1;

    let nextIndex = 0;
    if (event.key === 'ArrowDown') {
      nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
    } else if (event.key === 'ArrowUp') {
      nextIndex = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }
    items[nextIndex]?.focus({ preventScroll: false });
  };

  // 未定位的首帧隐藏但仍参与布局（官方 unplaced card 同款）——place() 在
  // layout effect 里同步测得尺寸后即落位，无闪烁。
  // 必须 portal 到 body：祖先链上的 transform / filter / backdrop-filter /
  // contain 会把 position:fixed 的包含块从视口换成该祖先，left/top 便按它的
  // 坐标系解释，菜单整体偏移到别处（实测能偏出 400px+，看起来「飘到角落」）。
  // 官方数据行面板同样走 createPortal(document.body)。
  return createPortal(
    <div
      ref={ref}
      className="dci-menu"
      role={role}
      aria-label={ariaLabel}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        bottom: 'auto',
        right: 'auto',
        minWidth: `min(${minWidth}px, calc(100vw - ${MARGIN * 2}px))`,
        ...(pos ? null : { visibility: 'hidden' }),
      }}
    >
      {wrapViewport ? <div className="dci-viewport">{children}</div> : children}
    </div>,
    document.body,
  );
}
