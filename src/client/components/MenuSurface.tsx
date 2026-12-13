import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredOverlay, type AnchorRect, type OverlayCloseReason } from './useAnchoredOverlay';

export interface MenuSurfaceProps {
  anchor: HTMLElement | null; initialRect?: AnchorRect | null; onClose(): void; children: ReactNode;
  alignEnd?: boolean; minWidth?: number; side?: 'top' | 'bottom'; wrapViewport?: boolean;
  role?: 'menu' | 'dialog'; ariaLabel?: string;
}

const MARGIN = 12;
const ITEM_SEL =
  '.dci-item:not(:disabled), .dci-cell:not(:disabled), [role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)';

export function MenuSurface(props: MenuSurfaceProps): JSX.Element {
  const { anchor, initialRect, onClose, children, alignEnd, minWidth = 218, side = 'top', wrapViewport = true, role = 'menu', ariaLabel } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const outsideRef = useRef(false);
  const focusedRef = useRef(false);

  const handleClose = useCallback((reason?: OverlayCloseReason): void => {
    outsideRef.current = reason === 'outside';
    onCloseRef.current();
  }, []);

  const pos = useAnchoredOverlay({
    open: Boolean(anchor), anchor, panelRef: ref, onClose: handleClose,
    side, alignEnd, gap: 8, bottomGap: 4, margin: MARGIN, initialRect,
  });

  useEffect(() => {
    const el = ref.current;
    if (focusedRef.current || !pos || !el) return;
    focusedRef.current = true;
    if (el.contains(document.activeElement)) return;
    const target = role === 'dialog'
      ? el.querySelector<HTMLElement>('[autofocus], input:not(:disabled), button:not(:disabled)') ?? el
      : el.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ?? el.querySelector<HTMLElement>(ITEM_SEL) ?? el;
    target.focus({ preventScroll: true });
  }, [pos, role]);

  useEffect(() => () => {
    const target = anchorRef.current;
    if (outsideRef.current || !target || !target.isConnected || target.hasAttribute('disabled')) return;
    if (target instanceof HTMLButtonElement && target.disabled) return;
    target.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (role === 'dialog' && isInput && e.key !== 'ArrowDown') return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = ref.current ? Array.from(ref.current.querySelectorAll<HTMLElement>(ITEM_SEL)) : [];
    if (items.length === 0) return;
    e.preventDefault();
    const cur = document.activeElement instanceof HTMLElement ? items.indexOf(document.activeElement) : -1;
    const next = e.key === 'ArrowDown' ? (cur >= 0 ? (cur + 1) % items.length : 0)
      : e.key === 'ArrowUp' ? (cur >= 0 ? (cur - 1 + items.length) % items.length : items.length - 1)
        : e.key === 'Home' ? 0 : items.length - 1;
    items[next]?.focus({ preventScroll: false });
  };

  return createPortal(
    <div
      ref={ref}
      className="dci-menu"
      role={role}
      aria-label={ariaLabel}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      style={{
        left: pos?.left ?? 0, top: pos?.top ?? 0, bottom: 'auto', right: 'auto',
        minWidth: `min(${minWidth}px, calc(100vw - ${MARGIN * 2}px))`,
        ...(pos ? null : { visibility: 'hidden' }),
      }}
    >
      {wrapViewport ? <div className="dci-viewport">{children}</div> : children}
    </div>,
    document.body,
  );
}
