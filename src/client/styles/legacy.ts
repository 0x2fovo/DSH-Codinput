/**
 * 键盘焦点环、高对比度模式（forced-colors）兜底及兼容补丁样式。
 */
export const legacyStyles = `
/* ===== 键盘焦点环与高对比度模式（forced-colors）兜底 ===== */
.dci-add:focus-visible, .dci-send:focus-visible, .dci-iconbtn:focus-visible,
.dci-gauge-trigger:focus-visible, .dci-modal-close:focus-visible, .dci-btn:focus-visible,
.dci-attach-thumb:focus-visible, .dci-attach-arrow:focus-visible,
button.dci-attach-body:focus-visible, .dci-umsg-action:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, currentColor));
  outline-offset: 2px;
}
.dci-item:focus-visible, .dci-cell:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, currentColor));
  outline-offset: -2px;
  background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent));
}
@media (forced-colors: active) {
  .dci-trigger:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: 2px;
  }
  .dci-font-search:focus, .dci-font-search:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
`;
