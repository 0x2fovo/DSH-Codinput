/**
 * 悬浮模式、底部归位区、GPU FLIP 幕布、3D 悬浮与侧栏唤出小球样式。
 */
export const floatStyles = `
/* ===== 悬浮模式（拖顶部行空白区脱出；拖回底部输入区回普通；prefs 记忆）===== */
.dci-float { position: fixed; z-index: 940; min-width: 0; display: flex; flex-direction: column; }
.dci-float-stage { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dci-float .dci-surface { flex: 1 1 auto; min-height: 0; }
.dci-float .dci-card { max-width: none; margin-inline: 0; width: 100%; }
.dci-float[data-sized="true"] .dci-card { flex: 1 1 auto; min-height: 0; }
.dci-float[data-sized="true"] .dci-body { flex: 1 1 auto; max-height: none; min-height: 0; }
.dci-float-grip { position: absolute; z-index: 61; touch-action: none; }
.dci-float-grip[data-dir="n"] { top: calc(-1 * var(--dci-grip-edge)); left: var(--dci-grip-corner); right: var(--dci-grip-corner);
  height: var(--dci-grip-edge); cursor: ns-resize; }
.dci-float-grip[data-dir="s"] { bottom: calc(-1 * var(--dci-grip-edge)); left: var(--dci-grip-corner); right: var(--dci-grip-corner);
  height: var(--dci-grip-edge); cursor: ns-resize; }
.dci-float-grip[data-dir="w"] { left: calc(-1 * var(--dci-grip-edge)); top: var(--dci-grip-corner); bottom: var(--dci-grip-corner);
  width: var(--dci-grip-edge); cursor: ew-resize; }
.dci-float-grip[data-dir="e"] { right: calc(-1 * var(--dci-grip-edge)); top: var(--dci-grip-corner); bottom: var(--dci-grip-corner);
  width: var(--dci-grip-edge); cursor: ew-resize; }
.dci-float-grip[data-dir="nw"] { top: calc(-1 * var(--dci-grip-edge)); left: calc(-1 * var(--dci-grip-edge));
  width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nwse-resize; }
.dci-float-grip[data-dir="ne"] { top: calc(-1 * var(--dci-grip-edge)); right: calc(-1 * var(--dci-grip-edge));
  width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nesw-resize; }
.dci-float-grip[data-dir="sw"] { bottom: calc(-1 * var(--dci-grip-edge)); left: calc(-1 * var(--dci-grip-edge));
  width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nesw-resize; }
.dci-float-grip[data-dir="se"] { bottom: calc(-1 * var(--dci-grip-edge)); right: calc(-1 * var(--dci-grip-edge));
  width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nwse-resize; }
.dci-float-dragzone { position: absolute; inset: 2px 12px 0; z-index: 0; cursor: grab; touch-action: none;
  display: flex; align-items: center; justify-content: center; }
.dci-float-dragzone::after { content: ''; width: 34px; height: 3px; border-radius: 999px; corner-shape: round;
  background: var(--dsw-alias-label-tertiary, currentColor); opacity: 0;
  transition: opacity 0.14s ease, width 0.14s ease, background-color 0.14s ease; }
.dci-card:hover .dci-float-dragzone::after { opacity: 0.22; }
.dci-surface[data-float] .dci-float-dragzone::after { opacity: 0.28; }
.dci-float-dragzone:hover::after { opacity: 0.62; width: 44px; }
.dci-float-dragzone[data-dragging="true"] { cursor: grabbing; }
.dci-float-dragzone[data-dragging="true"]::after { opacity: 1; width: 52px;
  background: var(--dsw-alias-state-business-primary, currentColor); }
.dci-surface[data-float] .dci-rip { display: none; }
.dci-surface[data-float] .dci-card { box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35)); }

/* ===== 普通 ↔ 悬浮切换反馈：底部归位落区 + 吸附武装态 + 脱出/归位脉冲 + 轻提示 ===== */
.dci-dock-zone { position: fixed; z-index: 935; pointer-events: none; box-sizing: border-box;
  border-radius: var(--dsw-radius-panel, 22px);
  border: 1.5px dashed var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 28%, transparent));
  background: color-mix(in srgb, var(--dsw-specific-input-major, currentColor) 55%, transparent);
  display: flex; align-items: center; justify-content: center;
  opacity: 0.72; transition: opacity 0.14s ease, border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease; }
.dci-dock-zone[data-state="idle"] { opacity: 0.56; }
.dci-dock-zone[data-state="pulling"] { opacity: 0.84;
  border-color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 36%, transparent)); }
.dci-dock-zone[data-state="armed"] { opacity: 1; border-style: solid;
  border-color: var(--dsw-alias-state-business-primary, currentColor);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 11%, var(--dsw-specific-input-major, transparent));
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 16%, transparent); }
.dci-dock-zone-pill { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px;
  border-radius: 999px; corner-shape: round; font-size: 12px; font-weight: 500; line-height: 16px;
  color: var(--dsw-alias-label-secondary, inherit);
  background: var(--dsw-menu-surface-fill, var(--dsw-specific-menu, rgba(28, 28, 32, 0.92)));
  border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 16%, transparent));
  box-shadow: var(--dsw-elevation-soft, 0 4px 14px rgba(0, 0, 0, 0.16));
  transition: color 0.14s ease, border-color 0.14s ease, background-color 0.14s ease; }
.dci-dock-zone[data-state="armed"] .dci-dock-zone-pill {
  color: var(--dsw-alias-state-business-primary, inherit);
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 48%, transparent); }
.dci-float[data-dock-armed="true"] .dci-card {
  outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: -2px; }
.dci-float[data-detach-flash="true"] .dci-card,
.dci-card[data-dock-flash="true"] {
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 72%, transparent);
  outline-offset: -2px; }
@media (prefers-reduced-motion: no-preference) {
  .dci-dock-zone { transition: opacity 0.14s ease, transform 0.16s ease, border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease; }
  .dci-dock-zone[data-state="armed"] { transform: scale(1.012); }
  .dci-float .dci-surface { transition: transform 0.14s ease, opacity 0.14s ease; }
  .dci-float[data-dock-armed="true"] .dci-surface { transform: scale(0.985); opacity: 0.94; }
  .dci-float[data-detach-flash="true"] .dci-surface { animation: dci-detach-pop 0.24s cubic-bezier(0.22, 1, 0.36, 1); }
  .dci-card[data-dock-flash="true"] { animation: dci-dock-pulse 0.36s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
}
@keyframes dci-detach-pop {
  0% { transform: scale(0.97); }
  55% { transform: scale(1.012); }
  100% { transform: scale(1); }
}
@keyframes dci-dock-pulse {
  0% { outline-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 72%, transparent); }
  100% { outline-color: transparent; }
}

/* ===== 模式切换（normal ↔ float / side）全场景 GPU 合成层过渡辅助层 ===== */
[data-composer-seat][data-dci-seat-entering="true"] {
  background: transparent !important;
}
[data-composer-seat][data-dci-seat-entering="true"]::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  transform-origin: 50% 100%;
  transform: scaleY(var(--dci-seat-scale, 1));
  will-change: transform;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px,
    var(--dsw-alias-bg-base) 36px
  );
}
.dci-chat-veil {
  position: fixed;
  z-index: 8;
  pointer-events: none;
  overflow: hidden;
  contain: strict;
}
.dci-chat-veil-inner {
  position: absolute;
  inset: 0;
  will-change: transform, opacity;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px,
    var(--dsw-alias-bg-base) 36px
  );
}

/* ===== 3D 悬浮（设置 → 3D 悬浮，默认关）：视口中心球面环绕 + 拖动惯性浮空 + 动态光影 ===== */
.dci-float[data-float-3d="true"] .dci-float-stage {
  transform-origin: 50% 50%;
  transform: perspective(var(--dci-3d-perspective, 1150px)) translate3d(0, 0, var(--dci-3d-tz, 0px)) rotateX(var(--dci-3d-rx, 0deg)) rotateY(var(--dci-3d-ry, 0deg));
  will-change: transform;
}
.dci-float[data-float-3d="true"] .dci-surface[data-float] .dci-card {
  box-shadow:
    var(--dci-3d-sx, 0px) var(--dci-3d-sy, 12px) var(--dci-3d-sblur, 30px) -6px rgba(0, 0, 0, var(--dci-3d-salpha, 0.24)),
    0 2px 10px -2px rgba(0, 0, 0, 0.14),
    inset var(--dci-3d-rim-x, 0px) var(--dci-3d-rim-y, 0.75px) 0 0 rgba(255, 255, 255, 0.22),
    inset calc(-1 * var(--dci-3d-rim-x, 0px)) calc(-1 * var(--dci-3d-rim-y, 0.75px)) 0 0 rgba(0, 0, 0, 0.12),
    0 0 0 0.5px var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 14%, transparent));
}
.dci-float[data-float-3d="true"] .dci-card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  z-index: 4;
  opacity: var(--dci-3d-galpha, 0.35);
  background:
    radial-gradient(
      68% 58% at var(--dci-3d-gx, 50%) var(--dci-3d-gy, 22%),
      rgba(255, 255, 255, 0.14) 0%,
      rgba(255, 255, 255, 0.04) 44%,
      transparent 72%
    ),
    linear-gradient(
      145deg,
      rgba(255, 255, 255, 0.08) 0%,
      transparent 38%,
      transparent 68%,
      rgba(0, 0, 0, 0.05) 100%
    );
}

/* ===== 右上角小球（侧栏收起后的 Codinput 唤出入口）===== */
.dci-ball { position: fixed; z-index: 900; box-sizing: border-box; width: 36px; height: 36px;
  color: var(--dsw-alias-label-secondary, currentColor); cursor: pointer;
  background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent));
  border: 2px solid var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 30%, transparent));
  border-radius: 50%; corner-shape: round; flex: none; justify-content: center; align-items: center; padding: 0; display: inline-flex;
  transition: background-color 0.12s, border-color 0.12s; }
.dci-ball svg { width: 18px; height: 18px; }
.dci-ball:hover { background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 14%, transparent));
  border-color: var(--dsw-alias-label-tertiary, currentColor); color: var(--dsw-alias-label-primary, inherit); }
.dci-ball:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 2px; }
`;
