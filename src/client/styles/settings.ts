/**
 * 设置分区（官方 T1PP 行结构）、字体选择器、字号步进器与开关样式。
 */
export const settingsStyles = `
/* ===== 设置分区（官方 T1PP 行结构 + 控件样式）===== */
.dci-settings { display: flex; flex-direction: column; font-size: 14px; color: inherit; }
.dci-set-row { border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 10%, transparent));
  align-items: center; gap: 8px; padding: 16px 0; display: flex; }
.dci-set-rowText { flex-direction: column; flex: 1 1 0%; gap: 4px; min-width: 0; padding-right: 48px; display: flex; }
.dci-set-title { color: var(--dsw-alias-label-primary, inherit); font-size: 14px; font-weight: 400; line-height: 22px; }
.dci-set-desc { color: var(--dsw-alias-label-tertiary, currentColor); font-size: 12px; font-weight: 400; line-height: 18px; }
.dci-set-control { display: flex; align-items: center; }
.dci-set-selector { background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent));
  height: 36px; color: var(--dsw-alias-label-primary, inherit); cursor: pointer; border: none; border-radius: 18px;
  align-items: center; gap: 12px; padding: 0 14px; font-size: 14px; line-height: 22px; display: inline-flex; }
.dci-set-selector:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
.dci-set-selector[data-recording="true"] { color: var(--dsw-alias-state-business-primary, currentColor); }
.dci-set-selector[data-conflict="true"] { color: var(--dsw-alias-state-error-primary, currentColor); }
.dci-visually-hidden { position: absolute; clip-path: inset(50%); overflow: hidden; width: 1px; height: 1px;
  margin: -1px; padding: 0; border: 0; white-space: nowrap; }
.dci-font-block { border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 10%, transparent));
  padding-bottom: 16px; }
.dci-font-block > .dci-set-row { border-bottom: none; padding-bottom: 10px; }
.dci-font-controls { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dci-font-trigger { max-width: 260px; gap: 8px; }
.dci-font-triggerLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dci-font-dot { width: 7px; height: 7px; border-radius: 50%; corner-shape: round; flex: none;
  background: var(--dsw-alias-state-success-primary, #2f9e6e); }
.dci-font-dot[data-status="warn"] { background: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-font-reset { width: 32px; height: 32px; padding: 0; border: none; border-radius: 50%; corner-shape: round; flex: none;
  display: inline-grid; place-items: center; cursor: pointer;
  background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent));
  color: var(--dsw-alias-label-secondary, currentColor); }
.dci-font-reset:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent));
  color: var(--dsw-alias-label-primary, inherit); }
.dci-font-reset:focus-visible, .dci-set-selector:focus-visible, .dci-set-stepBtn:focus-visible,
.dci-set-stepVal:focus-visible, .dci-font-del:focus-visible, .dci-font-importBtn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4c8dff));
  outline-offset: 2px; }
.dci-font-menuHead { padding: 4px 4px 6px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent));
  flex: none; }
.dci-font-search { box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; border: none; border-radius: 10px;
  background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--dsw-alias-label-primary, inherit); font-size: 13px; outline: none; }
.dci-font-search::placeholder { color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-search:focus { box-shadow: inset 0 0 0 1.5px var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 24%, transparent)); }
.dci-font-groupLabel { padding: 8px 10px 4px; font-size: 11px; font-weight: 500; line-height: 16px;
  color: var(--dsw-alias-label-tertiary, currentColor); user-select: none; }
.dci-font-itemRow { display: flex; align-items: center; gap: 2px; }
.dci-font-item { min-height: 36px; padding: 6px 10px; }
.dci-font-badge { flex: none; padding: 1px 6px; border-radius: 999px; corner-shape: round; font-size: 11px; line-height: 16px;
  background: color-mix(in srgb, currentColor 8%, transparent); color: var(--dsw-alias-label-secondary, currentColor); }
.dci-font-del { flex: none; width: 28px; height: 28px; padding: 0; border: none; border-radius: 8px; cursor: pointer;
  display: inline-grid; place-items: center; background: transparent; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-del:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent));
  color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-font-menuFoot { padding: 6px 4px 2px; border-top: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent));
  display: flex; flex-direction: column; gap: 4px; flex: none; }
.dci-font-importBtn { width: 100%; height: 34px; padding: 0 10px; border: none; border-radius: 10px; cursor: pointer;
  background: transparent; color: var(--dsw-alias-state-business-primary, #4c8dff); font-size: 13px; font-weight: 500;
  text-align: left; }
.dci-font-importBtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
.dci-font-importBtn:disabled { opacity: 0.5; cursor: progress; }
.dci-font-err { padding: 2px 10px 4px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-font-preview { padding: 10px 14px; border-radius: 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent));
  background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 4%, transparent));
  display: flex; flex-direction: column; gap: 8px; }
.dci-font-sample { line-height: 1.55; color: var(--dsw-alias-label-primary, inherit); overflow-wrap: anywhere; }
.dci-font-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 11px; line-height: 16px;
  color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-status { flex: none; font-weight: 500; color: var(--dsw-alias-state-success-primary, #2f9e6e); }
.dci-font-status[data-status="warn"] { color: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-font-stack { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, monospace; opacity: 0.8; }
.dci-set-stepper { display: inline-flex; align-items: center; height: 36px; border-radius: 18px; overflow: hidden;
  background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent)); }
.dci-set-stepBtn { width: 34px; height: 36px; border: none; background: transparent; color: var(--dsw-alias-label-primary, inherit);
  font-size: 15px; line-height: 1; cursor: pointer; display: inline-grid; place-items: center; }
.dci-set-stepBtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
.dci-set-stepBtn:disabled { opacity: 0.35; cursor: not-allowed; }
.dci-set-stepVal { min-width: 56px; height: 36px; padding: 0 6px; border: none; background: transparent;
  color: var(--dsw-alias-label-primary, inherit); font-size: 13px; font-variant-numeric: tabular-nums; cursor: pointer; }
.dci-set-stepVal:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
.dci-switch { box-sizing: border-box; position: relative; flex: none; width: 36px; height: 20px; padding: 2px;
  border: 0; border-radius: 999px; corner-shape: round;
  background: var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 30%, transparent));
  cursor: pointer; }
.dci-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary, color-mix(in srgb, currentColor 70%, transparent)); }
.dci-switch:disabled { cursor: default; opacity: 0.5; }
.dci-switch:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, currentColor)); outline-offset: 2px; }
.dci-switch::after { content: ''; display: block; width: 16px; height: 16px; border-radius: 50%; corner-shape: round;
  background: var(--dsw-alias-label-primary-foreground, #fff); transition: transform 120ms ease; }
.dci-switch[aria-checked="false"]::after { background: var(--dsw-alias-switch-thumb, #fff); }
.dci-switch[aria-checked="true"]::after { transform: translateX(16px); }
`;
