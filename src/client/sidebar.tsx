/**
 * 侧边模式：官方 Sidebar（dockkit）标签页承载，入口与标签芯片同名
 * 「Codinput」。三段式注册——sidebarRightTabs.register（类型定义，guide
 * 条目带品牌标）+ sidebar.right.pane.tab（keyed，key = 定义 id，body）+
 * sidebar.right.pane.tab.title（keyed 同 key，chip 标题：品牌标 + tab.title，
 * 官方 FilesTitle 同构——不注册时 chip 退化为打开时捕获的纯文本）。
 * 停靠、分栏、全屏、浮动由官方 dockkit 承担；侧栏与主输入读写同一台
 * 输入机，草稿天然同源。
 *
 * 唯一输入组件约定：body **挂载**期间经 sideinput 总线声明承载本会话
 * 输入（形态 = side），主输入遮蔽条目随之隐藏——收起侧栏不让位（可见性
 * 只用于判断「需不需要右上角小球唤出」）。声明以 prefs.enabled 为前提：
 * 侧边模式下 /codinput 关闭接管即撤销声明、主输入回到官方输入框，标签
 * 内只出提示；重新开启自动恢复。标签关闭（body 卸载）后撤销声明，主输入
 * 原样恢复。
 */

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

export const SIDEBAR_TAB_ID = 'dsh-codinput';
export const SIDEBAR_TAB_KIND = 'codinput';

const selectEnabled = (p: CodinputPrefs): boolean => p.enabled;
const selectIdentity = (s: InputState): InputState => s;

/** 第一段：标签类型定义（页面型：无 patterns，经指南页打开）。 */
export function sidebarTabDefinition(): Record<string, unknown> {
  return {
    id: SIDEBAR_TAB_ID,
    kind: SIDEBAR_TAB_KIND,
    priority: 'extension',
    title: () => 'Codinput',
    // 非激活也保持 body 挂载（官方浏览器标签同款开关）：承载声明挂在 body
    // 生命周期上，若切到同栏其他标签（如工作区文件）body 被 dockkit 卸载，
    // 声明随之消失、主输入回来——「标签存在即唯一输入入口」就不成立了。
    keepMounted: true,
    guide: [
      {
        order: 0,
        title: () => 'Codinput',
        description: () => t('side.guideDesc'),
        // 指南页条目图标：官方 EntryBox 渲染 <Icon size={22|26}/>，缺席
        // 退灰色立方体（placeholderInk）——给品牌彩色标。
        icon: IconBrandLogo,
      },
    ],
  };
}

/** 第二段：keyed 槽位 body 注册选项与组件（key = 定义 id）。 */
export function sidebarBodyRegistration(): { options: SlotRegisterOptions; component: unknown } {
  return {
    options: {
      name: 'sidebar.right.pane.tab',
      key: SIDEBAR_TAB_ID,
      registrant: 'dsh-codinput',
    },
    component: SidebarCodinputBody,
  };
}

/**
 * 第三段：标签 chip 标题（keyed 同 key）。官方同位组件（FilesTitle/
 * GuideTitle）= 彩色图标 + useTabInfo().tab.title；title 座位声明了
 * tabInfo 注入 hook，宿主按 use<Name> 约定下发。缺席时退回静态名。
 */
export function sidebarTitleRegistration(): { options: SlotRegisterOptions; component: unknown } {
  return {
    options: {
      name: 'sidebar.right.pane.tab.title',
      key: SIDEBAR_TAB_ID,
      registrant: 'dsh-codinput',
    },
    component: SidebarCodinputTitle,
  };
}

function SidebarCodinputTitleWithInfo(props: { useTabInfo: () => SidebarTabInfo }): JSX.Element {
  const title = props.useTabInfo().tab.title ?? 'Codinput';
  return (
    <>
      <IconBrandLogo size={16} />
      {title}
    </>
  );
}

export function SidebarCodinputTitle(props: { useTabInfo?: () => SidebarTabInfo }): JSX.Element {
  if (typeof props.useTabInfo === 'function') {
    return <SidebarCodinputTitleWithInfo useTabInfo={props.useTabInfo} />;
  }
  return (
    <>
      <IconBrandLogo size={16} />
      Codinput
    </>
  );
}

type SidebarBodyProps = SessionStandard & { useTabInfo?: () => SidebarTabInfo };

