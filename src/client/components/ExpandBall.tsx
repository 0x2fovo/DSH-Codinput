/**
 * 小球：侧栏收起后的 Codinput 唤出入口。
 *
 * 场景：输入入口在侧栏（形态 = side），用户把右侧栏收起——此时界面上
 * 没有任何输入入口。小球出现在**标题栏（会话头部）下方**的右上角空余处：
 * 与官方角落按钮同内缩（右侧 12px）右对齐，垂直贴着头部底边下沿 8px；
 * 头部尺寸/窗口变化时重测（左栏展开、分屏、窗口缩放都会带动）。点击 →
 * 展开右侧栏并聚焦 Codinput 标签，小球随承载态消失。
 *
 * 不占用官方任何槽位（早前版本接管 `conversation.session.header.corner`
 * 会顶掉官方侧栏展开按钮——已废弃）：小球由接管条目 portal 到 body，
 * 只在「侧栏承载且已收起」时存在，官方标题栏按钮原样保留。
 */

import { useEffect, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { stash } from '../services';
import { diagError } from '../diag';
import { useSidebarCarry } from '../sideinput';
import { SIDEBAR_TAB_KIND } from '../sidebar';
import { IconBrand } from '../icons';
import { t, useT } from '../i18n';
import { clamp } from '../util';

/** 球径（比官方角落按钮的 28px 大一档，置于内容之上需更显眼）。 */
const BALL_SIZE = 36;
/** 球内图标边长。 */
const BALL_ICON = 18;
/** 距标题栏右边缘的内缩（官方角落按钮为 12px，取同一值以对齐视觉基线）。 */
const HEADER_INSET = 12;
/** 与标题栏底边的间距。 */
const HEADER_GAP = 8;
/** 视口最小留距（避免小球被挤出视口边缘）。 */
const VIEWPORT_MARGIN = 8;
/** 标题栏发现轮询间隔与上限（10s 后停止空转）。 */
const DISCOVERY_INTERVAL_MS = 250;
const DISCOVERY_CAP_MS = 10_000;

/**
 * 标题栏元素：会话头部（`<header>` 带 role=banner）。优先语义角色，
 * 类名是构建哈希（wSkVaW_*）不可依赖。
 */
function headerElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="banner"]') ?? document.querySelector<HTMLElement>('header');
}

export function CodinputBall(props: { sessionId?: string }): JSX.Element | null {
  const { sessionId } = props;
  useT();
  const { carried, collapsed } = useSidebarCarry(sessionId);
  const active = carried && collapsed;
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!active) {
      setPos(null);
      return undefined;
    }
    let observedHeader: HTMLElement | null = null;
    let timer = 0;
    let elapsed = 0;
    const stopPolling = (): void => {
      if (timer !== 0) {
        window.clearInterval(timer);
        timer = 0;
      }
    };
    const measure = (): void => {
      const target = observedHeader?.isConnected ? observedHeader : headerElement();
      const rect = target?.getBoundingClientRect();
      if (!rect || rect.height === 0) return;
      const rawLeft = Math.round(rect.right - HEADER_INSET - BALL_SIZE);
      const rawTop = Math.round(rect.bottom + HEADER_GAP);
      const next = {
        left: clamp(rawLeft, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, window.innerWidth - BALL_SIZE - VIEWPORT_MARGIN)),
        top: clamp(rawTop, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, window.innerHeight - BALL_SIZE - VIEWPORT_MARGIN)),
      };
      setPos((prev) => (prev && prev.left === next.left && prev.top === next.top ? prev : next));
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sync()) : null;
    const bindHeader = (): boolean => {
      if (observedHeader && !observedHeader.isConnected) {
        observer?.unobserve(observedHeader);
        observedHeader = null;
      }
      const nextHeader = observedHeader ?? headerElement();
      if (!nextHeader) return false;
      if (nextHeader !== observedHeader) {
        observedHeader = nextHeader;
        observer?.observe(nextHeader);
      }
      return true;
    };
    const startPolling = (): void => {
      if (timer !== 0) return;
      elapsed = 0;
      timer = window.setInterval(() => {
        elapsed += DISCOVERY_INTERVAL_MS;
        if (bindHeader()) {
          stopPolling();
          measure();
          return;
        }
        if (elapsed >= DISCOVERY_CAP_MS) stopPolling();
      }, DISCOVERY_INTERVAL_MS);
    };
    const sync = (): void => {
      if (!bindHeader()) {
        startPolling();
        return;
      }
      stopPolling();
      measure();
    };

    sync();
    window.addEventListener('resize', sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', sync);
      stopPolling();
    };
  }, [active, sessionId]);

  if (!active || !pos) return null;
  return createPortal(
    <Tooltip label={t("ball.title")} side="top" delayMs={500} portal>
      <button
        type="button"
        className="dci-ball"
        data-codinput-expand="true"
        style={{ left: pos.left, top: pos.top }}
        aria-label={t("ball.label")}
        onClick={() => summonSidebarCodinput(sessionId)}
      >
        <IconBrand size={BALL_ICON} />
      </button>
    </Tooltip>,
    document.body,
  );
}

/**
 * 唤回侧栏里的 Codinput：展开右侧栏 + 聚焦该标签。openTabIn 是语义路径
 * （放置/去重/聚焦/展开一次完成）；缺席时退回「仅展开」——侧栏上次激活
 * 的就是 Codinput，展开即露出。
 */
function summonSidebarCodinput(sessionId: string | undefined): void {
  const sidebar = stash.sidebarRight;
  if (!sidebar) return;
  try {
    if (sessionId && typeof sidebar.openTabIn === 'function') {
      sidebar.openTabIn(sessionId, SIDEBAR_TAB_KIND);
      return;
    }
    if (typeof sidebar.openTab === 'function') {
      sidebar.openTab(SIDEBAR_TAB_KIND);
      return;
    }
  } catch (error) {
    diagError('ball.openTab', error);
  }
  try {
    if (typeof sidebar.isExpanded === 'function' && !sidebar.isExpanded()) sidebar.toggleExpanded?.();
  } catch (error) {
    diagError('ball.expand', error);
  }
}
