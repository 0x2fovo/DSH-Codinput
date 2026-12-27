/** 侧边模式：sidebarRightTabs 三段式注册，挂载即通过 sideinput 声明唯一输入入口。 */
import { useEffect, useRef, useState } from 'react';
import type { ContinueState, InputState, SessionStandard, SidebarTabInfo, SlotRegisterOptions, UseProjection } from './host-types';
import { claimSidebarInput, subscribeSidebarTabClose, useSidebarCarryOwner, useSidebarInputCarried, type SidebarCarry } from './sideinput';
import { useBarInjected } from './barinject';
import { useContinueState, useSessionStatus, type SessionSelectorHook } from './continuation';
import { loadPrefs, savePrefs, usePref, type CodinputPrefs } from './prefs';
import { captureChatFlip } from './float-flip';
import { diagError, diagWindow } from './diag';
import { CodinputSurface } from './components/CodinputSurface';
import { useStableKit } from './components/slotEntry';
import { IconBrandLogo } from './icons';
import { t, useT } from './i18n';
import { PLUGIN_ID } from './util';

export const SIDEBAR_TAB_ID = PLUGIN_ID;
export const SIDEBAR_TAB_KIND = 'codinput';

const selectEnabled = (p: CodinputPrefs): boolean => p.enabled;
const selectIdentity = (s: InputState): InputState => s;
const OMIT_VIEW_KEYS = ['useTabInfo', 'info', 'running', 'steeringAvailable', 'continueState', 'barInjected'] as const;

export const sidebarTabDefinition = (): Record<string, unknown> => ({
  id: SIDEBAR_TAB_ID, kind: SIDEBAR_TAB_KIND, priority: 'extension',
  title: () => 'Codinput', keepMounted: true,
  guide: [{ id: 'codinput', order: 0, title: () => 'Codinput', description: () => t('side.guideDesc'), icon: IconBrandLogo }],
});
const keyedReg = (name: string, component: unknown): { options: SlotRegisterOptions; component: unknown } => ({
  options: { name, key: SIDEBAR_TAB_ID, registrant: PLUGIN_ID }, component,
});
export const sidebarBodyRegistration = () => keyedReg('sidebar.right.pane.tab', SidebarCodinputBody);
export const sidebarTitleRegistration = () => keyedReg('sidebar.right.pane.tab.title', SidebarCodinputTitle);

function SidebarCodinputTitleWithInfo({ useTabInfo }: { useTabInfo: () => SidebarTabInfo }): JSX.Element {
  return <><IconBrandLogo size={16} />{useTabInfo().tab.title ?? 'Codinput'}</>;
}
export function SidebarCodinputTitle({ useTabInfo }: { useTabInfo?: () => SidebarTabInfo }): JSX.Element {
  return typeof useTabInfo === 'function'
    ? <SidebarCodinputTitleWithInfo useTabInfo={useTabInfo} />
    : <><IconBrandLogo size={16} />Codinput</>;
}

type SidebarBodyProps = SessionStandard & { useTabInfo?: () => SidebarTabInfo };

function SidebarCodinputView(
  props: SidebarBodyProps & {
    barInjected: ReturnType<typeof useBarInjected>; info?: SidebarTabInfo;
    running?: boolean; steeringAvailable?: boolean; continueState?: ContinueState;
  },
): JSX.Element {
  const {
    sessionId, useInput, inputActions, useProjection, info,
    running = false, steeringAvailable = true, continueState, barInjected,
  } = props;
  const state = useInput(selectIdentity);
  const inputStandard = useStableKit(props as unknown as Record<string, unknown>, OMIT_VIEW_KEYS);
  const carried = useSidebarInputCarried(sessionId);
  useT();
  const visible = info?.tab.visible === true;
  const expanded = info?.sidebar.expanded === true;
  const closeSelf = info?.tab.actions?.close;
  const closeRef = useRef(closeSelf);
  closeRef.current = closeSelf;

  useEffect(() => {
    const shell = diagWindow().__dshCodinputShell;
    shell['sidebar.tabId'] = info?.tab.id ?? 'none';
    shell['sidebar.closeFace'] = closeSelf ? 'yes' : 'none';
  }, [info, closeSelf]);
  useEffect(() => subscribeSidebarTabClose((requested) => {
    if (requested !== sessionId || !closeRef.current) return;
    try { closeRef.current(); } catch (error) { diagError('sidebar.closeTab', error); }
  }), [sessionId]);

  const enabled = usePref(selectEnabled);
  useEffect(() => { if (!loadPrefs().enabled) savePrefs({ enabled: true }); }, []);

  const carryRef = useRef<SidebarCarry | null>(null);
  const [tokenState, setTokenState] = useState({ sessionId, token: 0 });
  const token = tokenState.sessionId === sessionId ? tokenState.token : 0;

  useEffect(() => {
    if (!enabled) return;
    captureChatFlip(null, sessionId);
    const carry = claimSidebarInput(sessionId, { visible, expanded });
    carryRef.current = carry;
    setTokenState({ sessionId, token: carry.token });
    return () => {
      captureChatFlip(null, sessionId);
      carryRef.current = null;
      carry.release();
      setTokenState({ sessionId, token: 0 });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, enabled]);
  useEffect(() => { carryRef.current?.set({ visible, expanded }); }, [visible, expanded]);

  const owner = useSidebarCarryOwner(sessionId, token);
  if (!enabled) return <div className="dci-side-notice" role="note">{t('side.disabled')}</div>;
  if (!owner) return <div className="dci-side-notice" role="note">{t('side.notice')}</div>;
  if (!carried) return <></>;

  return (
    <div className="dci-side-body">
      <CodinputSurface
        sessionId={sessionId} state={state} actions={inputActions} useProjection={useProjection}
        useAccess={props.useAccess} inputStandard={inputStandard} running={running}
        steeringAvailable={steeringAvailable} continueState={continueState}
        resumeQueue={barInjected?.resumeQueue} stopShortcut={barInjected?.stopShortcut}
        registerFileIntake={barInjected?.registerFileIntake}
        occurrence={barInjected?.occurrence} disabled={barInjected?.disabled}
        blocked={barInjected?.blocked} placeholder={barInjected?.placeholder} side={true}
      />
    </div>
  );
}

function SidebarCodinputFull(
  props: SidebarBodyProps & {
    barInjected: ReturnType<typeof useBarInjected>; useSession: SessionSelectorHook;
    useProjection: UseProjection; useTabInfo: () => SidebarTabInfo;
  },
): JSX.Element {
  const status = useSessionStatus(props.useSession);
  const continueState = useContinueState({
    retry: props.barInjected?.retry, useProjection: props.useProjection, useSession: props.useSession,
  });
  return <SidebarCodinputView {...props} info={props.useTabInfo()} {...status} continueState={continueState} />;
}

export function SidebarCodinputBody(props: SidebarBodyProps): JSX.Element {
  const barInjected = useBarInjected(props.sessionId);
  const { useSession, useProjection, useTabInfo } = props;
  if (typeof useSession === 'function' && typeof useProjection === 'function' && typeof useTabInfo === 'function') {
    return (
      <SidebarCodinputFull
        {...props} barInjected={barInjected}
        useSession={useSession} useProjection={useProjection} useTabInfo={useTabInfo}
      />
    );
  }
  return <SidebarCodinputView {...props} barInjected={barInjected} />;
}