function SidebarCodinputView(
  props: SidebarBodyProps & {
    info: SidebarTabInfo | undefined;
    running: boolean;
    steeringAvailable: boolean;
    continueState: ContinueState | undefined;
    barInjected: ReturnType<typeof useBarInjected>;
  },
): JSX.Element {
  const { sessionId, useInput, inputActions, useProjection, info, running, steeringAvailable, continueState, barInjected } = props;
  const state = useInput(selectIdentity);
  // conversation.input.left/.right 第三方条目的 standard props 原样面（本条目
  // kit 减去注入的 useTabInfo；见 components/InputSlotSeat）。
  const inputStandard = useStableKit(props as unknown as Record<string, unknown>, ['useTabInfo', 'info', 'running', 'steeringAvailable', 'continueState', 'barInjected']);
  // 首帧承载判定：claim 在 effect 里才生效，本 body 先渲染时 carried=false。
  // 不先挂编辑面，避免与尚未卸载的主输入面出现一帧「双 EditorPane / 双 fileIntake」。
  const carried = useSidebarInputCarried(sessionId);
  useT();
  const visible = info?.tab.visible === true;
  const expanded = info?.sidebar.expanded === true;

  // /codinput 从侧栏退出 → 命令侧广播关闭请求，这里经 tab 域动作面的
  // actions.close() 关掉自己的标签。关闭即卸载 body、撤销承载，主输入按
  // 退出后的 prefs 恢复官方输入框。
  const closeSelf = info?.tab.actions?.close;
  const closeRef = useRef(closeSelf);
  closeRef.current = closeSelf;
  // 诊断：tabId/关闭面是否可得（宿主形状漂移时链路断在哪一目了然）。
  useEffect(() => {
    const shell = diagWindow().__dshCodinputShell;
    shell['sidebar.tabId'] = info?.tab.id ?? 'none';
    shell['sidebar.closeFace'] = closeSelf ? 'yes' : 'none';
  }, [info, closeSelf]);
  useEffect(() => {
    return subscribeSidebarTabClose((requested) => {
      if (requested !== sessionId || !closeRef.current) return;
      try {
        closeRef.current();
      } catch (error) {
        diagError('sidebar.closeTab', error);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // 接管开关是承载的前提：侧边模式下输入 /codinput（或设置里关闭）要能
  // 退回官方输入框——body 撤销承载声明（主输入位随之恢复），标签里只出
  // 提示；重新开启后自动恢复侧栏形态。
  const enabled = usePref(selectEnabled);
  // 打开标签即启用：body 挂载（首次激活/重载后激活/关掉重开）时若接管
  // 未开，直接开启——用户点开这个标签就是要用它。body 在 keepMounted 下
  // 常驻，/codinput 退出后不会重挂，不会把退出顶回去。
  useEffect(() => {
    if (!loadPrefs().enabled) savePrefs({ enabled: true });
  }, []);

  // 承载声明挂在 body 生命周期上（挂载即承载，与可见性无关），但以
  // enabled 为前提；可见性与侧栏展开态随后续渲染实时上报（小球据此
  // 判断「已收起」）。
  const carryRef = useRef<SidebarCarry | null>(null);
  const [tokenState, setTokenState] = useState<{ sessionId: string; token: number }>({ sessionId, token: 0 });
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
  useEffect(() => {
    carryRef.current?.set({ visible, expanded });
  }, [visible, expanded]);

  // 同一会话被复制出第二个 Codinput 标签（分栏）时，只有最早声明的 body
  // 渲染编辑面——输入入口唯一，另一个 body 出提示而不是第二个编辑器。
  const owner = useSidebarCarryOwner(sessionId, token);
  if (!enabled) {
    return (
      <div className="dci-side-notice" role="note">
        {t('side.disabled')}
      </div>
    );
  }
  if (!owner) {
    return (
      <div className="dci-side-notice" role="note">
        {t("side.notice")}
      </div>
    );
  }
  if (!carried) {
    // 承载声明尚未生效（首帧 effect 之前）：先留空，避免与主输入面重叠一帧。
    return <></>;
  }

  return (
    <div className="dci-side-body">
      <CodinputSurface
        sessionId={sessionId}
        state={state}
        actions={inputActions}
        useProjection={useProjection}
        inputStandard={inputStandard}
        running={running}
        steeringAvailable={steeringAvailable}
        continueState={continueState}
        registerFileIntake={barInjected?.registerFileIntake}
        occurrence={barInjected?.occurrence}
        disabled={barInjected?.disabled}
        blocked={barInjected?.blocked}
        placeholder={barInjected?.placeholder}
        side={true}
      />
    </div>
  );
}

function SidebarCodinputFull(
  props: SidebarBodyProps & {
    useSession: SessionSelectorHook;
    useProjection: UseProjection;
    useTabInfo: () => SidebarTabInfo;
  },
): JSX.Element {
  const barInjected = useBarInjected(props.sessionId);
  const { running, steeringAvailable } = useSessionStatus(props.useSession);
  const continueState = useContinueState({
    retry: barInjected?.retry,
    useProjection: props.useProjection,
    useSession: props.useSession,
  });
  const info = props.useTabInfo();
  return (
    <SidebarCodinputView
      {...props}
      info={info}
      running={running}
      steeringAvailable={steeringAvailable}
      continueState={continueState}
      barInjected={barInjected}
    />
  );
}

/**
 * session 槽位标准 props 直达官方输入机。按能力边界拆分子组件，确保所有
 * Hook（useSession / useProjection / useTabInfo）在各自挂载树内无条件调用。
 */
export function SidebarCodinputBody(props: SidebarBodyProps): JSX.Element {
  const { useSession, useProjection, useTabInfo } = props;
  if (typeof useSession === 'function' && typeof useProjection === 'function' && typeof useTabInfo === 'function') {
    return <SidebarCodinputFull {...props} useSession={useSession} useProjection={useProjection} useTabInfo={useTabInfo} />;
  }
  return <SidebarCodinputFallback {...props} />;
}

function SidebarCodinputFallback(props: SidebarBodyProps): JSX.Element {
  const barInjected = useBarInjected(props.sessionId);
  return (
    <SidebarCodinputView
      {...props}
      info={undefined}
      running={false}
      steeringAvailable={true}
      continueState={undefined}
      barInjected={barInjected}
    />
  );
}
