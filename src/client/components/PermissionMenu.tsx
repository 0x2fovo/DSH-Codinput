import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { InputActions, UseProjection } from '../host-types';
import { t } from '../i18n';
import { IconShieldBarsOfficial, IconShieldCheckOfficial, IconShieldWriteOfficial, IconWarningOfficial, IconX, MenuCheck } from '../icons';
import { PERMISSION_PRESET_IDS, applyPermission, fullAccessConfirm, permissionLabel, type PermissionProjection } from '../permission';
import { MenuSurface } from './MenuSurface';
import { useMenuAnchor } from './useAnchoredOverlay';

export interface PermissionMenuProps {
  sessionId: string | undefined; actions: InputActions | undefined; currentDraft: string;
  getCurrentDraft?(): string; useProjection: UseProjection | undefined; disabled?: boolean;
  onNotify?(level: 'info' | 'error', text: string): void;
}

const FULL_ACCESS = 'danger-full-access';
const MODAL_FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [href], select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)';
const glyph = (v: string): JSX.Element | undefined =>
  v === 'read-only' ? <IconShieldCheckOfficial size={16} />
    : v === 'workspace-write' ? <IconShieldWriteOfficial size={16} />
      : v === FULL_ACCESS ? <IconShieldBarsOfficial size={16} /> : undefined;

export function PermissionMenu(props: PermissionMenuProps): JSX.Element | null {
  return typeof props.useProjection === 'function' ? <PermissionMenuLive {...props} useProjection={props.useProjection} /> : null;
}

