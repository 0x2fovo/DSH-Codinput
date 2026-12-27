/**
 * Main Codinput composer surface: header toggles + float drag zone, attachments seat,
 * split editor/preview panes with echo-guarded scroll sync, file intake, and submit/retry toolbar.
 */
import type * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  ComposerFileIntakeTarget, ComposerKeyboard, ContinueState, HostObservable,
  InputActions, InputState, InputTriggerController, UseAccess, UseProjection,
} from '../host-types';
import { stash, useService } from '../services';
import { BODY_HEIGHT_MIN, loadPrefs, savePrefs, usePref, type CodinputPrefs } from '../prefs';
import { addFilesToDraft, bindSessionFilePicker, dragHasFiles } from '../attachments';
import { clearSessionDiag, diagError, diagSession, diagWindow } from '../diag';
import { IconEdit, IconEye, IconLive } from '../icons';
import { t, tBar, useT } from '../i18n';
import { renderMarkdown } from '../markdown';
import { resolveSubmitMode, useBusyEnterBehavior } from '../submission';
import { EditorPane, type DraftMeta, type EditorControl } from './EditorPane';
import { type FloatDragContext } from './FloatingShell';
import { InputSlotSeat } from './InputSlotSeat';
import { AttachmentsSeat, useOfficialAttachmentsActive, type UploadLike } from './AttachmentsSeat';
import { MarkdownView } from './MarkdownView';
import { Toolbar } from './Toolbar';
import { useAdaptiveOverlayHost } from './overlay-host';
import { useSnapshot } from './useSnapshot';

const OVERLAY_SLOT = 'conversation.input.overlay';
const selectBodyHeight = (p: CodinputPrefs): number | null => p.composerBodyHeight;
type DraftKind = 'empty' | 'plain' | 'command';
const classifyDraftKind = (text: string): DraftKind => {
  const s = text.trimStart();
  return s.length === 0 ? 'empty' : s.startsWith('/') ? 'command' : 'plain';
};

export interface CodinputSurfaceProps {
  sessionId: string | undefined;
  state: InputState | undefined;
  actions: InputActions | undefined;
  useProjection: UseProjection | undefined;
  useAccess?: UseAccess | undefined;
  inputStandard?: Record<string, unknown> | undefined;
  placeholder?: string;
  disabled?: boolean;
  blocked?: boolean;
  running?: boolean;
  steeringAvailable?: boolean;
  continueState?: ContinueState;
  resumeQueue?: (() => Promise<void>) | undefined;
  stopShortcut?: HostObservable<readonly string[]> | undefined;
  accessory?: React.ReactNode;
  workspacePickerOpen?: boolean;
  onRequestWorkspace?: (() => void) | undefined;
  occurrence?: 'main' | 'embedded';
  registerFileIntake?: (target: ComposerFileIntakeTarget) => () => void;
  side?: boolean;
  float?: boolean;
  onDragZonePointerDown?: (event: React.PointerEvent<HTMLDivElement>, context?: FloatDragContext) => void;
}

interface AccessFlags {
  readonly promptDenied: boolean;
  readonly cancelDenied: boolean;
  readonly resumeQueueDenied: boolean;
  readonly uploadDenied: boolean;
}
const DEFAULT_ACCESS: AccessFlags = {
  promptDenied: false, cancelDenied: false, resumeQueueDenied: false, uploadDenied: false,
};

export function CodinputSurface(props: CodinputSurfaceProps): JSX.Element {
  return typeof props.useAccess === 'function'
    ? <CodinputSurfaceWithAccess {...props} useAccess={props.useAccess} />
    : <CodinputSurfaceCore {...props} access={DEFAULT_ACCESS} />;
}

function CodinputSurfaceWithAccess(props: CodinputSurfaceProps & { useAccess: UseAccess }): JSX.Element {
  const promptDenied = props.useAccess('session/prompt') === false;
  const cancelDenied = props.useAccess('session/cancel') === false;
  const resumeQueueDenied = props.useAccess('session/resumeQueue') === false;
  const uploadDenied = props.useAccess('fileUploads/upload') === false;
  const access = useMemo<AccessFlags>(
    () => ({ promptDenied, cancelDenied, resumeQueueDenied, uploadDenied }),
    [promptDenied, cancelDenied, resumeQueueDenied, uploadDenied],
  );
  return <CodinputSurfaceCore {...props} access={access} />;
}

