/** 主输入接管条目：`conversation.composer.bar`（priority -1，normal/float/side 三态单实例 + 固定底部 StatsRow）。 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ContinueState, InputState, SessionMaybeStandard, SlotRegisterOptions, UseProjection } from '../host-types';
import { usePref, type CodinputPrefs } from '../prefs';
import { useSidebarInputCarried } from '../sideinput';
import { setBarInjected, clearBarInjected, type BarInjectedFace } from '../barinject';
import { useContinueState, useSessionStatus, type SessionSelectorHook } from '../continuation';
import { CodinputBall } from './ExpandBall';
import { CodinputSurface } from './CodinputSurface';
import { FloatingShell, FloatModeFeedback, beginFloatDrag } from './FloatingShell';
import { StatsRowMemo } from './StatsRow';
import { cancelChatFlip, playChatFlip } from '../float-flip';
import { useStableKit } from './slotEntry';
import { PLUGIN_ID } from '../util';

interface BarOwner {
  variant: 'hero' | 'composer'; occurrence?: 'main' | 'embedded';
  blocked?: { readonly reason: string }; disabled?: boolean; placeholder?: string;
}
type BarProps = BarOwner & BarInjectedFace & SessionMaybeStandard;

const selectMode = (p: CodinputPrefs): CodinputPrefs['mode'] => p.mode;
const selectIdentity = (s: InputState): InputState => s;
const OMIT_BAR_VIEW_KEYS = ['running', 'steeringAvailable', 'continueState'] as const;

function CodinputBarView(
  props: BarProps & { running: boolean; steeringAvailable: boolean; continueState?: ContinueState },
): JSX.Element {
  const {
    variant, blocked, disabled, placeholder, sessionId, useInput, inputActions, useProjection,
    running, steeringAvailable, continueState,
  } = props;
  const state = useInput(selectIdentity);
  const occurrence: 'main' | 'embedded' = props.occurrence ?? 'main';
  const isDisabled = disabled === true;
  const isBlocked = blocked !== undefined;

  useEffect(() => {
    const face: BarInjectedFace = {
      retry: props.retry, registerFileIntake: props.registerFileIntake,
      occurrence, disabled: isDisabled, blocked: isBlocked, placeholder,
    };
    setBarInjected(sessionId, face);
    return () => clearBarInjected(sessionId, face);
  }, [sessionId, props.retry, props.registerFileIntake, occurrence, isDisabled, isBlocked, placeholder]);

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
      inputStandard={inputStandard} placeholder={placeholder} disabled={isDisabled} blocked={isBlocked}
      running={running} steeringAvailable={steeringAvailable} float={floating} continueState={continueState}
      occurrence={occurrence} registerFileIntake={props.registerFileIntake}
      onDragZonePointerDown={allowFloat ? onDragZonePointerDown : undefined}
    />
  );

  return (
    <div className="dci-bar-root" ref={barRef} data-mode={activeMode}>
      {surface === undefined ? <CodinputBall sessionId={sessionId} />
        : floating ? <FloatingShell occurrence={occurrence}>{surface}</FloatingShell>
        : surface}
      {variant !== 'hero' ? <StatsRowMemo useProjection={useProjection} sessionId={sessionId} standard={inputStandard} /> : null}
      <FloatModeFeedback sessionId={sessionId} barRootRef={barRef} />
    </div>
  );
}

function CodinputBarLive(props: BarProps & { useSession: SessionSelectorHook; useProjection: UseProjection }): JSX.Element {
  const status = useSessionStatus(props.useSession);
  const continueState = useContinueState({ retry: props.retry, useProjection: props.useProjection, useSession: props.useSession });
  return <CodinputBarView {...props} {...status} continueState={continueState} />;
}

function CodinputBarSessionOnly(props: BarProps & { useSession: SessionSelectorHook }): JSX.Element {
  return <CodinputBarView {...props} {...useSessionStatus(props.useSession)} />;
}

export function CodinputBar(props: BarProps): JSX.Element | null {
  const { useSession, useProjection } = props;
  if (typeof useSession === 'function' && typeof useProjection === 'function') {
    return <CodinputBarLive {...props} useSession={useSession} useProjection={useProjection} />;
  }
  if (typeof useSession === 'function') return <CodinputBarSessionOnly {...props} useSession={useSession} />;
  return <CodinputBarView {...props} running={false} steeringAvailable={true} />;
}

export const barRegistration = (): { options: SlotRegisterOptions } => ({
  options: { name: 'conversation.composer.bar', priority: -1, registrant: PLUGIN_ID },
});
