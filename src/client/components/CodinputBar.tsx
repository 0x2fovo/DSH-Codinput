/** 主输入接管条目：`conversation.composer.bar`（priority -1，normal/float/side 三态单实例 + 固定底部 StatsRow）。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { ContinueState, InputState, SessionMaybeStandard, SlotRegisterOptions, UseProjection } from '../host-types';
import { usePref, type CodinputPrefs } from '../prefs';
import { useSidebarInputCarried } from '../sideinput';
import { setBarInjected, clearBarInjected, extractOfficialBarInject, type BarInjectedFace } from '../barinject';
import { useContinueState, useSessionStatus, type SessionSelectorHook } from '../continuation';
import { CodinputBall } from './ExpandBall';
import { CodinputSurface } from './CodinputSurface';
import { FloatingShell, FloatModeFeedback, beginFloatDrag } from './FloatingShell';
import { StatsRowMemo } from './StatsRow';
import { cancelChatFlip, playChatFlip } from '../float-flip';
import { useSlotEntries, useStableKit } from './slotEntry';
import { PLUGIN_ID } from '../util';

interface BarOwner {
  variant: 'hero' | 'composer'; occurrence?: 'main' | 'embedded';
  blocked?: { readonly reason: string }; disabled?: boolean; placeholder?: string;
  workspacePickerOpen?: boolean; onRequestWorkspace?: () => void; accessory?: ReactNode;
}
type BarProps = BarOwner & BarInjectedFace & SessionMaybeStandard;

const BAR_SLOT = 'conversation.composer.bar';
const selectMode = (p: CodinputPrefs): CodinputPrefs['mode'] => p.mode;
const selectIdentity = (s: InputState): InputState => s;
type OfficialBarInject = Pick<BarInjectedFace, 'retry' | 'resumeQueue' | 'registerFileIntake' | 'stopShortcut'>;
const OMIT_BAR_VIEW_KEYS = ['running', 'steeringAvailable', 'continueState', 'effectiveInjected'] as const;

function useEffectiveBarInjected(props: BarProps): OfficialBarInject {
  const barEntries = useSlotEntries(BAR_SLOT);
  const cacheRef = useRef<{ entries: readonly unknown[]; sessionId: string | undefined; value: OfficialBarInject | null }>({
    entries: [], sessionId: undefined, value: null,
  });
  let official: OfficialBarInject | null;
  if (cacheRef.current.value !== null && cacheRef.current.entries === barEntries && cacheRef.current.sessionId === props.sessionId) {
    official = cacheRef.current.value;
  } else {
    official = extractOfficialBarInject(barEntries, props.sessionId);
    cacheRef.current = { entries: barEntries, sessionId: props.sessionId, value: official };
  }
  return useMemo(() => ({
    retry: props.retry ?? official?.retry,
    resumeQueue: props.resumeQueue ?? official?.resumeQueue,
    registerFileIntake: props.registerFileIntake ?? official?.registerFileIntake,
    stopShortcut: props.stopShortcut ?? official?.stopShortcut,
  }), [props.retry, props.resumeQueue, props.registerFileIntake, props.stopShortcut, official]);
}

function CodinputBarView(
  props: BarProps & { running: boolean; steeringAvailable: boolean; continueState?: ContinueState; effectiveInjected: OfficialBarInject },
): JSX.Element {
  const {
    variant, blocked, disabled, placeholder, sessionId, useInput, inputActions, useProjection,
    running, steeringAvailable, continueState, effectiveInjected: effective,
  } = props;
  const state = useInput(selectIdentity);
  const occurrence: 'main' | 'embedded' = props.occurrence ?? 'main';
  const isDisabled = disabled === true;
  const isBlocked = blocked !== undefined;

  useEffect(() => {
    const face: BarInjectedFace = {
      retry: effective.retry, resumeQueue: effective.resumeQueue,
      registerFileIntake: effective.registerFileIntake, stopShortcut: effective.stopShortcut,
      occurrence, disabled: isDisabled, blocked: isBlocked, placeholder,
    };
    setBarInjected(sessionId, face);
    return () => clearBarInjected(sessionId, face);
  }, [sessionId, effective.retry, effective.resumeQueue, effective.registerFileIntake, effective.stopShortcut, occurrence, isDisabled, isBlocked, placeholder]);

  const inputStandard = useStableKit(props as unknown as Record<string, unknown>, OMIT_BAR_VIEW_KEYS);
  const sideCarried = useSidebarInputCarried(sessionId);
  const mode = usePref(selectMode);
  const allowFloat = occurrence !== 'embedded';
  const activeMode: 'side' | 'normal' | 'float' = sideCarried ? 'side' : allowFloat && mode === 'float' ? 'float' : 'normal';

  const barRef = useRef<HTMLDivElement | null>(null);
  const prevRef = useRef({ mode: activeMode, sessionId });

  useLayoutEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { mode: activeMode, sessionId };
    if (prev.sessionId === sessionId && prev.mode !== activeMode && (prev.mode === 'normal' || activeMode === 'normal')) {
      playChatFlip(prev.mode, activeMode, barRef.current, sessionId);
    } else {
      cancelChatFlip(barRef.current, sessionId);
    }
  }, [activeMode, sessionId]);

  useEffect(() => {
    const el = barRef.current;
    return () => cancelChatFlip(el, sessionId);
  }, [sessionId]);

  const onDragZonePointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (allowFloat) beginFloatDrag(event, { sessionId, barRoot: barRef.current, occurrence });
  }, [allowFloat, sessionId, occurrence]);

  const floating = allowFloat && mode === 'float';
  const surface = sideCarried ? undefined : (
    <CodinputSurface
      sessionId={sessionId} state={state} actions={inputActions} useProjection={useProjection}
      useAccess={props.useAccess} inputStandard={inputStandard} placeholder={placeholder} disabled={isDisabled}
      blocked={isBlocked} running={running} steeringAvailable={steeringAvailable} float={floating}
      continueState={continueState} resumeQueue={effective.resumeQueue} stopShortcut={effective.stopShortcut}
      occurrence={occurrence} registerFileIntake={effective.registerFileIntake}
      accessory={props.accessory} workspacePickerOpen={props.workspacePickerOpen}
      onRequestWorkspace={props.onRequestWorkspace}
      onDragZonePointerDown={allowFloat ? onDragZonePointerDown : undefined}
    />
  );

  return (
    <div className="dci-bar-root" ref={barRef} data-mode={activeMode} data-variant={variant}>
      {surface === undefined ? <CodinputBall sessionId={sessionId} />
        : floating ? <FloatingShell occurrence={occurrence}>{surface}</FloatingShell>
        : surface}
      {variant !== 'hero' ? <StatsRowMemo useProjection={useProjection} sessionId={sessionId} standard={inputStandard} /> : null}
      <FloatModeFeedback sessionId={sessionId} barRootRef={barRef} />
    </div>
  );
}

function CodinputBarLive(props: BarProps & { useSession: SessionSelectorHook; useProjection: UseProjection; effectiveInjected: OfficialBarInject }): JSX.Element {
  const status = useSessionStatus(props.useSession);
  const continueState = useContinueState({ retry: props.effectiveInjected.retry, useProjection: props.useProjection, useSession: props.useSession });
  return <CodinputBarView {...props} {...status} continueState={continueState} />;
}

function CodinputBarSessionOnly(props: BarProps & { useSession: SessionSelectorHook; effectiveInjected: OfficialBarInject }): JSX.Element {
  return <CodinputBarView {...props} {...useSessionStatus(props.useSession)} />;
}

export function CodinputBar(props: BarProps): JSX.Element | null {
  const effectiveInjected = useEffectiveBarInjected(props);
  const { useSession, useProjection } = props;
  if (typeof useSession === 'function' && typeof useProjection === 'function') {
    return <CodinputBarLive {...props} useSession={useSession} useProjection={useProjection} effectiveInjected={effectiveInjected} />;
  }
  if (typeof useSession === 'function') return <CodinputBarSessionOnly {...props} useSession={useSession} effectiveInjected={effectiveInjected} />;
  return <CodinputBarView {...props} running={false} steeringAvailable={true} effectiveInjected={effectiveInjected} />;
}

export const barRegistration = (): { options: SlotRegisterOptions } => ({
  options: { name: 'conversation.composer.bar', priority: -1, registrant: PLUGIN_ID },
});
