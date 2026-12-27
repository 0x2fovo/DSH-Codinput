import { IconPlusOutlineMedium, IconTriangleRightFillRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { ComposerKeyboard, InputActions, InputState, InputTriggerController, UseProjection } from '../host-types';
import { tBar, useT } from '../i18n';
import { IconSendOfficial, IconStopOfficial } from '../icons';
import { openCommandMenu } from '../triggers';
import { InputSingleSlot, InputSlotSeat } from './InputSlotSeat';
import { ModelMenu } from './ModelMenu';
import { ModelSlot } from './ModelSlot';
import { PermissionMenu } from './PermissionMenu';
import { VoiceActivity } from './VoiceActivity';
import { useSlotDeclaration } from './slotEntry';
import { useSnapshot } from './useSnapshot';

export interface ToolbarProps {
  sessionId: string | undefined;
  state: InputState | undefined;
  actions: InputActions | undefined;
  triggers: InputTriggerController | undefined;
  keyboard?: ComposerKeyboard | undefined;
  caretRef: { current: number | null };
  useProjection: UseProjection | undefined;
  inputStandard?: Record<string, unknown> | undefined;
  disabled?: boolean;
  blocked?: boolean;
  running?: boolean;
  primarySubmitMode?: 'steer' | 'queue';
  steeringAvailable?: boolean;
  uploadsPending?: boolean;
  sendDisabled?: boolean;
  primaryStops?: boolean;
  primaryRetries?: boolean;
  primaryResumesQueue?: boolean;
  cancelDenied?: boolean;
  sendDenied?: boolean;
  stopKeys?: readonly string[] | undefined;
  subagentActive?: boolean;
  draftKind?: 'empty' | 'plain' | 'command';
  onNotify?(level: 'info' | 'error', text: string): void;
  onSend(): void;
  onRetry?(): void;
  onResumeQueue?(): void;
  onStop?(): void;
  getDraft?(): string;
  onBeforeHostAction?(): void;
}

const keepFocus = (event: MouseEvent): void => { event.preventDefault(); };

function observeControlRow(row: HTMLDivElement | null): (() => void) | undefined {
  if (!row) return undefined;
  let raf = 0;
  let disposed = false;
  const measure = (): void => {
    raf = 0;
    if (disposed || !row.isConnected) return;
    row.removeAttribute('data-model-compact');
    const style = getComputedStyle(row);
    const available = row.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const widths = Array.from(row.children, (c) => c.getBoundingClientRect().width).filter((w) => w > 0);
    const needed = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, widths.length - 1) * (parseFloat(style.columnGap) || 0);
    row.toggleAttribute('data-model-compact', needed > available);
  };
  const schedule = (): void => { if (!disposed && raf === 0) raf = window.requestAnimationFrame(measure); };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  if (ro) { ro.observe(row); for (const c of row.children) ro.observe(c); }
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
  mo?.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  document.fonts?.addEventListener('loadingdone', schedule);
  measure();
  return () => {
    disposed = true;
    if (raf !== 0) window.cancelAnimationFrame(raf);
    ro?.disconnect();
    mo?.disconnect();
    document.fonts?.removeEventListener('loadingdone', schedule);
  };
}

