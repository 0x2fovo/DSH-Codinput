import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { UseProjection } from '../host-types';
import { t, useT } from '../i18n';
import { ComposerDockSlot, COMPOSER_DOCK_SLOT } from './ComposerDockSlot';
import { listRows, useSlotEntries } from './slotEntry';
import { useAnchoredOverlay } from './useAnchoredOverlay';

export interface StatsRowProps {
  useProjection: UseProjection | undefined;
  sessionId: string | undefined;
  standard?: Record<string, unknown> | undefined;
}
interface ContextPressureSnapshot { readonly contextWindow?: number; readonly pressureTokens?: number; readonly projectedTokens?: number; }
interface BreakdownSnapshot { messageTokens?: number; systemTokens?: number; toolsTokens?: number; }

const GAUGE_CIRC = 2 * Math.PI * 5.5;
const finiteNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function readContextPressure(raw: unknown): ContextPressureSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const contextWindow = finiteNum(r['contextWindow']);
  return contextWindow !== undefined && contextWindow > 0
    ? { contextWindow, pressureTokens: finiteNum(r['pressureTokens']), projectedTokens: finiteNum(r['projectedTokens']) }
    : undefined;
}

function useHasDockSeat(sessionId: string | undefined): boolean {
  const dockEntries = useSlotEntries(COMPOSER_DOCK_SLOT);
  return useMemo(() => sessionId !== undefined && listRows(dockEntries).length > 0, [sessionId, dockEntries]);
}

export function StatsRow(props: StatsRowProps): JSX.Element | null {
  return typeof props.useProjection === 'function'
    ? <StatsRowLive {...props} useProjection={props.useProjection} />
    : <StatsRowDockOnly {...props} />;
}

function StatsRowDockOnly({ sessionId, standard }: StatsRowProps): JSX.Element | null {
  useT();
  return useHasDockSeat(sessionId)
    ? <div className="dci-stat-root" data-composer-dock="true" data-composer-stats="codinput"><ComposerDockSlot sessionId={sessionId} standard={standard} /></div>
    : null;
}

function StatsRowLive({ useProjection, sessionId, standard }: StatsRowProps & { useProjection: UseProjection }): JSX.Element | null {
  useT();
  const [gaugeOpen, setGaugeOpen] = useState(false);
  const closeGauge = useCallback(() => setGaugeOpen(false), []);
  const toggleGauge = useCallback(() => setGaugeOpen((v) => !v), []);
  const rawPressure = useProjection('contextPressure');
  const pressure = useMemo(() => readContextPressure(rawPressure), [rawPressure]);
  const hasDockSeat = useHasDockSeat(sessionId);
  useEffect(() => { if (gaugeOpen && !pressure) setGaugeOpen(false); }, [gaugeOpen, pressure]);
  if (!hasDockSeat && !pressure) return null;
  return (
    <div className="dci-stat-root" data-composer-dock="true" data-composer-stats="codinput">
      {hasDockSeat && <ComposerDockSlot sessionId={sessionId} standard={standard} />}
      {pressure && <ContextGauge useProjection={useProjection} pressure={pressure} open={gaugeOpen} onToggle={toggleGauge} onClose={closeGauge} />}
    </div>
  );
}

function shortTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  return `${n}`;
}

export function ContextGauge(p: {
  useProjection: UseProjection; pressure: ContextPressureSnapshot | undefined; open: boolean; onToggle(): void; onClose(): void;
}): JSX.Element | null {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const position = useAnchoredOverlay({ open: p.open, anchor: rootRef, panelRef, onClose: p.onClose, side: 'top', gap: 8, bottomGap: 8, margin: 12 });
  const breakdown = p.useProjection('contextBreakdown') as BreakdownSnapshot | undefined;
  const windowTokens = p.pressure?.contextWindow;
  if (windowTokens === undefined || !Number.isFinite(windowTokens) || windowTokens <= 0) return null;

  const usedRaw = p.pressure?.projectedTokens ?? p.pressure?.pressureTokens ?? 0;
  const usedTokens = Number.isFinite(usedRaw) && usedRaw >= 0 ? usedRaw : 0;
  const pct = Math.min(100, Math.max(0, Math.round((usedTokens / windowTokens) * 100)));
  const posNum = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) && v > 0 ? v : 0);
  const rows = [
    ['dci-gauge-colorSystem', 'stats.prompt', posNum(breakdown?.systemTokens)],
    ['dci-gauge-colorTools', 'stats.tools', posNum(breakdown?.toolsTokens)],
    ['dci-gauge-colorMessages', 'stats.messages', posNum(breakdown?.messageTokens)],
  ] as const;
  const segments = rows.filter(([, , tokens]) => tokens > 0);
  const totalSeg = segments.reduce((sum, [, , tokens]) => sum + tokens, 0);
  const segScale = totalSeg > windowTokens ? windowTokens / totalSeg : 1;

  return (
    <span className="dci-gauge-root" ref={rootRef}>
      <Tooltip label={t('tool.context', { percent: pct })} side="top" delayMs={500} portal>
        <button type="button" className="dci-gauge-trigger" aria-label={t('tool.context', { percent: pct })} aria-haspopup="dialog" aria-expanded={p.open} onClick={p.onToggle}>
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
            <circle className="dci-gauge-track" cx="7" cy="7" r="5.5" />
            <circle className="dci-gauge-fill" cx="7" cy="7" r="5.5" strokeDasharray={`${(pct / 100) * GAUGE_CIRC} ${GAUGE_CIRC}`} transform="rotate(-90 7 7)" />
          </svg>
          <span>{pct}%</span>
        </button>
      </Tooltip>
      {p.open && createPortal(
        <div className="dci-gauge-panel" role="dialog" aria-label={t('tool.contextTitle')} ref={panelRef} style={position ?? { visibility: 'hidden', left: 0, top: 0 }}>
          <div className="dci-gauge-header">
            <span className="dci-gauge-headline">{t('tool.contextTitle')}</span>
            <span className="dci-gauge-percent">{pct}%</span>
            <span className="dci-gauge-figures">~{shortTokens(usedTokens)} / {shortTokens(windowTokens)}</span>
          </div>
          <div className="dci-gauge-bar">
            {segments.map(([cls, , tokens]) => <div key={cls} className={`dci-gauge-segment ${cls}`} style={{ width: `${((tokens * segScale) / windowTokens) * 100}%` }} />)}
          </div>
          <dl className="dci-gauge-rows">
            {rows.map(([cls, key, tokens]) => (
              <div key={cls} className="dci-gauge-row">
                <dt><span className={`dci-gauge-swatch ${cls}`} aria-hidden="true" />{t(key)}</dt>
                <dd>~{shortTokens(tokens)}</dd>
              </div>
            ))}
          </dl>
        </div>,
        document.body,
      )}
    </span>
  );
}

export const StatsRowMemo = memo(StatsRow);
