/**
 * 权限菜单：官方 PermissionSelect 复刻。事实源是宿主投影
 * useProjection("permissions")（{ currentValue, options }），触发器
 * （模式 glyph + 标签 + chevron，open 时旋转）、上方 Menu（三项 +
 * glyph + 选中勾）与「完全权限」的 RiskConfirmation 模态确认都按官方
 * 流程：选完全权限先关菜单、弹确认框，勾选后才提交 /permission 命令。
 * 投影缺席时整个按钮不渲染（同官方 value === undefined 返回 null）。
 */

import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { InputActions, UseProjection } from '../host-types';
import { t } from '../i18n';
import {
  fullAccessConfirm,
  PERMISSION_PRESET_IDS,
  applyPermission,
  permissionLabel,
  type PermissionProjection,
} from '../permission';
import {IconShieldBarsOfficial,
  IconShieldCheckOfficial,
  IconShieldWriteOfficial,
  IconWarningOfficial,
  IconX,
  MenuCheck,
} from '../icons';
import { MenuSurface } from './MenuSurface';
import { useMenuAnchor } from './useAnchoredOverlay';

export interface PermissionMenuProps {
  sessionId: string | undefined;
  actions: InputActions | undefined;
  currentDraft: string;
  /** 取最新本地草稿（草稿交换退化时要回写「当下」内容，不能用渲染时快照）。 */
  getCurrentDraft?(): string;
  useProjection: UseProjection | undefined;
  /** owner disabled（blocked/removed 场景锁住触发器）。 */
  disabled?: boolean;
  onNotify?(level: 'info' | 'error', text: string): void;
}

const FULL_ACCESS = 'danger-full-access';

/** 官方 permissionGlyphs：每个预设一枚专属盾 glyph；未知值无 glyph。 */
function glyph(value: string): JSX.Element | undefined {
  if (value === 'read-only') return <IconShieldCheckOfficial size={16} />;
  if (value === 'workspace-write') return <IconShieldWriteOfficial size={16} />;
  if (value === FULL_ACCESS) return <IconShieldBarsOfficial size={16} />;
  return undefined;
}

export function PermissionMenu(props: PermissionMenuProps): JSX.Element | null {
  if (typeof props.useProjection !== 'function') return null;
  return <PermissionMenuLive {...props} useProjection={props.useProjection} />;
}

