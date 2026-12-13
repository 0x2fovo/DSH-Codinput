import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { diagError } from '../diag';
import { t, useT } from '../i18n';
import { IconBrand } from '../icons';
import { stash } from '../services';
import { SIDEBAR_TAB_KIND } from '../sidebar';
import { useSidebarCarry } from '../sideinput';
import { clamp } from '../util';

const BALL_SIZE = 36;
const MARGIN = 8;
const POLL_MS = 250;
const POLL_CAP_MS = 10_000;
const findHeader = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[role="banner"]') ?? document.querySelector<HTMLElement>('header');

export function CodinputBall({ sessionId }: { sessionId?: string }): JSX.Element | null {
  useT();
  const { carried, collapsed } = useSidebarCarry(sessionId);
  const active = carried && collapsed;
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!active) { setPos(null); return undefined; }
    let header: HTMLElement | null = null;
    let timer = 0;
    let elapsed = 0;
    const stopPoll = (): void => { if (timer !== 0) { window.clearInterval(timer); timer = 0; } };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sync()) : null;
    const sync = (): void => {
      if (header && !header.isConnected) { ro?.unobserve(header); header = null; }
      const nextHeader = header ?? findHeader();
      if (!nextHeader) {
        if (timer !== 0) return;
        elapsed = 0;
        timer = window.setInterval(() => {
          elapsed += POLL_MS;
          if (findHeader()) sync();
          else if (elapsed >= POLL_CAP_MS) stopPoll();
        }, POLL_MS);
        return;
      }
      if (nextHeader !== header) { header = nextHeader; ro?.observe(header); }
      stopPoll();
      const rect = header.getBoundingClientRect();
      if (rect.height === 0) return;
      const next = {
        left: clamp(Math.round(rect.right - 12 - BALL_SIZE), MARGIN, Math.max(MARGIN, window.innerWidth - BALL_SIZE - MARGIN)),
        top: clamp(Math.round(rect.bottom + MARGIN), MARGIN, Math.max(MARGIN, window.innerHeight - BALL_SIZE - MARGIN)),
      };
      setPos((prev) => (prev && prev.left === next.left && prev.top === next.top ? prev : next));
    };
    sync();
    window.addEventListener('resize', sync);
    return () => { ro?.disconnect(); window.removeEventListener('resize', sync); stopPoll(); };
  }, [active, sessionId]);

  if (!active || !pos) return null;
  return createPortal(
    <Tooltip label={t('ball.title')} side="top" delayMs={500} portal>
      <button type="button" className="dci-ball" data-codinput-expand="true" style={pos} aria-label={t('ball.label')} onClick={() => summonSidebarCodinput(sessionId)}>
        <IconBrand size={18} />
      </button>
    </Tooltip>,
    document.body,
  );
}

function summonSidebarCodinput(sessionId: string | undefined): void {
  const sidebar = stash.sidebarRight;
  if (!sidebar) return;
  try {
    if (sessionId && typeof sidebar.openTabIn === 'function') { sidebar.openTabIn(sessionId, SIDEBAR_TAB_KIND); return; }
    if (typeof sidebar.openTab === 'function') { sidebar.openTab(SIDEBAR_TAB_KIND); return; }
  } catch (error) { diagError('ball.openTab', error); }
  try {
    if (typeof sidebar.isExpanded === 'function' && !sidebar.isExpanded()) sidebar.toggleExpanded?.();
  } catch (error) { diagError('ball.expand', error); }
}
