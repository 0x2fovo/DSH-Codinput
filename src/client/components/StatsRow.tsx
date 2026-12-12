/**
 * 底部数据行（卡片下方原位）：官方 InputBar `.dock[data-composer-dock="true"]` 复刻——
 *
 * 1. `conversation.composer.dock` 座位（`ComposerDockSlot`，含官方同款
 *    `<div data-slot="conversation.composer.dock" style="display: contents">` 包装）：
 *    完全交由官方槽位渲染（官方 ActivityPill/UsagePill、第三方追加型与替换型
 *    状态栏插件均按官方语义原样生效，本插件不再自绘统计胶囊）；
 * 2. 上下文占用小圈（`ContextGauge`）：官方 `ContextMeter` 不是独立槽位而是硬编码在
 *    `InputBar` `.dock` 内与 `composer.dock` 并列，故在此保留等价组件（并保留官方
 *    `aria-haspopup="dialog"` + 本地化上下文 `aria-label`，第三方状态栏插件可按官方
 *    选择器接管或隐藏）。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type { UseProjection } from '../host-types';
import { t, useT } from '../i18n';
import { listRows, useSlotEntries } from './slotEntry';
import { ComposerDockSlot, COMPOSER_DOCK_SLOT } from './ComposerDockSlot';
import { useAnchoredOverlay } from './useAnchoredOverlay';

export interface StatsRowProps {
  useProjection: UseProjection | undefined;
  sessionId: string | undefined;
  /** 宿主下发给 bar 条目的 standard props 原样面（composer.dock 座位条目用）。 */
  standard?: Record<string, unknown> | undefined;
}

interface ContextPressureSnapshot {
  readonly contextWindow?: number;
  readonly pressureTokens?: number;
  readonly projectedTokens?: number;
}

interface BreakdownSnapshot {
  messageTokens?: number;
  systemTokens?: number;
  toolsTokens?: number;
}

function finiteNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readContextPressure(raw: unknown): ContextPressureSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const contextWindow = finiteNum(r['contextWindow']);
  if (contextWindow === undefined || contextWindow <= 0) return undefined;
  return {
    contextWindow,
    pressureTokens: finiteNum(r['pressureTokens']),
    projectedTokens: finiteNum(r['projectedTokens']),
  };
}

export function StatsRow(props: StatsRowProps): JSX.Element | null {
  if (typeof props.useProjection === 'function') {
    return <StatsRowLive {...props} useProjection={props.useProjection} />;
  }
  return <StatsRowDockOnly {...props} />;
}

function StatsRowDockOnly(props: StatsRowProps): JSX.Element | null {
  const { sessionId, standard } = props;
  useT();
  const dockEntries = useSlotEntries(COMPOSER_DOCK_SLOT);
  const hasDockSeat = useMemo(
    () => sessionId !== undefined && listRows(dockEntries).length > 0,
    [sessionId, dockEntries],
  );
  if (!hasDockSeat) return null;
  return (
    <div className="dci-stat-root" data-composer-dock="true" data-composer-stats="codinput">
      <ComposerDockSlot sessionId={sessionId} standard={standard} />
    </div>
  );
}

function StatsRowLive(props: StatsRowProps & { useProjection: UseProjection }): JSX.Element | null {
  const { useProjection, sessionId, standard } = props;
  // StatsRowMemo 被 React.memo 隔离，必须自行订阅语言变化，切 zh/en 时文案即时刷新。
  useT();
  const [gaugeOpen, setGaugeOpen] = useState(false);
  const closeGauge = useCallback(() => setGaugeOpen(false), []);
  const toggleGauge = useCallback(() => setGaugeOpen((v) => !v), []);

  const rawPressure = useProjection('contextPressure');
  const pressure = useMemo(() => readContextPressure(rawPressure), [rawPressure]);

  // conversation.composer.dock 座位：原样镜像官方槽位，不再自绘统计胶囊。
  const dockEntries = useSlotEntries(COMPOSER_DOCK_SLOT);
  const hasDockSeat = useMemo(
    () => sessionId !== undefined && listRows(dockEntries).length > 0,
    [sessionId, dockEntries],
  );

  const hasGauge =
    pressure !== undefined &&
    typeof pressure.contextWindow === 'number' &&
    Number.isFinite(pressure.contextWindow) &&
    pressure.contextWindow > 0;
  useEffect(() => {
    if (gaugeOpen && !hasGauge) setGaugeOpen(false);
  }, [gaugeOpen, hasGauge]);

  if (!hasDockSeat && !hasGauge) return null;
  return (
    <div className="dci-stat-root" data-composer-dock="true" data-composer-stats="codinput">
      {hasDockSeat ? <ComposerDockSlot sessionId={sessionId} standard={standard} /> : null}
      {hasGauge ? (
        <ContextGauge
          useProjection={useProjection}
          pressure={pressure}
          open={gaugeOpen}
          onToggle={toggleGauge}
          onClose={closeGauge}
        />
      ) : null}
    </div>
  );
}

const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 5.5;