export function Toolbar(props: ToolbarProps): JSX.Element {
  const { sessionId, state, actions, triggers, keyboard, caretRef, useProjection, disabled, blocked, running, onNotify, inputStandard } = props;
  useT();
  const rowRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => observeControlRow(rowRef.current), []);

  const hostDraft = state?.draft ?? '';
  const draftKind = props.draftKind ?? (hostDraft.trim() === '' ? 'empty' : hostDraft.trimStart().startsWith('/') ? 'command' : 'plain');
  const sending = state?.phase === 'sending';
  const locked = disabled === true || blocked === true;
  const hasSessionState = state !== undefined && sessionId !== undefined;
  const modelSeatLocked = disabled === true || !(hasSessionState && actions !== undefined);
  const plainDraft = !(draftKind === 'empty' && !(state?.attachmentIds?.length)) && state?.phase === 'plain' && draftKind !== 'command';
  const canSteer = props.steeringAvailable !== false;
  const interruptible = running === true && (props.subagentActive ? canSteer && !props.primaryStops : sending && canSteer);
  const primaryContinues = props.primaryRetries === true || props.primaryResumesQueue === true;
  const primaryLabel = props.primaryResumesQueue === true ? tBar('tool.resumeQueue')
    : props.primaryStops ? tBar('tool.stop')
      : sending ? tBar('tool.sending')
        : props.primaryRetries === true ? tBar('tool.continue')
          : running === true && canSteer && !locked && props.uploadsPending !== true && plainDraft
            ? tBar((props.primarySubmitMode ?? 'queue') === 'steer' ? 'tool.sendSteer' : 'tool.sendQueue')
            : tBar('tool.send');
  const stopHidden = props.cancelDenied === true;
  const primaryHidden = props.primaryStops ? props.cancelDenied === true : props.sendDenied === true;

  const [voiceActive, setVoiceActive] = useState(false);
  const onVoiceActiveChange = useCallback((active: boolean): void => setVoiceActive(active), []);
  useEffect(() => { setVoiceActive(false); }, [sessionId]);

  const commandMenuOpen = useSnapshot(triggers?.launcher) === 'command';
  const permDeclared = useSlotDeclaration('conversation.input.permission') === 'declared';
  const planDeclared = useSlotDeclaration('conversation.input.plan') === 'declared';
  const activityDeclared = useSlotDeclaration('conversation.input.activity') === 'declared';
  const onCommandClick = (): void => {
    if (!triggers) return;
    props.onBeforeHostAction?.();
    openCommandMenu(triggers, keyboard, caretRef.current ?? 0);
  };

  const permissionFallback = useMemo(
    () => <PermissionMenu sessionId={sessionId} actions={actions} currentDraft={state?.draft ?? ''} getCurrentDraft={props.getDraft} useProjection={useProjection} disabled={locked} onNotify={onNotify} />,
    [sessionId, actions, props.getDraft, useProjection, locked, onNotify],
  );
  const seatOwnerProps = useMemo(() => ({ locked }), [locked]);
  const modelFallback = useMemo(() => <ModelMenu sessionId={sessionId} onNotify={onNotify} />, [sessionId, onNotify]);

  return (
    <div className="dci-row" ref={rowRef}>
      <div className="dci-tools" hidden={voiceActive}>
        <Tooltip label={tBar('tool.command')} side="top" delayMs={500} disabled={locked || !triggers} portal>
          <button type="button" className="dci-add" aria-label={tBar('tool.command')} aria-haspopup="listbox"
            aria-expanded={commandMenuOpen} disabled={locked || !triggers} onMouseDown={keepFocus} onClick={onCommandClick}>
            <IconPlusOutlineMedium size={14} />
          </button>
        </Tooltip>
        <div className="dci-modes">
          {permDeclared ? <InputSingleSlot slot="conversation.input.permission" sessionId={sessionId} standard={inputStandard} ownerProps={seatOwnerProps} fallback={permissionFallback} /> : permissionFallback}
          {planDeclared && <InputSingleSlot slot="conversation.input.plan" sessionId={sessionId} standard={inputStandard} ownerProps={seatOwnerProps} />}
        </div>
        {hasSessionState && <InputSlotSeat slot="conversation.input.left" sessionId={sessionId} standard={inputStandard} />}
      </div>
      <div className={voiceActive ? 'dci-trailing dci-trailing-active' : 'dci-trailing'}>
        <div className="dci-standard-controls" hidden={voiceActive}>
          {hasSessionState && <InputSlotSeat slot="conversation.input.right" sessionId={sessionId} standard={inputStandard} />}
          <div className="dci-model">
            <ModelSlot sessionId={sessionId} standard={inputStandard} locked={modelSeatLocked} fallback={modelFallback} />
          </div>
        </div>
        {hasSessionState && activityDeclared && (
          <div className={voiceActive ? 'dci-voice-seat dci-voice-seat-expanded' : 'dci-voice-seat'}>
            <VoiceActivity sessionId={sessionId} standard={inputStandard} inputActions={actions} locked={locked} onActiveChange={onVoiceActiveChange} />
          </div>
        )}
        {interruptible && !stopHidden && (
          <Tooltip label={tBar('tool.stop')} shortcutKeys={props.stopKeys} side="top" delayMs={500} disabled={!props.onStop} portal>
            <button type="button" className="dci-send" aria-label={tBar('tool.stop')} disabled={!props.onStop} onMouseDown={keepFocus} onClick={props.onStop}><IconStopOfficial size={16} /></button>
          </Tooltip>
        )}
        {!primaryHidden && (
          <Tooltip label={primaryLabel} shortcutKeys={props.primaryStops ? props.stopKeys : undefined} side="top" delayMs={500} disabled={props.sendDisabled === true} portal>
            <button
              type="button" className="dci-send" aria-label={primaryLabel} aria-busy={sending}
              data-sending={sending ? '' : undefined} disabled={props.sendDisabled} onMouseDown={keepFocus}
              onClick={() => (props.primaryResumesQueue ? props.onResumeQueue?.() : props.primaryRetries ? props.onRetry?.() : props.primaryStops ? props.onStop?.() : props.onSend())}
            >
              {props.primaryStops ? <IconStopOfficial size={16} />
                : sending ? (
                  <svg className="dci-sending-spinner" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
                    <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                ) : primaryContinues ? <IconTriangleRightFillRegular size={16} className="dci-continue-icon" />
                  : <IconSendOfficial size={16} />}
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  );
}