function PermissionMenuLive(props: PermissionMenuProps & { useProjection: UseProjection }): JSX.Element | null {
  const { sessionId, actions, currentDraft, getCurrentDraft, useProjection, disabled, onNotify } = props;
  const permissions = useProjection('permissions') as PermissionProjection | undefined;
  const [pick, setPick] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const { ref: triggerRef, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const mountedRef = useRef(true);
  const seqRef = useRef(0);

  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  useEffect(() => { seqRef.current += 1; close(); setAcknowledged(false); setConfirmation(null); setPick(null); }, [sessionId, close]);
  useEffect(() => { if (disabled || permissions === undefined) { close(); setAcknowledged(false); setConfirmation(null); } }, [disabled, permissions, close]);

  if (!permissions || typeof permissions.currentValue !== 'string') return null;

  const busy = pick !== null || confirmation !== null;
  const currentValue = pick ?? permissions.currentValue;
  const currentLabel = permissionLabel(currentValue, currentValue);
  const currentGlyph = glyph(currentValue);
  const ids = PERMISSION_PRESET_IDS.includes(currentValue) ? PERMISSION_PRESET_IDS : [...PERMISSION_PRESET_IDS, currentValue];

  const submit = (id: string): void => {
    if (!sessionId) return;
    const targetSession = sessionId;
    const seq = ++seqRef.current;
    setPick(id);
    const isFresh = (): boolean => mountedRef.current && sessionRef.current === targetSession && seqRef.current === seq;
    applyPermission(targetSession, id, actions, getCurrentDraft?.() ?? currentDraft)
      .then((outcome) => { if (isFresh() && !outcome.ok) onNotify?.('error', outcome.message ?? t('perm.switchFailed')); })
      .finally(() => { if (isFresh()) setPick(null); });
  };
  const closeConfirm = (): void => { setAcknowledged(false); setConfirmation(null); };
  const choose = (id: string): void => {
    close();
    if (id === permissions.currentValue) return;
    if (id === FULL_ACCESS) { setAcknowledged(false); setConfirmation(id); return; }
    submit(id);
  };

  return (
    <>
      <button
        ref={triggerRef} type="button" className="dci-trigger"
        aria-haspopup="menu" aria-expanded={open} aria-label={t('perm.trigger', { name: currentLabel })}
        disabled={disabled || busy} onMouseDown={(e) => e.preventDefault()} onClick={toggle}
      >
        {currentGlyph && <span className="dci-triggerIcon" aria-hidden="true">{currentGlyph}</span>}
        <span className="dci-triggerLabel">{currentLabel}</span>
        <span className="dci-chev" data-open={open} aria-hidden="true"><IconChevronDownOutlineRegular size={14} /></span>
      </button>
      {open && anchor && (
        <MenuSurface anchor={anchor} initialRect={anchorRect} onClose={close} ariaLabel={t('perm.trigger', { name: currentLabel })}>
          {ids.map((id) => (
            <button key={id} type="button" className="dci-item" role="menuitemradio" aria-checked={id === currentValue} disabled={busy} onClick={() => choose(id)}>
              {glyph(id) && <span className="dci-itemIcon" aria-hidden="true">{glyph(id)}</span>}
              <span className="dci-itemLabel">{permissionLabel(id, id)}</span>
              {id === currentValue && <span className="dci-check" aria-hidden="true"><MenuCheck size={16} /></span>}
            </button>
          ))}
        </MenuSurface>
      )}
      <RiskConfirmation
        open={confirmation !== null} acknowledged={acknowledged} disabled={disabled === true}
        restoreFocusRef={triggerRef} onAcknowledgedChange={setAcknowledged} onCancel={closeConfirm}
        onConfirm={() => { if (disabled || !acknowledged || confirmation === null) return; const id = confirmation; closeConfirm(); submit(id); }}
      />
    </>
  );
}

function RiskConfirmation(p: {
  open: boolean; acknowledged: boolean; disabled: boolean; restoreFocusRef?: RefObject<HTMLElement | null>;
  onAcknowledgedChange(checked: boolean): void; onCancel(): void; onConfirm(): void;
}): JSX.Element | null {
  const { open, acknowledged, disabled, restoreFocusRef, onAcknowledgedChange, onCancel, onConfirm } = p;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const checkboxRef = useRef<HTMLInputElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      checkboxRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      const target = prev && prev !== document.body && prev.isConnected && !prev.hasAttribute('disabled') ? prev : restoreFocusRef?.current;
      if (target && target.isConnected && !target.hasAttribute('disabled')) target.focus({ preventScroll: true });
    }
  }, [open, restoreFocusRef]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancelRef.current(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const list = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE));
      if (list.length === 0) { e.preventDefault(); return; }
      const edge = e.shiftKey ? list[0] : list[list.length - 1];
      const wrap = e.shiftKey ? list[list.length - 1] : list[0];
      if (document.activeElement === edge || !dialogRef.current.contains(document.activeElement)) { e.preventDefault(); wrap.focus(); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!open) return null;
  const copy = fullAccessConfirm();
  return createPortal(
    <div className="dci-modal-root" role="presentation">
      <div className="dci-modal-mask" aria-hidden="true" onClick={onCancel} />
      <div ref={dialogRef} className="dci-modal-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dci-modal-content">
          <div className="dci-modal-header">
            <h2 id={titleId} className="dci-modal-title">{copy.title}</h2>
            <button type="button" className="dci-modal-close" aria-label={t('perm.close')} onClick={onCancel}><IconX size={14} /></button>
          </div>
          <div className="dci-modal-body">
            <div className="dci-confirm-warning">
              <span className="dci-confirm-warningIcon" aria-hidden="true"><IconWarningOfficial size={18} /></span>
              <p>{copy.description}</p>
            </div>
            <label className="dci-confirm-ack">
              <input ref={checkboxRef} type="checkbox" checked={acknowledged} disabled={disabled} autoFocus onChange={(e) => onAcknowledgedChange(e.currentTarget.checked)} />
              <span>{copy.acknowledgeLabel}</span>
            </label>
          </div>
        </div>
        <div className="dci-modal-footer">
          <button type="button" className="dci-btn dci-btn-outline dci-btn-cancel" onClick={onCancel}>{copy.cancelLabel}</button>
          <button type="button" className="dci-btn dci-btn-primary dci-btn-confirm" disabled={disabled || !acknowledged} onClick={onConfirm}>{copy.enableLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