/** 上下文分段 token 紧凑文本；NaN/Infinity/负值不渲染（"—"）。 */
function shortTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  return `${n}`;
}

/** 上下文占用小圈（官方 ContextMeter 复刻：双环仪表 + 百分比，点击展开分段面板）。 */
export function ContextGauge(props: {
  useProjection: UseProjection;
  pressure: ContextPressureSnapshot | undefined;
  open: boolean;
  onToggle(): void;
  onClose(): void;
}): JSX.Element | null {
  const { useProjection, pressure, open, onToggle, onClose } = props;
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const position = useAnchoredOverlay({
    open,
    anchor: rootRef,
    panelRef,
    onClose,
    side: 'top',
    gap: 8,
    bottomGap: 8,
    margin: 12,
  });
  const breakdown = useProjection('contextBreakdown') as BreakdownSnapshot | undefined;

  const windowTokens = pressure?.contextWindow;
  if (windowTokens === undefined || !Number.isFinite(windowTokens) || windowTokens <= 0) return null;
  const projected = pressure?.projectedTokens;
  const pressureTokens = pressure?.pressureTokens;
  const usedRaw = projected !== undefined ? projected : pressureTokens !== undefined ? pressureTokens : 0;
  const usedTokens = Number.isFinite(usedRaw) && usedRaw >= 0 ? usedRaw : 0;
  const pct = Math.min(100, Math.max(0, Math.round((usedTokens / windowTokens) * 100)));
  const dash = (pct / 100) * GAUGE_CIRCUMFERENCE;
  const breakdownTokens = (value: number | undefined): number =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  const systemTokens = breakdownTokens(breakdown?.systemTokens);
  const toolsTokens = breakdownTokens(breakdown?.toolsTokens);
  const messageTokens = breakdownTokens(breakdown?.messageTokens);
  const segments = (
    [
      ['dci-gauge-colorSystem', systemTokens],
      ['dci-gauge-colorTools', toolsTokens],
      ['dci-gauge-colorMessages', messageTokens],
    ] as const
  ).filter(([, tokens]) => tokens > 0);
  const totalSegmentTokens = segments.reduce((sum, [, tokens]) => sum + tokens, 0);
  const segmentScale = totalSegmentTokens > windowTokens ? windowTokens / totalSegmentTokens : 1;
  return (
    <span className="dci-gauge-root" ref={rootRef}>
      <Tooltip label={t('tool.context', { percent: pct })} side="top" delayMs={500} portal>
        <button
          type="button"
          className="dci-gauge-trigger"
          aria-label={t('tool.context', { percent: pct })}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={onToggle}
        >
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
            <circle className="dci-gauge-track" cx="7" cy="7" r="5.5" />
            <circle
              className="dci-gauge-fill"
              cx="7" cy="7" r="5.5"
              strokeDasharray={`${dash} ${GAUGE_CIRCUMFERENCE}`}
              transform="rotate(-90 7 7)"
            />
          </svg>
          <span>{pct}%</span>
        </button>
      </Tooltip>
      {open
        ? createPortal(
            <div
              className="dci-gauge-panel"
              role="dialog"
              aria-label={t('tool.contextTitle')}
              ref={panelRef}
              style={position ?? { visibility: 'hidden', left: 0, top: 0 }}
            >
              <div className="dci-gauge-header">
                <span className="dci-gauge-headline">{t('tool.contextTitle')}</span>
                <span className="dci-gauge-percent">{pct}%</span>
                <span className="dci-gauge-figures">
                  ~{shortTokens(usedTokens)} / {shortTokens(windowTokens)}
                </span>
              </div>
              <div className="dci-gauge-bar">
                {segments.map(([cls, tokens]) => (
                  <div
                    key={cls}
                    className={`dci-gauge-segment ${cls}`}
                    style={{ width: `${((tokens * segmentScale) / windowTokens) * 100}%` }}
                  />
                ))}
              </div>
              <dl className="dci-gauge-rows">
                <div className="dci-gauge-row">
                  <dt>
                    <span className="dci-gauge-swatch dci-gauge-colorSystem" aria-hidden="true" />
                    {t('stats.prompt')}
                  </dt>
                  <dd>~{shortTokens(systemTokens)}</dd>
                </div>
                <div className="dci-gauge-row">
                  <dt>
                    <span className="dci-gauge-swatch dci-gauge-colorTools" aria-hidden="true" />
                    {t('stats.tools')}
                  </dt>
                  <dd>~{shortTokens(toolsTokens)}</dd>
                </div>
                <div className="dci-gauge-row">
                  <dt>
                    <span className="dci-gauge-swatch dci-gauge-colorMessages" aria-hidden="true" />
                    {t('stats.messages')}
                  </dt>
                  <dd>~{shortTokens(messageTokens)}</dd>
                </div>
              </dl>
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

/**
 * memo 版数据行：宿主 kit 经 useStableKit 稳定后，按键只改变草稿，不改变
 * sessionId/standard/useProjection，`React.memo` 让本行在连续输入时完全不重渲染。
 */
export const StatsRowMemo = memo(StatsRow);