function CodinputSurfaceCore(props: CodinputSurfaceProps & { access: AccessFlags }): JSX.Element {
  const {
    sessionId, state, actions, useProjection, access, inputStandard, placeholder, disabled, blocked,
    running, steeringAvailable, side, float, onDragZonePointerDown, continueState, resumeQueue,
    stopShortcut, accessory, workspacePickerOpen, onRequestWorkspace, occurrence, registerFileIntake,
  } = props;
  useT();
  const officialAttachments = useOfficialAttachmentsActive(sessionId);

  const [liveOn, setLiveOn] = useState(() => loadPrefs().defaultLive);
  const [editOn, setEditOn] = useState(() => { const p = loadPrefs(); return p.defaultLive || p.defaultEdit || !p.defaultPreview; });
  const [previewOn, setPreviewOn] = useState(() => { const p = loadPrefs(); return !p.defaultLive && p.defaultPreview; });

  const editorCtlRef = useRef<EditorControl | null>(null);
  const previewOnRef = useRef(previewOn);
  previewOnRef.current = previewOn;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const overlayHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const caretRef = useRef<number | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const allowFloat = occurrence !== 'embedded';
  const isFloat = float === true && allowFloat;
  const overlayAdaptive = side === true || isFloat;
  useAdaptiveOverlayHost(overlayHostRef, cardRef, overlayAdaptive);

  // ---- Local draft mirror & debounced preview ----
  const hostDraft = state?.draft ?? '';
  const [draftKind, setDraftKind] = useState<DraftKind>(() => classifyDraftKind(hostDraft));
  const draftKindRef = useRef<DraftKind>(draftKind);
  const draftRef = useRef<string>(hostDraft);
  const [previewDraft, setPreviewDraft] = useState<string>(hostDraft);
  const previewTimerRef = useRef(0);

  const getLiveDraft = useCallback((): string => editorCtlRef.current?.getDraft() ?? draftRef.current, []);
  const syncPreviewNow = useCallback(() => {
    const latest = getLiveDraft();
    draftRef.current = latest;
    setPreviewDraft(latest);
  }, [getLiveDraft]);
  const schedulePreview = useCallback(() => {
    if (!previewOnRef.current) return;
    if (previewTimerRef.current !== 0) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => { previewTimerRef.current = 0; if (previewOnRef.current) syncPreviewNow(); }, 140);
  }, [syncPreviewNow]);

  const setKind = (next: DraftKind) => { if (next !== draftKindRef.current) { draftKindRef.current = next; setDraftKind(next); } };
  const onDraftMeta = useCallback((m: DraftMeta) => {
    setKind(m.empty ? 'empty' : m.plain ? 'plain' : 'command');
    if (m.dirty && previewOnRef.current) schedulePreview();
  }, [schedulePreview]);
  const onDraftText = useCallback((text: string) => {
    draftRef.current = text; setKind(classifyDraftKind(text));
    if (previewOnRef.current) schedulePreview();
  }, [schedulePreview]);

  const prevHostRef = useRef({ sessionId, hostDraft });
  useEffect(() => {
    const hostChanged = sessionId !== prevHostRef.current.sessionId || hostDraft !== prevHostRef.current.hostDraft;
    prevHostRef.current = { sessionId, hostDraft };
    if (editOn || !hostChanged) return;
    draftRef.current = hostDraft;
    setDraftKind((draftKindRef.current = classifyDraftKind(hostDraft)));
    setPreviewDraft(hostDraft);
  }, [editOn, hostDraft, sessionId]);

  useEffect(() => {
    if (previewTimerRef.current !== 0) { window.clearTimeout(previewTimerRef.current); previewTimerRef.current = 0; }
    if (previewOn) syncPreviewNow();
  }, [previewOn, sessionId, syncPreviewNow]);

  // ---- Top-edge body height resize ----
  const prefBodyHeight = usePref(selectBodyHeight);
  const [bodyHeight, setBodyHeight] = useState<number | null>(prefBodyHeight);
  useEffect(() => { setBodyHeight(prefBodyHeight); }, [prefBodyHeight]);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    cleanupDragRef.current?.();
    const pointerId = event.pointerId;
    const handle = event.currentTarget;
    const bodyEl = bodyRef.current;
    const baseH = bodyHeight ?? Math.max(BODY_HEIGHT_MIN, bodyEl?.getBoundingClientRect().height ?? 0);
    const maxH = Math.max(BODY_HEIGHT_MIN, window.innerHeight - 260);
    handle.dataset.dragging = 'true';
    let nextH = bodyHeight; let moved = false; let committed = false;

    const setVars = (v: number | null) => {
      if (!bodyEl) return;
      for (const prop of ['--dci-body-h', '--dci-body-max'] as const) {
        if (v !== null) bodyEl.style.setProperty(prop, `${v}px`);
        else bodyEl.style.removeProperty(prop);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      moved = true;
      nextH = Math.round(Math.min(maxH, Math.max(BODY_HEIGHT_MIN, baseH - (e.clientY - event.clientY))));
      setVars(nextH);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      committed = moved; detach();
      if (moved) { setBodyHeight(nextH); savePrefs({ composerBodyHeight: nextH }); }
    };
    const listeners: Array<[keyof WindowEventMap, (e: PointerEvent) => void]> = [
      ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp],
    ];
    const detach = () => {
      handle.dataset.dragging = 'false';
      for (const [ev, fn] of listeners) window.removeEventListener(ev, fn as EventListener);
      if (cleanupDragRef.current === detach) cleanupDragRef.current = null;
      if (!committed) setVars(!side && !isFloat ? bodyHeight : null);
    };
    cleanupDragRef.current = detach;
    try { handle.setPointerCapture(pointerId); } catch { /* synthetic event fallback */ }
    for (const [ev, fn] of listeners) window.addEventListener(ev, fn as EventListener);
  };

  // ---- Host conversation services & diagnostics ----
  const conversation = useService('conversation');
  const [, setSvcEpoch] = useState(0);
  useEffect(() => { if (!editOn && !previewOn) setEditOn(true); }, [editOn, previewOn]);

  let triggers: InputTriggerController | undefined;
  let keyboard: ComposerKeyboard | undefined;
  if (sessionId && conversation) {
    try { triggers = conversation.input.inputTriggers(sessionId) ?? undefined; } catch { /* transient */ }
    try { keyboard = conversation.input.keyboard(sessionId); } catch { /* transient */ }
  }
  useEffect(() => {
    if (!sessionId || !conversation || (triggers && keyboard)) return;
    const timer = window.setInterval(() => setSvcEpoch((n) => n + 1), 300);
    const stop = window.setTimeout(() => window.clearInterval(timer), 10_000);
    return () => { window.clearInterval(timer); window.clearTimeout(stop); };
  }, [sessionId, conversation, triggers, keyboard]);

  useEffect(() => (sessionId && conversation ? bindSessionFilePicker(sessionId) : undefined), [sessionId, conversation]);

  useEffect(() => {
    diagSession(sessionId ?? null);
    const w = diagWindow();
    const shellMarker = sessionId ? { surface: true, side: side === true } : undefined;
    if (sessionId) {
      if (triggers) w.__dshCodinputTriggers[sessionId] = triggers;
      if (keyboard) w.__dshCodinputKeyboard[sessionId] = keyboard;
      w.__dshCodinputShell[sessionId] = shellMarker;
    }
    return () => clearSessionDiag(sessionId, triggers, keyboard, shellMarker);
  }, [sessionId, triggers, keyboard, side]);

  const onOverlayPointerDown = useCallback(() => { editorCtlRef.current?.flushAndTrack(); }, []);
  const caretMoved = useCallback((caret: number) => { caretRef.current = caret; }, []);

  // ---- Submit / stop / retry state machine ----
  const onStop = useCallback(() => {
    if (!sessionId) return;
    try {
      const scope = stash.sessions?.scope(sessionId) as { get?: (n: string) => { cancel?: () => Promise<unknown> } } | undefined;
      void scope?.get?.('conversation')?.cancel?.()?.catch?.(() => {});
    } catch { /* session scope absent */ }
  }, [sessionId]);

  const canSteer = steeringAvailable !== false;
  const primarySubmitMode = resolveSubmitMode(useBusyEnterBehavior(), running === true, canSteer);
  const inert = disabled === true || blocked === true;
  const phase = state?.phase;
  const sending = phase === 'sending';
  const machineBusy = phase === 'adjudicating' || phase === 'submitting' || sending;
  const stopKeys = useSnapshot(stopShortcut);
  const uploads = useSnapshot(conversation?.fileUploads) as Record<string, UploadLike> | undefined;
  const attachments = useMemo(() => {
    const ids = state?.attachmentIds;
    if (!ids?.length || typeof conversation?.resolveDraftAttachments !== 'function') return [];
    try { return conversation.resolveDraftAttachments(ids); } catch { return []; }
  }, [state?.attachmentIds, conversation]);
  const uploadsPending = useMemo(() => {
    if (attachments.length === 0) return false;
    const map = uploads ?? {};
    return attachments.some((a) =>
      a.kind === 'file' ? map[a.id]?.status !== 'ready' : map[a.id] !== undefined && map[a.id]?.status !== 'ready',
    );
  }, [attachments, uploads]);

  const { promptDenied, cancelDenied, resumeQueueDenied, uploadDenied } = access;

  const [resumingQueue, setResumingQueue] = useState(false);
  const resumeGenRef = useRef(0);
  useEffect(() => {
    resumeGenRef.current += 1;
    setResumingQueue(false);
  }, [sessionId]);

  const sendGestureRef = useRef<(source?: 'enter' | 'click') => void>(() => {});
  sendGestureRef.current = (source = 'enter') => {
    if (inert || machineBusy || uploadsPending || promptDenied || !actions) return;
    editorCtlRef.current?.flush();
    if (getLiveDraft().trim() === '' && (!state || state.attachmentIds.length === 0)) { keyboard?.steerQueue(); return; }
    if (typeof keyboard?.submit === 'function') keyboard.submit(primarySubmitMode, source);
    else actions.submit();
  };
  const onEnterSend = useCallback(() => sendGestureRef.current('enter'), []);
  const onClickSend = useCallback(() => sendGestureRef.current('click'), []);

  const empty = draftKind === 'empty' && (state?.attachmentIds.length ?? 0) === 0;
  const primaryStops = running === true && canSteer && !sending && (empty || blocked === true);
  const cs = continueState;
  const primaryRetries =
    cs !== undefined && running !== true && !cs.subagentActive && empty &&
    cs.retryableFailure !== undefined && !cs.pendingHumanInput && cs.historyOpen &&
    !cs.submissionPending && !cs.removed && !inert && actions !== undefined &&
    (state?.queue.length ?? 0) === 0 && phase === 'plain' && cs.retry !== undefined;
  const primaryResumesQueue =
    running !== true && canSteer && empty && !inert && !machineBusy && phase === 'plain' &&
    (state?.queue.length ?? 0) > 0 && resumeQueue !== undefined && !resumeQueueDenied;
  const primaryContinues = primaryRetries || primaryResumesQueue;
  const onRetry = useCallback(() => {
    if (cs?.retry !== undefined && cs.retryableFailure !== undefined) cs.retry(cs.retryableFailure);
  }, [cs]);
  const notify = useMemo(() => notifyFor(sessionId), [sessionId]);
  const onResumeQueue = useCallback(() => {
    if (!resumeQueue || resumingQueue) return;
    const gen = ++resumeGenRef.current;
    setResumingQueue(true);
    void resumeQueue()
      .catch(() => { if (resumeGenRef.current === gen) notify?.('error', tBar('tool.resumeQueueFailed')); })
      .finally(() => { if (resumeGenRef.current === gen) setResumingQueue(false); });
  }, [resumeQueue, resumingQueue, notify]);
  const sendDenied = promptDenied && !primaryResumesQueue;
  const sendDisabled = primaryStops ? cancelDenied : (!primaryContinues && empty) || inert || machineBusy || uploadsPending || (primaryResumesQueue && resumingQueue) || actions === undefined;

  // ---- Card-level file intake ----
  const [dropActive, setDropActive] = useState(false);
  const intakeRef = useRef<{ accepts: () => boolean; add: (files: readonly File[], dirs?: ReadonlySet<File>) => void }>({
    accepts: () => false, add: () => {},
  });
  intakeRef.current = {
    accepts: () => !inert && !machineBusy && !uploadDenied && actions !== undefined && sessionId !== undefined,
    add: (files) => { if (intakeRef.current.accepts()) addFilesToDraft(sessionId, actions, files, notify); },
  };
  useEffect(() => {
    if (!registerFileIntake || !cardRef.current || sessionId === undefined) return undefined;
    return registerFileIntake({
      card: cardRef.current, occurrence: occurrence ?? 'main',
      accepts: () => intakeRef.current.accepts(),
      add: (files, dirs) => intakeRef.current.add(files, dirs),
    });
  }, [registerFileIntake, occurrence, sessionId]);

  const intakeFiles = (e: React.SyntheticEvent, files: FileList | null | undefined) => {
    if (uploadDenied || !files?.length) return;
    e.preventDefault(); e.stopPropagation();
    addFilesToDraft(sessionId, actions, files, notify);
  };
  const onPasteCapture = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (inert || machineBusy || uploadDenied) return;
    if (officialAttachments) {
      const inEditor = (e.nativeEvent.composedPath?.() ?? []).some((n) => n instanceof Element && n.classList.contains('cm-content'));
      if (!inEditor && (e.target instanceof Element ? e.target.closest('.cm-content, .dci-cm-host') : null) == null) return;
    }
    intakeFiles(e, e.clipboardData?.files);
  };
  const onDragOverCapture = (e: React.DragEvent<HTMLDivElement>) => {
    if (officialAttachments || inert || machineBusy || uploadDenied) { if (dropActive) setDropActive(false); return; }
    if (!dragHasFiles(e.dataTransfer)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    if (!dropActive) setDropActive(true);
  };
  const onDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!officialAttachments && !e.currentTarget.contains(e.relatedTarget instanceof Node ? e.relatedTarget : null)) setDropActive(false);
  };
  const onDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
    setDropActive(false);
    if (!officialAttachments && !inert && !machineBusy && !uploadDenied) intakeFiles(e, e.dataTransfer?.files);
  };

  // ---- Split editor/preview proportional scroll sync with echo guard ----
  const html = useMemo(() => (previewOn ? renderMarkdown(previewDraft, { surface: 'preview' }) : ''), [previewDraft, previewOn]);
  const splitTimerRef = useRef(0);
  const syncingTargetRef = useRef<HTMLElement | null>(null);
  const syncEchoRafRef = useRef(0);

  const syncPair = useCallback((src: HTMLElement, dst: HTMLElement) => {
    const srcMax = src.scrollHeight - src.clientHeight;
    const dstMax = dst.scrollHeight - dst.clientHeight;
    if (srcMax <= 0 || dstMax <= 0) return;
    const top = (src.scrollTop / srcMax) * dstMax;
    if (Math.abs(dst.scrollTop - top) <= 1) return;
    syncingTargetRef.current = dst;
    if (syncEchoRafRef.current !== 0) window.cancelAnimationFrame(syncEchoRafRef.current);
    syncEchoRafRef.current = window.requestAnimationFrame(() => {
      syncEchoRafRef.current = 0;
      if (syncingTargetRef.current === dst) syncingTargetRef.current = null;
    });
    dst.scrollTop = top;
  }, []);

  useEffect(() => () => {
    if (previewTimerRef.current !== 0) window.clearTimeout(previewTimerRef.current);
    if (splitTimerRef.current !== 0) window.clearTimeout(splitTimerRef.current);
    if (syncEchoRafRef.current !== 0) window.cancelAnimationFrame(syncEchoRafRef.current);
    cleanupDragRef.current?.(); cleanupDragRef.current = null;
  }, []);

  const onEditorScroll = useCallback(() => {
    const ed = viewRef.current?.scrollDOM;
    if (!previewOnRef.current || !ed) return;
    if (syncingTargetRef.current === ed) { syncingTargetRef.current = null; return; }
    if (splitTimerRef.current !== 0) window.clearTimeout(splitTimerRef.current);
    splitTimerRef.current = window.setTimeout(() => {
      splitTimerRef.current = 0;
      if (viewRef.current?.scrollDOM && previewRef.current) syncPair(viewRef.current.scrollDOM, previewRef.current);
    }, 140);
  }, [syncPair]);

  const syncSplitScroll = (e: React.SyntheticEvent<HTMLDivElement>) => {
    const ed = viewRef.current?.scrollDOM; const pv = previewRef.current;
    if (!editOn || !previewOn || e.target !== pv || !ed || !pv) return;
    if (syncingTargetRef.current === pv) { syncingTargetRef.current = null; return; }
    syncPair(pv, ed);
  };

  useEffect(() => {
    if (editOn && previewOn && viewRef.current?.scrollDOM && previewRef.current) syncPair(viewRef.current.scrollDOM, previewRef.current);
  }, [editOn, previewOn, html, sessionId, syncPair]);

  const onDragZoneDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (occurrence === 'embedded') return;
    const barNode = cardRef.current?.closest('.dci-bar-root');
    onDragZonePointerDown?.(e, { sessionId, barRoot: barNode instanceof HTMLElement ? barNode : null, occurrence });
  }, [occurrence, onDragZonePointerDown, sessionId]);

  const dragLabel = isFloat ? t('float.dragToMove') : t('float.dragToFloat');
  const resetBodyHeight = () => { if (!side && !isFloat && bodyHeight !== null) { setBodyHeight(null); savePrefs({ composerBodyHeight: null }); } };
  const workspaceTrigger = inert && onRequestWorkspace !== undefined;
  const onWorkspaceKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!workspaceTrigger || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onRequestWorkspace?.();
  }, [workspaceTrigger, onRequestWorkspace]);

  return (
    <div className="dci-surface" data-side={side || undefined} data-float={isFloat || undefined}>
      <div
        className="dci-card" data-composer-card="codinput" data-occurrence={occurrence} data-session-id={sessionId}
        data-drop={dropActive || undefined} data-workspace-trigger={workspaceTrigger ? 'true' : undefined}
        role={workspaceTrigger ? 'button' : undefined}
        aria-label={workspaceTrigger ? t('hero.chooseWorkspace') : undefined}
        aria-haspopup={workspaceTrigger ? 'menu' : undefined}
        aria-expanded={workspaceTrigger ? workspacePickerOpen === true : undefined}
        tabIndex={workspaceTrigger ? 0 : -1}
        onClick={workspaceTrigger ? onRequestWorkspace : undefined}
        onPointerDown={workspaceTrigger ? (e) => { e.stopPropagation(); } : undefined}
        onKeyDown={workspaceTrigger ? onWorkspaceKeyDown : undefined}
        ref={cardRef}
        onPasteCapture={onPasteCapture} onDragOverCapture={onDragOverCapture} onDragLeave={onDragLeave} onDropCapture={onDropCapture}
      >
        <div
          className="dci-overlay-anchor" data-composer-overlay data-adaptive={overlayAdaptive ? '' : undefined}
          ref={overlayHostRef} onPointerDownCapture={onOverlayPointerDown}
        >
          {sessionId !== undefined ? <InputSlotSeat slot={OVERLAY_SLOT} sessionId={sessionId} standard={inputStandard} /> : null}
        </div>
        <div className="dci-rip" data-axis="y" data-side="top" onPointerDown={startDrag} onDoubleClick={resetBodyHeight} />
        <div className="dci-accessory">
          <Tooltip label={t('head.edit')} side="top" delayMs={500} portal>
            <button
              type="button" className="dci-iconbtn" data-on={editOn && !liveOn} disabled={inert}
              onClick={() => { if (liveOn) setLiveOn(false); else if (previewOn) setEditOn((v) => !v); }}
              aria-label={t('head.edit')}
            >
              <IconEdit size={14} />
            </button>
          </Tooltip>
          <Tooltip label={t('head.live')} side="top" delayMs={500} portal>
            <button
              type="button" className="dci-iconbtn" data-on={liveOn} disabled={inert}
              onClick={() => {
                if (liveOn) { setLiveOn(false); }
                else { setEditOn(true); setPreviewOn(false); setLiveOn(true); }
              }}
              aria-label={t('head.live')}
            >
              <IconLive size={14} />
            </button>
          </Tooltip>
          <Tooltip label={t('head.preview')} side="top" delayMs={500} portal>
            <button
              type="button" className="dci-iconbtn" data-on={previewOn} disabled={inert}
              onClick={() => {
                if (liveOn) {
                  const latest = getLiveDraft();
                  editorCtlRef.current?.flush();
                  draftRef.current = latest;
                  setPreviewDraft(latest);
                  setLiveOn(false); setEditOn(false); setPreviewOn(true);
                } else if (editOn) {
                  setPreviewOn((v) => !v);
                }
              }}
              aria-label={t('head.preview')}
            >
              <IconEye size={14} />
            </button>
          </Tooltip>
          {!side && allowFloat && !inert ? (
            <Tooltip label={dragLabel} side="top" delayMs={500} portal>
              <div className="dci-float-dragzone" aria-label={dragLabel} onPointerDown={onDragZoneDown} />
            </Tooltip>
          ) : null}
        </div>
        {accessory !== undefined && <div className="dci-host-accessory">{accessory}</div>}
        <AttachmentsSeat
          sessionId={sessionId} state={state} actions={actions} standard={inputStandard}
          useProjection={useProjection} disabled={inert} machineBusy={machineBusy} onNotify={notify}
        />
        <div
          className="dci-body" ref={bodyRef} data-split={editOn && previewOn}
          data-live={liveOn && !previewOn ? 'true' : undefined}
          data-resized={!side && !isFloat && bodyHeight !== null ? 'true' : undefined}
          onScrollCapture={syncSplitScroll}
          style={!side && !isFloat && bodyHeight !== null
            ? ({ '--dci-body-h': `${bodyHeight}px`, '--dci-body-max': `${bodyHeight}px` } as React.CSSProperties) : undefined}
        >
          {editOn ? (
            <EditorPane
              state={state} actions={actions} triggers={triggers} keyboard={keyboard}
              onSendGesture={onEnterSend} placeholder={placeholder ?? t('editor.placeholder')}
              viewRef={viewRef} editorCtlRef={editorCtlRef} onDraftText={onDraftText} onDraftMeta={onDraftMeta}
              onEditorScroll={onEditorScroll} bodyRef={bodyRef} autoGrow={!side && !isFloat && bodyHeight === null}
              onCaretMoved={caretMoved} disabled={inert || sending} autoFocus={occurrence !== 'embedded'}
              solo={!previewOn} livePreview={liveOn && !previewOn} stateKey={sessionId ?? 'hero'}
            />
          ) : null}
          {previewOn ? (
            <div className="dci-preview" data-solo={!editOn} ref={previewRef}>
              {html ? <MarkdownView html={html} surface="preview" /> : <span style={{ opacity: 0.4 }}>{t('preview.empty')}</span>}
            </div>
          ) : null}
        </div>
        <Toolbar
          sessionId={sessionId} state={state} actions={actions} triggers={triggers} keyboard={keyboard}
          caretRef={caretRef} useProjection={useProjection} disabled={disabled === true} blocked={blocked === true}
          running={running === true} primaryStops={primaryStops} primaryRetries={primaryRetries}
          primaryResumesQueue={primaryResumesQueue} cancelDenied={cancelDenied} sendDenied={sendDenied}
          stopKeys={stopKeys} onRetry={onRetry} onResumeQueue={onResumeQueue}
          onStop={onStop} subagentActive={continueState?.subagentActive} onNotify={notify} onSend={onClickSend}
          primarySubmitMode={primarySubmitMode} steeringAvailable={canSteer} uploadsPending={uploadsPending} sendDisabled={sendDisabled}
          inputStandard={inputStandard} draftKind={draftKind} getDraft={getLiveDraft}
          onBeforeHostAction={onOverlayPointerDown}
        />
      </div>
    </div>
  );
}

function notifyFor(sessionId: string | undefined): ((level: 'info' | 'error', text: string) => void) | undefined {
  if (!sessionId) return undefined;
  return (level, text) => {
    try {
      const actx = stash.sessions?.scope(sessionId);
      if (actx && stash.conversation) stash.conversation.input.for(actx).notify(level, text);
    } catch (error) { diagError('notify', error); }
  };
}