function PermissionMenuLive(props: PermissionMenuProps & { useProjection: UseProjection }): JSX.Element | null {
  const { sessionId, actions, currentDraft, getCurrentDraft, useProjection, disabled, onNotify } = props;
  // 官方同款事实源：宿主投影（无条件调用，Hook 序严格恒定）。
  const permissions = useProjection('permissions') as PermissionProjection | undefined;
  const [pick, setPick] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const { ref: triggerRef, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 会话切换时立即重置菜单、高危确认弹窗与在途提交态，杜绝跨会话误提权。
  useEffect(() => {
    requestSeqRef.current += 1;
    close();
    setAcknowledged(false);
    setConfirmation(null);
    setPick(null);
  }, [sessionId, close]);

  // locked/无值时收起（官方 useEffect 同语义）。
  useEffect(() => {
    if (!disabled && permissions !== undefined) return;
    close();
    setAcknowledged(false);
    setConfirmation(null);
  }, [disabled, permissions, close]);

  // alpha 权限投影只含 currentValue（选项目录移至宿主 permission catalog）：
  // 触发器以 currentValue 显示；选项用内建三预设，当前值不在其中时补入兜底。
  if (!permissions || typeof permissions.currentValue !== 'string') return null;

  const busy = pick !== null || confirmation !== null;
  const currentValue = pick ?? permissions.currentValue;
  const currentLabel = permissionLabel(currentValue, currentValue);

  // 官方顺序：内建三预设按目录序，当前值不在其中时附加兜底。
  const items = [...PERMISSION_PRESET_IDS, ...(PERMISSION_PRESET_IDS.includes(currentValue) ? [] : [currentValue])].map((id) => ({
    id,
    label: permissionLabel(id, id),
    icon: glyph(id),
  }));

  const submit = (id: string): void => {
    const targetSession = sessionId;
    if (!targetSession) return;
    const seq = ++requestSeqRef.current;
    setPick(id);
    applyPermission(targetSession, id, actions, getCurrentDraft?.() ?? currentDraft)
      .then((outcome) => {
        if (!mountedRef.current || sessionRef.current !== targetSession || requestSeqRef.current !== seq) return;
        if (!outcome.ok) onNotify?.('error', outcome.message ?? t('perm.switchFailed'));
      })
      .finally(() => {
        if (mountedRef.current && sessionRef.current === targetSession && requestSeqRef.current === seq) {
          setPick(null);
        }
      });
  };

  const choose = (id: string): void => {
    close();
    if (id === permissions.currentValue) return;
    if (id === FULL_ACCESS) {
      setAcknowledged(false);
      setConfirmation(id);
      return;
    }
    submit(id);
  };

  const closeConfirmation = (): void => {
    setAcknowledged(false);
    setConfirmation(null);
  };

  const confirmFullAccess = (): void => {
    if (disabled || !acknowledged || confirmation === null) return;
    const id = confirmation;
    closeConfirmation();
    submit(id);
  };
  const currentGlyph = glyph(currentValue);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="dci-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("perm.trigger", { name: currentLabel })}
        title={undefined}
        disabled={disabled || busy}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
      >
        {currentGlyph !== undefined ? (
          <span className="dci-triggerIcon" aria-hidden="true">
            {currentGlyph}
          </span>
        ) : null}
        <span className="dci-triggerLabel">{currentLabel}</span>
        <span className="dci-chev" data-open={open} aria-hidden="true">
          <IconChevronDownOutlineRegular size={14} />
        </span>
      </button>

      {open && anchor ? (
        <MenuSurface anchor={anchor} initialRect={anchorRect} onClose={close} ariaLabel={t("perm.trigger", { name: currentLabel })}>
          {items.map((item) => {
            const active = item.id === currentValue;
            return (
              <button
                key={item.id}
                type="button"
                className="dci-item"
                role="menuitemradio"
                aria-checked={active}
                disabled={busy}
                onClick={() => choose(item.id)}
              >
                {item.icon !== undefined ? (
                  <span className="dci-itemIcon" aria-hidden="true">
                    {item.icon}
                  </span>
                ) : null}
                <span className="dci-itemLabel">{item.label}</span>
                {active ? (
                  <span className="dci-check" aria-hidden="true">
                    <MenuCheck size={16} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </MenuSurface>
      ) : null}

      <RiskConfirmation
        open={confirmation !== null}
        acknowledged={acknowledged}
        disabled={disabled === true}
        restoreFocusRef={triggerRef}
        onAcknowledgedChange={setAcknowledged}
        onCancel={closeConfirmation}
        onConfirm={confirmFullAccess}
      />
    </>
  );
}

const MODAL_FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [href], select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)';

/** 官方 RiskConfirmation（Modal + 警示行 + 勾选 + 取消/启用）。 */
function RiskConfirmation(props: {
  open: boolean;
  acknowledged: boolean;
  disabled: boolean;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onAcknowledgedChange(checked: boolean): void;
  onCancel(): void;
  onConfirm(): void;
}): JSX.Element | null {
  const { open, acknowledged, disabled, restoreFocusRef, onAcknowledgedChange, onCancel, onConfirm } = props;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const checkboxRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      checkboxRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev !== document.body && prev.isConnected && !prev.hasAttribute('disabled')) {
        prev.focus({ preventScroll: true });
      } else {
        const fallback = restoreFocusRef?.current;
        if (fallback && fallback.isConnected && !fallback.hasAttribute('disabled')) {
          fallback.focus({ preventScroll: true });
        }
      }
    }
  }, [open, restoreFocusRef]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancelRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE));
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!open) return null;
  const copy = fullAccessConfirm();
  return createPortal(
    <div className="dci-modal-root" role="presentation">
      <div className="dci-modal-mask" aria-hidden="true" onClick={onCancel} />
      <div
        ref={dialogRef}
        className="dci-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="dci-modal-content">
          <div className="dci-modal-header">
            <h2 id={titleId} className="dci-modal-title">{copy.title}</h2>
            <button type="button" className="dci-modal-close" aria-label={t('perm.close')} onClick={onCancel}>
              <IconX size={14} />
            </button>
          </div>
          <div className="dci-modal-body">
            <div className="dci-confirm-warning">
              <span className="dci-confirm-warningIcon" aria-hidden="true">
                <IconWarningOfficial size={18} />
              </span>
              <p>{copy.description}</p>
            </div>
            <label className="dci-confirm-ack">
              <input
                ref={checkboxRef}
                type="checkbox"
                checked={acknowledged}
                disabled={disabled}
                autoFocus
                onChange={(e) => onAcknowledgedChange(e.currentTarget.checked)}
              />
              <span>{copy.acknowledgeLabel}</span>
            </label>
          </div>
        </div>
        <div className="dci-modal-footer">
          <button type="button" className="dci-btn dci-btn-outline dci-btn-cancel" onClick={onCancel}>
            {copy.cancelLabel}
          </button>
          <button
            type="button"
            className="dci-btn dci-btn-primary dci-btn-confirm"
            disabled={disabled || !acknowledged}
            onClick={onConfirm}
          >
            {copy.enableLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
