/**
 * 底部数据行与上下文占用小圈（ContextGauge）样式。
 */
export const statsStyles = `
/* ===== 数据行（官方 uV2eYG_dock 复刻）===== */
.dci-stat-root { max-width: 100%; min-width: 0; box-sizing: border-box; width: 100%;
  padding: 4px 0 0; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 12px; }
.dci-stat-root:empty { display: none; }

/* ===== 上下文小圈（官方 JObwrW 复刻：双环仪表 + 分段面板）===== */
.dci-gauge-root { flex: none; display: inline-flex; }
.dci-gauge-trigger { border-radius: var(--dsw-radius-sm, 8px); color: var(--dsw-alias-label-tertiary, currentColor);
  font-family: inherit; font-size: var(--dsh-content-font-size-secondary, 13px); font-variant-numeric: tabular-nums;
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); white-space: nowrap;
  cursor: pointer; background: transparent; border: none; flex: none; align-items: center; gap: 6px; padding: 1px 8px; display: inline-flex; }
.dci-gauge-trigger:hover, .dci-gauge-trigger[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--dsw-alias-label-secondary, inherit); }
.dci-gauge-track { fill: none; stroke: var(--dsw-alias-border-l3, currentColor); stroke-width: 2px; }
.dci-gauge-fill { fill: none; stroke: var(--dsw-alias-label-tertiary, currentColor); stroke-width: 2px; stroke-linecap: round; }
.dci-gauge-panel { z-index: 1100; box-sizing: border-box; background: var(--dsw-menu-surface-fill, var(--dsw-specific-menu, rgba(30, 30, 34, 0.98)));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1, transparent); width: min(264px, 100vw - 24px);
  box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-secondary, inherit); cursor: default; border: 0; border-radius: var(--dsw-radius-lg, 12px); padding: 12px;
  font-size: 12px; line-height: 20px; position: fixed; }
.dci-gauge-header { align-items: center; gap: 6px; display: flex; }
.dci-gauge-figures { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, inherit); margin-left: auto; font-weight: 500; }
.dci-gauge-percent { color: var(--dsw-alias-label-primary, inherit); font-weight: 500; }
.dci-gauge-headline { color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-gauge-bar { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent));
  border-radius: 999px; corner-shape: round; gap: 1px; height: 4px; margin: 10px 0 12px; display: flex; overflow: hidden; }
.dci-gauge-segment { background: var(--meter-tint, var(--dsw-alias-label-tertiary, currentColor)); border-radius: 1px;
  flex: 0 0 auto; min-width: 2px; height: 100%; }
.dci-gauge-swatch { background: var(--meter-tint, currentColor); vertical-align: baseline; border-radius: 2px;
  width: 8px; height: 8px; margin-right: 6px; display: inline-block; }
.dci-gauge-colorSystem { --meter-tint: var(--dsw-static-neutral-bluish-400, #7d8590); }
.dci-gauge-colorTools { --meter-tint: #a78bfa; }
.dci-gauge-colorMessages { --meter-tint: var(--dsw-static-blue-450, #4c8dff); }
.dci-gauge-rows { margin: 6px 0 0; }
.dci-gauge-row { justify-content: space-between; align-items: center; gap: 12px; padding: 2px 0; display: flex; }
.dci-gauge-row dt { color: var(--dsw-alias-label-secondary, inherit); }
.dci-gauge-row dd { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, inherit); margin: 0; }
`;
