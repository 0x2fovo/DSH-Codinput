import { markdownStyles } from './markdown';
import { heavyMarkdownStyles } from './markdown/heavy';

const STYLE_ID = 'dsh-codinput-styles';

export const CSS = `
/* Overlay & shared */
.dci-overlay-anchor { position: absolute; inset: 0 0 auto; height: 0; }
.dci-overlay-anchor[data-adaptive] { position: fixed; inset: auto; left: 0; top: 0; z-index: 950; width: 0; height: 0; visibility: hidden; }
.dci-overlay-anchor[data-adaptive][data-mode="dd"] > [data-dci-overlay-dd] { max-height: var(--dci-overlay-maxh, 400px) !important; }
.dci-bar-root:empty, .dci-stat-root:empty, .dci-tools[hidden], .dci-standard-controls[hidden], .dci-surface[data-side] .dci-rip, .dci-surface[data-float] .dci-rip, .dci-body[data-split="true"] .dci-preview::-webkit-scrollbar, .dci-attach-rail::-webkit-scrollbar, .dci-row[data-model-compact] .dci-trigger[data-model] .dci-triggerLabel, .dci-row[data-model-compact] .dci-trigger[data-model] .dci-triggerEffort { display: none; }
.dci-surface[data-side], .dci-float .dci-surface, .dci-float[data-sized="true"] .dci-card { flex: 1 1 auto; min-height: 0; }
.dci-surface[data-side] .dci-body, .dci-float[data-sized="true"] .dci-body { flex: 1 1 auto; max-height: none; min-height: 0; }
.dci-card[data-drop], .dci-float[data-dock-armed="true"] .dci-card { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: -2px; }
@media (hover: hover) {
  .dci-item:hover:not(:disabled), .dci-cell:hover, .dci-set-selector:hover, .dci-font-importBtn:hover:not(:disabled), .dci-set-stepBtn:hover:not(:disabled), .dci-set-stepVal:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
  .dci-trigger:hover:not(:disabled), .dci-modal-close:hover, .dci-btn-outline:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); }
  .dci-add:hover:not(:disabled), .dci-attach-arrow:hover { background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 14%, transparent)); }
  .dci-send:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover, color-mix(in srgb, currentColor 70%, transparent)); }
  .dci-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, currentColor); }
  .dci-gauge-trigger:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); color: var(--dsw-alias-label-secondary, inherit); }
  .dci-card[data-workspace-trigger="true"]:hover::after { color: var(--dsw-alias-state-business-primary, currentColor); }
  .dci-rip:hover::after { background: var(--dsw-alias-state-business-primary, currentColor); }
  .dci-iconbtn:hover:not(:disabled) { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); }
  .dci-attach-item:hover .dci-attach-remove, .dci-attach-card:hover .dci-attach-removeInline { opacity: 1; }
  .dci-attach-card:hover .dci-attach-name { padding-right: 18px; }
  .dci-umsg-action:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); color: var(--dsw-alias-label-secondary, currentColor); }
}
.dci-item:disabled, .dci-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.dci-add:disabled, .dci-switch:disabled { opacity: 0.5; cursor: default; }
.dci-triggerIcon svg, .dci-itemIcon svg { width: 14px; height: 14px; }
/* Composer card, editor, toolbar & attachments */
.dci-side-notice { box-sizing: border-box; width: 100%; padding: 24px 16px; text-align: center; color: var(--dsw-alias-label-tertiary, currentColor); font-size: 13px; line-height: 20px; }
.dci-surface { display: flex; flex-direction: column; gap: 6px; min-width: 0; color: inherit; }
.dci-card { box-sizing: border-box; width: 100%; max-width: var(--dsh-composer-card-max-width, 760px); margin-inline: auto; background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 4%, transparent)); --dsw-elevation-stroke-color: var(--dsw-alias-border-l2, transparent); --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, transparent); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, transparent); box-shadow: var(--dsw-elevation-soft, none); font-size: var(--dsh-content-font-size, 14px); line-height: calc(24px + var(--dsh-content-font-delta, 0px)); border: 0; border-radius: var(--dsw-radius-panel, 28px); flex-direction: column; gap: 0; padding-top: 2px; display: flex; position: relative; min-width: 0; }
@media (pointer: coarse) { .dci-card { font-size: max(16px, var(--dsh-content-font-size, 14px)); } }
.dci-card > .dci-body, .dci-card > .dci-row, .dci-card > .dci-host-accessory, .dci-card > .dci-overlay-anchor, .dci-card > .dci-attach-root, .dci-stat-root { --dsh-chat-content-width: initial; --dsh-composer-card-max-width: initial; }
.dci-bar-root { display: flex; flex-direction: column; align-items: center; width: 100%; min-width: 0; box-sizing: border-box; padding: 0 var(--dsh-composer-side-clearance, 0px) 4px; color: inherit; }
.dci-bar-root[data-variant="hero"] { padding-bottom: 0; }
.dci-surface:not([data-side]):not([data-float]) { width: 100%; align-items: center; gap: 0; }
.dci-rip { position: absolute; z-index: 60; touch-action: none; }
.dci-rip[data-axis="y"] { left: 12px; right: 12px; height: 9px; cursor: ns-resize; }
.dci-rip[data-axis="y"][data-side="top"] { top: -4px; }
.dci-rip::after { content: ''; position: absolute; inset: 0; margin: auto; border-radius: 3px; background: transparent; transition: background 0.12s; }
.dci-rip[data-axis="y"]::after { height: 3px; width: 44px; }
.dci-rip[data-dragging="true"]::after { background: var(--dsw-alias-state-business-primary, currentColor); }
.dci-accessory { position: relative; align-items: center; gap: 2px; padding: 2px 12px 0; display: flex; }
.dci-accessory .dci-iconbtn { position: relative; z-index: 1; }
.dci-host-accessory { display: flex; align-items: center; gap: 8px; padding: 10px 12px 0; }
.dci-card[data-workspace-trigger="true"] { --dsw-elevation-stroke-color: transparent; cursor: pointer; }
.dci-card[data-workspace-trigger="true"]::after { content: ''; box-sizing: border-box; position: absolute; inset: 0; border-radius: var(--dsw-radius-panel, 28px); border: 1px dashed; color: var(--dsw-alias-border-l4, color-mix(in srgb, currentColor 28%, transparent)); pointer-events: none; transition: color 0.1s; }
.dci-card[data-workspace-trigger="true"] :disabled { pointer-events: none; }
.dci-iconbtn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px; background: transparent; color: inherit; opacity: 0.62; cursor: pointer; }
.dci-iconbtn[data-on="true"] { opacity: 1; background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-iconbtn:disabled { opacity: 0.3; cursor: default; background: transparent; }
.dci-body { position: relative; display: flex; gap: 0; min-height: 30px; max-height: var(--dci-body-max, 46vh); overflow: hidden; }
.dci-body[data-resized="true"] { height: var(--dci-body-h); min-height: 0; }
.dci-rip[data-dragging="true"] ~ .dci-body { height: var(--dci-body-h, auto); min-height: 0; }
.dci-body[data-split="true"] { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: minmax(0, 1fr); }
.dci-body[data-split="true"] > * { min-height: 0; }
.dci-body[data-split="true"] .dci-preview { scrollbar-width: none; will-change: transform; }
.dci-body[data-split="true"] .dci-editor-wrap { border-right: 1px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-editor-wrap { position: relative; flex: 1 1 100%; min-width: 0; box-sizing: border-box; display: flex; flex-direction: column; }
.dci-cm-host { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dci-row { flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; min-width: 0; padding: 4px 8px 8px; display: flex; container-type: inline-size; --dci-model-icon: url("data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2016%2016'%20fill%3D'none'%20stroke-width%3D'1'%3E%3Cpath%20d%3D'M7.8667%200.349609C8.96906%200.349634%2010.0601%200.481272%2011.0317%200.735352C11.9973%200.987845%2012.8453%201.362%2013.4644%201.84766C14.0744%202.32629%2014.507%202.95539%2014.5161%203.69336H14.5171V8.53516C14.0843%208.32076%2013.6108%208.17679%2013.1108%208.11816C13.1831%207.96848%2013.2162%207.82856%2013.2163%207.70312V5.76758C12.6269%206.16618%2011.8739%206.47995%2011.0317%206.7002C10.0602%206.95423%208.96896%207.08494%207.8667%207.08496C6.76461%207.08493%205.67411%206.95415%204.70264%206.7002C3.85994%206.48006%203.10694%206.1662%202.51709%205.76758V7.70312L2.521%207.78418C2.56374%208.19554%202.93361%208.74414%203.91357%209.23145C4.9281%209.73585%206.35004%2010.0371%207.8667%2010.0371C8.26373%2010.0371%208.6543%2010.0141%209.03271%209.97461C8.75596%2010.3799%208.54664%2010.8349%208.42041%2011.3232C8.23666%2011.3313%208.0518%2011.3369%207.8667%2011.3369C6.20108%2011.3369%204.57025%2011.01%203.33447%2010.3955C3.04163%2010.2499%202.76658%2010.0836%202.51709%209.90039V11.6738C2.51728%2012.1379%202.88589%2012.7556%203.92236%2013.292C4.93457%2013.8157%206.35342%2014.1289%207.8667%2014.1289C8.12318%2014.1289%208.37694%2014.1161%208.62646%2014.0986C8.82021%2014.5535%209.08999%2014.9682%209.41943%2015.3271C8.91285%2015.3934%208.39149%2015.4287%207.8667%2015.4287C6.19761%2015.4287%204.56379%2015.0869%203.32568%2014.4463C2.11244%2013.8185%201.21649%2012.8562%201.21631%2011.6738V3.76367C1.21595%203.74853%201.21438%203.733%201.21436%203.71777C1.21436%202.96917%201.65103%202.33053%202.26807%201.84668C2.88747%201.36112%203.73675%200.987685%204.70264%200.735352C5.67413%200.481376%206.76457%200.349636%207.8667%200.349609ZM7.8667%201.65039C6.86269%201.65042%205.88326%201.77028%205.03076%201.99316C4.17183%202.2176%203.50421%202.52956%203.06982%202.87012C2.65043%203.19909%202.52622%203.48898%202.51709%203.69336V3.74414C2.52719%203.94845%202.65185%204.23772%203.06982%204.56543C3.50425%204.90601%204.17172%205.21795%205.03076%205.44238C5.88326%205.66527%206.8627%205.78513%207.8667%205.78516C8.8707%205.78513%209.85015%205.66525%2010.7026%205.44238C11.5611%205.21787%2012.2286%204.9049%2012.6626%204.56445C13.0982%204.22252%2013.2163%203.9231%2013.2163%203.71777L13.2104%203.63574C13.1818%203.43623%2013.044%203.16941%2012.6626%202.87012C12.2286%202.52957%2011.5614%202.21773%2010.7026%201.99316C9.85009%201.77025%208.8708%201.65041%207.8667%201.65039Z'%20fill%3D'%23fff'%2F%3E%3Cpath%20d%3D'M12.8936%2010.0361L13.2061%2010.5566C13.2296%2010.5959%2013.2651%2010.6562%2013.3027%2010.707C13.3469%2010.7666%2013.4148%2010.8431%2013.5195%2010.9023C13.6244%2010.9617%2013.725%2010.9801%2013.7988%2010.9873C13.8619%2010.9934%2013.9318%2010.9932%2013.9775%2010.9932H14.6162L14.8896%2011.4502L14.5947%2011.9443C14.5698%2011.9859%2014.5312%2012.0483%2014.5029%2012.1084C14.4781%2012.1611%2014.4514%2012.2312%2014.4395%2012.3164L14.4326%2012.4072L14.4395%2012.4971C14.4514%2012.5825%2014.4781%2012.6532%2014.5029%2012.7061C14.5312%2012.7661%2014.5689%2012.8287%2014.5938%2012.8701L14.8896%2013.3633L14.6162%2013.8213H13.9775C13.9318%2013.8213%2013.8619%2013.821%2013.7988%2013.8271C13.7433%2013.8326%2013.6728%2013.8442%2013.5967%2013.875L13.5195%2013.9121C13.4148%2013.9714%2013.3469%2014.0478%2013.3027%2014.1074C13.265%2014.1583%2013.2296%2014.2186%2013.2061%2014.2578L12.8936%2014.7783H12.3115L11.999%2014.2578C11.9755%2014.2186%2011.9401%2014.1583%2011.9023%2014.1074C11.8693%2014.0628%2011.823%2014.0083%2011.7578%2013.959L11.6855%2013.9121L11.6074%2013.875C11.5316%2013.8445%2011.4615%2013.8325%2011.4062%2013.8271C11.3432%2013.821%2011.2733%2013.8213%2011.2275%2013.8213H10.5889L10.3135%2013.3633L10.6104%2012.8701C10.6352%2012.8287%2010.6739%2012.7661%2010.7021%2012.7061C10.7352%2012.6357%2010.7724%2012.534%2010.7725%2012.4072C10.7724%2012.2804%2010.7352%2012.1788%2010.7021%2012.1084C10.6739%2012.0483%2010.6353%2011.9859%2010.6104%2011.9443L10.3135%2011.4502L10.5889%2010.9932H11.2275C11.2733%2010.9932%2011.3432%2010.9934%2011.4062%2010.9873C11.4801%2010.9801%2011.5808%2010.9616%2011.6855%2010.9023C11.7903%2010.843%2011.8582%2010.7666%2011.9023%2010.707C11.94%2010.6562%2011.9755%2010.5959%2011.999%2010.5566L12.3115%2010.0361H12.8936Z'%20stroke%3D'%23fff'%20stroke-miterlimit%3D'10'%2F%3E%3C%2Fsvg%3E"); }
.dci-model { display: contents; }
.dci-row[data-model-compact] .dci-model { --dsh-composer-model-text-display: none; --dsh-composer-model-icon-display: block; }
.dci-row[data-model-compact] .dci-trigger[data-model]::before { content: ''; flex: none; width: 16px; height: 16px; background-color: currentColor; -webkit-mask: var(--dci-model-icon) center / 16px 16px no-repeat; mask: var(--dci-model-icon) center / 16px 16px no-repeat; }
.dci-tools, .dci-modes, .dci-trailing, .dci-standard-controls { align-items: center; min-width: 0; gap: 12px; display: flex; }
.dci-trailing { flex: none; margin-left: auto; }
@container (max-width: 560px) { .dci-tools, .dci-modes, .dci-trailing { gap: 8px; } }
.dci-trailing-active { flex: 1; margin-left: 0; }
.dci-voice-seat { flex: none; align-items: center; display: flex; }
.dci-voice-seat-expanded { flex: 1; min-width: 0; }
.dci-add { background: var(--dsw-specific-selector, color-mix(in srgb, currentColor 8%, transparent)); width: 32px; height: 32px; color: var(--dsw-alias-label-primary, currentColor); cursor: pointer; border: none; border-radius: 999px; corner-shape: round; flex: none; place-items: center; display: grid; }
.dci-trigger { min-width: 0; max-width: 220px; height: 28px; color: var(--dsw-alias-label-secondary, currentColor); cursor: pointer; background: transparent; border: none; border-radius: var(--dsw-radius-sm, 8px); outline: none; align-items: center; gap: 4px; padding: 0 4px 0 8px; font-size: 13px; font-weight: 500; line-height: 20px; display: inline-flex; }
.dci-trigger[data-model] { font-weight: 400; }
.dci-trigger:focus-visible { box-shadow: 0 0 0 2px var(--dsw-alias-border-l3, transparent); }
.dci-trigger:disabled { color: var(--dsw-alias-label-dimmed, currentColor); cursor: default; opacity: 0.5; }
.dci-triggerIcon, .dci-gauge-root { flex: none; display: inline-flex; }
.dci-triggerLabel { text-overflow: ellipsis; white-space: nowrap; min-width: 0; overflow: hidden; }
.dci-triggerEffort { color: var(--dsw-alias-label-caption, currentColor); flex-shrink: 1000; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dci-chev { color: var(--dsw-alias-label-caption, currentColor); flex: none; transition: transform 0.12s; display: inline-flex; }
.dci-chev[data-open="true"] { transform: rotate(180deg); }
.dci-send { background: var(--dsw-alias-button-info-fill, color-mix(in srgb, currentColor 85%, transparent)); color: var(--dsw-alias-label-on-color, #fff); cursor: pointer; border: none; border-radius: 999px; corner-shape: round; flex: none; place-items: center; width: 32px; height: 32px; transition: background-color 0.1s; display: grid; }
.dci-send:disabled { opacity: 0.4; cursor: default; }
.dci-send[data-sending]:disabled { opacity: 1; cursor: progress; }
.dci-sending-spinner { animation: 0.8s linear infinite dci-input-sending; }
.dci-continue-icon { transform: scale(1.5); }
@media (prefers-reduced-motion: reduce) { .dci-sending-spinner { animation-duration: 2.4s; } .dci-attach-remove { transition: none; } }
@keyframes dci-input-sending { to { transform: rotate(360deg); } }
.dci-attach-root { position: relative; min-width: 0; margin: 6px 12px 0; }
.dci-attach-rail { display: flex; align-items: stretch; gap: 10px; overflow: auto hidden; scrollbar-width: none; --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, transparent); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, transparent); }
.dci-attach-item { position: relative; flex: none; height: 64px; }
.dci-attach-thumb { box-sizing: border-box; width: 64px; height: 64px; padding: 0; overflow: hidden; cursor: zoom-in; border: 0.5px solid var(--dsw-alias-border-l2-darkmode-thin, color-mix(in srgb, currentColor 12%, transparent)); border-radius: var(--dsw-radius-xl, 20px); background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); display: grid; place-items: center; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-attach-thumb:not([data-previewable]) { cursor: default; }
.dci-attach-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.dci-attach-remove, .dci-attach-removeInline { position: absolute; box-sizing: border-box; width: 18px; height: 18px; padding: 0; border: none; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-button-contrast-fill, rgba(0, 0, 0, 0.72)); color: var(--dsw-alias-label-primary-inverted, #fff); cursor: pointer; opacity: 0; display: grid; place-items: center; transition: opacity 0.2s ease-in-out; }
.dci-attach-remove { top: 4px; right: 4px; z-index: 1; }
.dci-attach-removeInline { top: 6px; right: 6px; }
.dci-attach-remove:focus-visible, .dci-attach-removeInline:focus-visible { opacity: 1; }
@media (hover: none), (pointer: coarse) { .dci-attach-remove, .dci-attach-removeInline { opacity: 1; } }
.dci-attach-card { box-sizing: border-box; position: relative; display: inline-flex; align-items: center; gap: 10px; width: 240px; height: 64px; padding: 0 12px; text-align: left; border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 4%, transparent)); }
.dci-attach-cardFailed { border-color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-attach-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; color: var(--dsw-alias-label-secondary, currentColor); }
.dci-attach-spinner { box-sizing: border-box; width: 20px; height: 20px; border: 2px solid; border-top-color: transparent; border-radius: 50%; corner-shape: round; animation: dci-input-sending 0.8s linear infinite; }
.dci-attach-body { display: flex; flex-direction: column; flex: 1; min-width: 0; padding: 8px 0; }
button.dci-attach-body { color: inherit; font: inherit; text-align: left; background: none; border: 0; cursor: pointer; }
.dci-attach-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--dsw-alias-label-primary, inherit); font-size: 14px; font-weight: 500; line-height: 22px; }
.dci-attach-card:focus-within .dci-attach-name { padding-right: 18px; }
.dci-attach-meta { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--dsw-alias-label-tertiary, currentColor); font-size: 12px; line-height: 15px; }
.dci-attach-metaFailed { color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-attach-cardFailedRemove { background: var(--dsw-alias-state-error-primary, #d54941); color: var(--dsw-alias-label-on-color, #fff); opacity: 1; }
.dci-attach-progress { position: absolute; bottom: 5px; left: 12px; right: 12px; height: 2px; border-radius: 1px; background: var(--dsw-specific-file-upload-track, rgba(0, 0, 0, 0.08)); overflow: hidden; pointer-events: none; }
.dci-attach-item .dci-attach-progress { left: 8px; right: 8px; bottom: 6px; }
.dci-attach-progressBar { display: block; width: 35%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary, currentColor); animation: dci-attach-progress 1.2s ease-in-out infinite alternate; }
.dci-attach-progress[data-determinate] .dci-attach-progressBar { animation: none; }
@keyframes dci-attach-progress { 0% { transform: translate(-70%); } to { transform: translate(220%); } }
.dci-attach-arrow { position: absolute; top: 50%; transform: translateY(-50%); z-index: 2; box-sizing: border-box; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 8%, transparent)); color: var(--dsw-alias-label-secondary, currentColor); box-shadow: var(--dsw-elevation-panel, none); --dsw-elevation-stroke-color: var(--dsw-alias-border-l2-darkmode-thin, transparent); cursor: pointer; display: grid; place-items: center; }
.dci-attach-arrowLeft { left: 4px; }
.dci-attach-arrowRight { right: 4px; }
.dci-side-body { position: absolute; inset: 0; min-height: 0; display: flex; flex-direction: column; }
.dci-surface[data-side] .dci-card { flex: 1 1 auto; min-height: 0; max-width: none; margin-inline: 0; background: transparent; box-shadow: none; border-radius: 0; padding-top: 0; }
.dci-surface[data-side] .dci-accessory { padding: 8px 12px 6px; border-bottom: 0.5px solid var(--dsw-alias-border-l1, transparent); }
.dci-surface[data-side] .dci-row { padding: 6px 8px; }
/* Float, dock feedback, FLIP transitions, 3D float & expand ball */
.dci-float { position: fixed; z-index: 940; min-width: 0; display: flex; flex-direction: column; -webkit-app-region: no-drag; app-region: no-drag; }
.dci-float-stage { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dci-float .dci-card { max-width: none; margin-inline: 0; width: 100%; }
.dci-float-grip { position: absolute; z-index: 61; touch-action: none; -webkit-app-region: no-drag; app-region: no-drag; }
.dci-float-grip[data-dir="n"] { top: calc(-1 * var(--dci-grip-edge)); left: var(--dci-grip-corner); right: var(--dci-grip-corner); height: var(--dci-grip-edge); cursor: ns-resize; }
.dci-float-grip[data-dir="s"] { bottom: calc(-1 * var(--dci-grip-edge)); left: var(--dci-grip-corner); right: var(--dci-grip-corner); height: var(--dci-grip-edge); cursor: ns-resize; }
.dci-float-grip[data-dir="w"] { left: calc(-1 * var(--dci-grip-edge)); top: var(--dci-grip-corner); bottom: var(--dci-grip-corner); width: var(--dci-grip-edge); cursor: ew-resize; }
.dci-float-grip[data-dir="e"] { right: calc(-1 * var(--dci-grip-edge)); top: var(--dci-grip-corner); bottom: var(--dci-grip-corner); width: var(--dci-grip-edge); cursor: ew-resize; }
.dci-float-grip[data-dir="nw"] { top: calc(-1 * var(--dci-grip-edge)); left: calc(-1 * var(--dci-grip-edge)); width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nwse-resize; }
.dci-float-grip[data-dir="ne"] { top: calc(-1 * var(--dci-grip-edge)); right: calc(-1 * var(--dci-grip-edge)); width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nesw-resize; }
.dci-float-grip[data-dir="sw"] { bottom: calc(-1 * var(--dci-grip-edge)); left: calc(-1 * var(--dci-grip-edge)); width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nesw-resize; }
.dci-float-grip[data-dir="se"] { bottom: calc(-1 * var(--dci-grip-edge)); right: calc(-1 * var(--dci-grip-edge)); width: var(--dci-grip-corner); height: var(--dci-grip-corner); cursor: nwse-resize; }
.dci-float-dragzone { position: absolute; inset: 2px 12px 0; z-index: 0; cursor: grab; touch-action: none; display: flex; align-items: center; justify-content: center; -webkit-app-region: no-drag; app-region: no-drag; }
.dci-float-dragzone::after { content: ''; width: 34px; height: 3px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-label-tertiary, currentColor); opacity: 0; transition: opacity 0.14s ease, width 0.14s ease, background-color 0.14s ease; }
.dci-card:hover .dci-float-dragzone::after { opacity: 0.22; }
.dci-surface[data-float] .dci-float-dragzone::after { opacity: 0.28; }
.dci-float-dragzone:hover::after { opacity: 0.62; width: 44px; }
.dci-float-dragzone[data-dragging="true"] { cursor: grabbing; }
.dci-float-dragzone[data-dragging="true"]::after { opacity: 1; width: 52px; background: var(--dsw-alias-state-business-primary, currentColor); }
.dci-surface[data-float] .dci-card { box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35)); }
.dci-dock-zone { position: fixed; z-index: 935; pointer-events: none; box-sizing: border-box; border-radius: var(--dsw-radius-panel, 28px); border: 1.5px dashed var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 28%, transparent)); background: color-mix(in srgb, var(--dsw-specific-input-major, currentColor) 55%, transparent); display: flex; align-items: center; justify-content: center; opacity: 0.72; transition: opacity 0.14s ease, border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease; }
.dci-dock-zone[data-state="idle"] { opacity: 0.56; }
.dci-dock-zone[data-state="pulling"] { opacity: 0.84; border-color: var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 36%, transparent)); }
.dci-dock-zone[data-state="armed"] { opacity: 1; border-style: solid; border-color: var(--dsw-alias-state-business-primary, currentColor); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 11%, var(--dsw-specific-input-major, transparent)); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 16%, transparent); }
.dci-dock-zone-pill { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; corner-shape: round; font-size: 12px; font-weight: 500; line-height: 16px; color: var(--dsw-alias-label-secondary, inherit); background: var(--dsw-menu-surface-fill, var(--dsw-specific-menu, rgba(28, 28, 32, 0.92))); border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 16%, transparent)); box-shadow: var(--dsw-elevation-soft, 0 4px 14px rgba(0, 0, 0, 0.16)); transition: color 0.14s ease, border-color 0.14s ease, background-color 0.14s ease; }
.dci-dock-zone[data-state="armed"] .dci-dock-zone-pill { color: var(--dsw-alias-state-business-primary, inherit); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 48%, transparent); }
.dci-float[data-detach-flash="true"] .dci-card, .dci-card[data-dock-flash="true"] { outline: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 72%, transparent); outline-offset: -2px; }
@media (prefers-reduced-motion: no-preference) {
  .dci-dock-zone { transition: opacity 0.14s ease, transform 0.16s ease, border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease; }
  .dci-dock-zone[data-state="armed"] { transform: scale(1.012); }
  .dci-float .dci-surface { transition: transform 0.14s ease, opacity 0.14s ease; }
  .dci-float[data-dock-armed="true"] .dci-surface { transform: scale(0.985); opacity: 0.94; }
  .dci-float[data-detach-flash="true"] .dci-surface { animation: dci-detach-pop 0.24s cubic-bezier(0.22, 1, 0.36, 1); }
  .dci-card[data-dock-flash="true"] { animation: dci-dock-pulse 0.36s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
}
@keyframes dci-detach-pop { 0% { transform: scale(0.97); } 55% { transform: scale(1.012); } 100% { transform: scale(1); } }
@keyframes dci-dock-pulse { 0% { outline-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 72%, transparent); } 100% { outline-color: transparent; } }
[data-composer-seat][data-dci-seat-entering="true"] { background: transparent !important; }
[data-composer-seat][data-dci-seat-entering="true"]::before { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none; transform-origin: 50% 100%; transform: scaleY(var(--dci-seat-scale, 1)); will-change: transform; background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px, var(--dsw-alias-bg-base) 36px); }
.dci-chat-veil { position: fixed; z-index: 8; pointer-events: none; overflow: hidden; contain: strict; }
.dci-chat-veil-inner { position: absolute; inset: 0; will-change: transform, opacity; background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px, var(--dsw-alias-bg-base) 36px); }
.dci-float[data-float-3d="true"] .dci-float-stage { transform-origin: 50% 50%; transform: perspective(var(--dci-3d-perspective, 1150px)) translate3d(0, 0, var(--dci-3d-tz, 0px)) rotateX(var(--dci-3d-rx, 0deg)) rotateY(var(--dci-3d-ry, 0deg)); will-change: transform; }
.dci-float[data-float-3d="true"] .dci-surface[data-float] .dci-card { box-shadow: var(--dci-3d-sx, 0px) var(--dci-3d-sy, 12px) var(--dci-3d-sblur, 30px) -6px rgba(0, 0, 0, var(--dci-3d-salpha, 0.24)), 0 2px 10px -2px rgba(0, 0, 0, 0.14), inset var(--dci-3d-rim-x, 0px) var(--dci-3d-rim-y, 0.75px) 0 0 rgba(255, 255, 255, 0.22), inset calc(-1 * var(--dci-3d-rim-x, 0px)) calc(-1 * var(--dci-3d-rim-y, 0.75px)) 0 0 rgba(0, 0, 0, 0.12), 0 0 0 0.5px var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 14%, transparent)); }
.dci-float[data-float-3d="true"] .dci-card::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: 4; opacity: var(--dci-3d-galpha, 0.35); background: radial-gradient(68% 58% at var(--dci-3d-gx, 50%) var(--dci-3d-gy, 22%), rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.04) 44%, transparent 72%), linear-gradient(145deg, rgba(255, 255, 255, 0.08) 0%, transparent 38%, transparent 68%, rgba(0, 0, 0, 0.05) 100%); }
.dci-ball { position: fixed; z-index: 900; box-sizing: border-box; width: 36px; height: 36px; color: var(--dsw-alias-label-secondary, currentColor); cursor: pointer; background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent)); border: 2px solid var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 30%, transparent)); border-radius: 50%; corner-shape: round; flex: none; justify-content: center; align-items: center; padding: 0; display: inline-flex; transition: background-color 0.12s, border-color 0.12s; }
.dci-ball svg { width: 18px; height: 18px; }
.dci-ball:hover { background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 14%, transparent)); border-color: var(--dsw-alias-label-tertiary, currentColor); color: var(--dsw-alias-label-primary, inherit); }
.dci-ball:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 2px; }
/* Menu, cell rows & confirmation modal */
.dci-menu { position: fixed; z-index: 1100; box-sizing: border-box; padding: 4px; display: flex; flex-direction: column; min-width: 218px; max-width: min(420px, 100vw - 24px); max-height: min(360px, calc(100vh - 96px)); overflow: hidden; --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, color-mix(in srgb, currentColor 18%, transparent)); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, color-mix(in srgb, currentColor 26%, transparent)); background: var(--dsw-menu-surface-fill, var(--dsw-specific-menu, rgba(28, 28, 32, 0.98))); backdrop-filter: var(--dsw-menu-backdrop-filter, none); color: var(--dsw-alias-label-primary, #ececf1); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1, transparent); box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35)); border: 0; border-radius: var(--dsw-radius-lg, 16px); font-size: 13px; }
.dci-viewport { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; }
.dci-menuLabel { padding: 6px 8px; font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary, currentColor); user-select: none; text-align: left; }
.dci-item { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 34px; padding: 6px 8px; border: none; border-radius: var(--dsw-radius-md, 12px); background: transparent; cursor: pointer; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary, inherit); text-align: left; }
.dci-itemIcon { display: inline-flex; flex: none; width: 14px; height: 14px; align-items: center; justify-content: center; color: var(--dsw-alias-menu-icon, var(--dsw-alias-label-tertiary, currentColor)); }
.dci-itemLabel { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dci-check { flex: none; width: 14px; height: 14px; color: var(--dsw-alias-label-primary, currentColor); display: grid; place-items: center; }
.dci-check svg { width: 14px; height: 14px; }
.dci-empty { padding: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, currentColor); text-align: left; }
.dci-cell { box-sizing: border-box; width: auto; min-width: 100%; height: 34px; color: var(--dsw-alias-label-primary, inherit); cursor: pointer; text-align: left; background: transparent; border: none; border-radius: var(--dsw-radius-md, 12px); align-items: center; gap: 6px; padding: 0 8px; font-size: 13px; line-height: 20px; display: flex; }
.dci-cellLabel { white-space: nowrap; flex: none; }
.dci-cellValue { text-overflow: ellipsis; white-space: nowrap; text-align: right; min-width: 0; color: var(--dsw-alias-label-tertiary, currentColor); flex: auto; overflow: hidden; }
.dci-cellChevron { color: var(--dsw-alias-label-tertiary, currentColor); flex: none; display: inline-flex; }
.dci-cellChevron svg { width: 12px; height: 12px; }
.dci-modal-root { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; }
.dci-modal-mask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.5)); backdrop-filter: var(--dsw-mask-blur, blur(2px)); }
.dci-modal-dialog { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 20px; width: min(440px, 100%); max-height: calc(100vh - 48px); padding: 0 0 24px; overflow: hidden; border: 0; border-radius: var(--dsw-radius-panel, 28px); background: var(--dsw-alias-bg-layer-2, #232327); color: var(--dsw-alias-label-primary, #ececf1); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1, transparent); box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35)); }
.dci-modal-content { display: flex; flex-direction: column; width: 100%; min-height: 0; overflow-y: auto; }
.dci-modal-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 22px 24px 12px; }
.dci-modal-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; color: var(--dsw-alias-label-primary, inherit); }
.dci-modal-close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: none; border-radius: var(--dsw-radius-sm, 8px); background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary, inherit); }
.dci-modal-body { display: flex; flex-direction: column; min-width: 0; margin-top: 0; padding: 0 24px; }
.dci-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 24px; }
.dci-confirm-warning { display: flex; align-items: flex-start; gap: 10px; color: var(--dsw-alias-label-secondary, inherit); font-size: 14px; line-height: 22px; overflow-wrap: anywhere; }
.dci-confirm-warning p { margin: 0; }
.dci-confirm-warningIcon { flex: none; margin-top: 3px; color: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-confirm-ack { display: flex; align-items: flex-start; gap: 6px; margin-top: 16px; cursor: pointer; color: var(--dsw-alias-label-secondary, inherit); font-size: 14px; line-height: 20px; }
.dci-confirm-ack input { flex: none; width: 14px; height: 14px; margin: 3px 0 0; cursor: pointer; accent-color: var(--dsw-alias-button-primary-fill, currentColor); }
.dci-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: none; border-radius: var(--dsw-radius-md, 12px); cursor: pointer; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary, inherit); background: transparent; padding: 0 14px; height: 36px; }
.dci-btn-outline { border: 0.5px solid transparent; box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 25%, transparent))); background: transparent; }
.dci-btn-primary { background: var(--dsw-alias-button-primary-fill, currentColor); color: var(--dsw-alias-label-primary-foreground, #fff); }
.dci-btn-cancel { min-width: 72px; }
.dci-btn-confirm { min-width: 136px; }
/* Settings section, font picker, stepper & switch */
.dci-settings { display: flex; flex-direction: column; font-size: 14px; color: inherit; }
.dci-set-group { display: flex; flex-direction: column; }
.dci-set-group + .dci-set-group { margin-top: 14px; }
.dci-set-groupTitle { padding: 4px 0 6px; font-size: 12px; font-weight: 500; line-height: 18px; color: var(--dsw-alias-label-tertiary, currentColor); border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 10%, transparent)); }
.dci-set-row { border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 10%, transparent)); align-items: center; gap: 8px; padding: 16px 0; display: flex; }
.dci-set-group > .dci-set-row:last-child, .dci-set-group > .dci-font-block:last-child { border-bottom: none; }
.dci-set-row[data-disabled="true"] { opacity: 0.52; }
.dci-set-rowText { flex-direction: column; flex: 1 1 0%; gap: 4px; min-width: 0; padding-right: 48px; display: flex; }
@media (max-width: 767px) { html:not([data-windows-titlebar]):not([data-platform="darwin"]) .dci-set-rowText { padding-right: 16px; } }
.dci-set-title { color: var(--dsw-alias-label-primary, inherit); font-size: 14px; font-weight: 400; line-height: 22px; }
.dci-set-desc { color: var(--dsw-alias-label-tertiary, currentColor); font-size: 12px; font-weight: 400; line-height: 18px; }
.dci-set-control { display: flex; align-items: center; }
.dci-set-selector { background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent)); height: 36px; color: var(--dsw-alias-label-primary, inherit); cursor: pointer; border: none; border-radius: var(--dsw-radius-md, 12px); align-items: center; gap: 12px; padding: 0 14px; font: inherit; font-size: 14px; line-height: 22px; display: inline-flex; }
.dci-set-selector[data-recording="true"] { color: var(--dsw-alias-state-business-primary, currentColor); }
.dci-set-selector[data-conflict="true"] { color: var(--dsw-alias-state-error-primary, currentColor); }
.dci-visually-hidden { position: absolute; clip-path: inset(50%); overflow: hidden; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; white-space: nowrap; }
.dci-font-block { border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 10%, transparent)); padding-bottom: 16px; }
.dci-font-block > .dci-set-row { border-bottom: none; padding-bottom: 10px; }
.dci-font-controls { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dci-font-trigger { max-width: 260px; gap: 8px; }
.dci-font-triggerLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dci-font-dot { width: 7px; height: 7px; border-radius: 50%; corner-shape: round; flex: none; background: var(--dsw-alias-state-success-primary, #2f9e6e); }
.dci-font-dot[data-status="warn"] { background: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-font-reset { width: 32px; height: 32px; padding: 0; border: none; border-radius: 50%; corner-shape: round; flex: none; display: inline-grid; place-items: center; cursor: pointer; background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent)); color: var(--dsw-alias-label-secondary, currentColor); }
.dci-font-reset:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); color: var(--dsw-alias-label-primary, inherit); }
.dci-font-reset:focus-visible, .dci-set-selector:focus-visible, .dci-set-stepBtn:focus-visible, .dci-set-stepVal:focus-visible, .dci-font-del:focus-visible, .dci-font-importBtn:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4c8dff)); outline-offset: 2px; }
.dci-font-menuHead { padding: 4px 4px 6px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); flex: none; }
.dci-font-search { box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; border: none; border-radius: 10px; background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 8%, transparent)); color: var(--dsw-alias-label-primary, inherit); font-size: 13px; outline: none; }
.dci-font-search::placeholder, .dci-gauge-headline { color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-search:focus { box-shadow: inset 0 0 0 1.5px var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 24%, transparent)); }
.dci-font-groupLabel { padding: 8px 10px 4px; font-size: 11px; font-weight: 500; line-height: 16px; color: var(--dsw-alias-label-tertiary, currentColor); user-select: none; }
.dci-font-itemRow { display: flex; align-items: center; gap: 2px; }
.dci-font-item { min-height: 36px; padding: 6px 10px; }
.dci-font-badge { flex: none; padding: 1px 6px; border-radius: 999px; corner-shape: round; font-size: 11px; line-height: 16px; background: color-mix(in srgb, currentColor 8%, transparent); color: var(--dsw-alias-label-secondary, currentColor); }
.dci-font-del { flex: none; width: 28px; height: 28px; padding: 0; border: none; border-radius: 8px; cursor: pointer; display: inline-grid; place-items: center; background: transparent; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-del:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-font-menuFoot { padding: 6px 4px 2px; border-top: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); display: flex; flex-direction: column; gap: 4px; flex: none; }
.dci-font-importBtn { width: 100%; height: 34px; padding: 0 10px; border: none; border-radius: 10px; cursor: pointer; background: transparent; color: var(--dsw-alias-state-business-primary, #4c8dff); font-size: 13px; font-weight: 500; text-align: left; }
.dci-font-importBtn:disabled { opacity: 0.5; cursor: progress; }
.dci-font-err { padding: 2px 10px 4px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-font-preview { padding: 10px 14px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 4%, transparent)); display: flex; flex-direction: column; gap: 8px; }
.dci-font-sampleGroup { display: flex; flex-direction: column; gap: 8px; }
.dci-font-sampleItem { display: flex; flex-direction: column; gap: 2px; }
.dci-font-sampleItem + .dci-font-sampleItem { padding-top: 8px; border-top: 0.5px dashed var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-font-sampleTag { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-sampleTag[data-active="true"] { color: var(--dsw-alias-state-business-primary, #4c8dff); }
.dci-font-sample { line-height: 1.55; color: var(--dsw-alias-label-primary, inherit); overflow-wrap: anywhere; }
.dci-font-meta { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-font-status { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow-wrap: anywhere; font-weight: 500; color: var(--dsw-alias-state-success-primary, #2f9e6e); }
.dci-font-status[data-status="warn"] { color: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-font-stack { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, monospace; opacity: 0.8; }
.dci-set-stepper { display: inline-flex; align-items: center; height: 36px; border-radius: var(--dsw-radius-md, 12px); overflow: hidden; background: var(--dsw-alias-bg-module-platform, color-mix(in srgb, currentColor 6%, transparent)); }
.dci-set-stepBtn { width: 34px; height: 36px; border: none; background: transparent; color: var(--dsw-alias-label-primary, inherit); font-size: 15px; line-height: 1; cursor: pointer; display: inline-grid; place-items: center; }
.dci-set-stepBtn:disabled { opacity: 0.35; cursor: not-allowed; }
.dci-set-stepVal { min-width: 56px; height: 36px; padding: 0 6px; border: none; background: transparent; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; font-variant-numeric: tabular-nums; cursor: pointer; }
.dci-switch { box-sizing: border-box; position: relative; flex: none; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 30%, transparent)); cursor: pointer; }
.dci-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary, color-mix(in srgb, currentColor 70%, transparent)); }
.dci-switch::after { content: ''; display: block; width: 16px; height: 16px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-label-primary-foreground, #fff); transition: transform 120ms ease; }
.dci-switch[aria-checked="false"]::after { background: var(--dsw-alias-switch-thumb, #fff); }
.dci-switch[aria-checked="true"]::after { transform: translateX(16px); }
/* Stats row & context gauge */
.dci-stat-root { max-width: 100%; min-width: 0; box-sizing: border-box; padding: 4px 0 0; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; }
.dci-bar-root:not([data-variant="hero"]) > .dci-stat-root { min-height: calc(22px + var(--dsh-content-font-delta-secondary, 0px)); }
.dci-gauge-trigger { border-radius: var(--dsw-radius-sm, 8px); color: var(--dsw-alias-label-tertiary, currentColor); font-family: inherit; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); font-weight: 400; font-variant-numeric: tabular-nums; line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); white-space: nowrap; cursor: pointer; background: transparent; border: none; flex: none; align-items: center; gap: 6px; padding: 1px 8px; display: inline-flex; }
.dci-gauge-trigger[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); color: var(--dsw-alias-label-secondary, inherit); }
.dci-gauge-track { fill: none; stroke: var(--dsw-alias-border-l3, currentColor); stroke-width: 2px; }
.dci-gauge-fill { fill: none; stroke: var(--dsw-alias-label-tertiary, currentColor); stroke-width: 2px; stroke-linecap: round; }
.dci-gauge-panel { z-index: 1100; box-sizing: border-box; background: var(--dsw-specific-menu, var(--dsw-menu-surface-fill, rgba(30, 30, 34, 0.98))); backdrop-filter: var(--dsw-menu-backdrop-filter, none); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1, transparent); --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, transparent); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, transparent); width: min(264px, 100vw - 24px); max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px))); overflow: hidden auto; box-shadow: var(--dsw-elevation-prominent, 0 10px 34px rgba(0, 0, 0, 0.35)); color: var(--dsw-alias-label-secondary, inherit); cursor: default; border: 0; border-radius: var(--dsw-radius-lg, 16px); padding: 12px; font-size: 12px; line-height: 20px; position: fixed; }
.dci-gauge-header { align-items: center; gap: 6px; display: flex; }
.dci-gauge-headline:empty { display: none; }
.dci-gauge-figures { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, inherit); margin-left: auto; font-weight: 500; }
.dci-gauge-percent { color: var(--dsw-alias-label-primary, inherit); font-weight: 500; }
.dci-gauge-bar { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); border-radius: 999px; corner-shape: round; gap: 1px; height: 4px; margin: 10px 0 12px; display: flex; overflow: hidden; }
.dci-gauge-segment { background: var(--meter-tint, var(--dsw-alias-label-tertiary, currentColor)); border-radius: 1px; flex: 0 0 auto; min-width: 2px; height: 100%; }
.dci-gauge-swatch { background: var(--meter-tint, currentColor); vertical-align: baseline; border-radius: 2px; width: 8px; height: 8px; margin-right: 6px; display: inline-block; }
.dci-gauge-colorSystem { --meter-tint: var(--dsw-alias-chart-system, var(--dsw-static-neutral-bluish-400, #7d8590)); }
.dci-gauge-colorTools { --meter-tint: var(--dsw-alias-chart-tools, #a78bfa); }
.dci-gauge-colorMessages { --meter-tint: var(--dsw-alias-chart-messages, var(--dsw-static-blue-450, #4c8dff)); }
.dci-gauge-rows { margin: 6px 0 0; }
.dci-gauge-row { justify-content: space-between; align-items: center; gap: 12px; padding: 2px 0; display: flex; }
.dci-gauge-row dt { color: var(--dsw-alias-label-secondary, inherit); }
.dci-gauge-row dd { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, inherit); margin: 0; }
/* User message markdown bubble & chips */
.dci-umsg-row { flex-direction: column; align-items: flex-end; gap: 6px; display: flex; }
.dci-umsg-stack { min-width: 0; max-width: min(var(--dsh-chat-bubble-max-width, calc(748px * 0.702)), 82%); flex-direction: column; align-items: flex-end; gap: 8px; display: flex; }
.dci-umsg-bubble { background: var(--dsw-specific-bubble, color-mix(in srgb, currentColor 6%, transparent)); border-radius: var(--dsw-radius-xl, 20px); max-width: 100%; font-size: var(--dsh-content-font-size, 14px); line-height: calc(22px + var(--dsh-content-font-delta, 0px)); color: var(--dsw-alias-label-primary, inherit); white-space: pre-wrap; word-break: break-word; padding: 10px 16px; }
.dci-umsg-refsum { color: var(--dsw-alias-label-tertiary, currentColor); font-size: var(--dsh-content-font-size-secondary, 13px); line-height: calc(18px + var(--dsh-content-font-delta-secondary, 0px)); -webkit-user-select: none; user-select: none; }
.dci-umsg-attrow { flex-wrap: wrap; justify-content: flex-end; gap: 8px; max-width: 100%; display: flex; -webkit-user-select: none; user-select: none; }
.dci-umsg-file { border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-specific-input-major, transparent); box-sizing: border-box; flex: 0 0 240px; align-items: center; gap: 10px; width: 240px; min-height: 64px; padding: 8px 12px; display: inline-flex; }
.dci-umsg-fileglyph { flex: none; width: 28px; height: 28px; }
.dci-umsg-filecontent { flex-direction: column; flex: 1; min-width: 0; display: flex; }
.dci-umsg-filename { white-space: nowrap; text-overflow: ellipsis; color: var(--dsw-alias-label-primary, inherit); font-size: 14px; font-weight: 500; line-height: 22px; overflow: hidden; }
.dci-umsg-filemeta { white-space: nowrap; text-overflow: ellipsis; color: var(--dsw-alias-label-tertiary, currentColor); font-size: 12px; line-height: 15px; overflow: hidden; }
.dci-umsg-actions { height: calc(28px + var(--dsh-content-font-delta, 0px)); align-items: center; gap: 8px; display: flex; -webkit-user-select: none; user-select: none; }
.dci-umsg-time { font-size: var(--dsh-content-font-size-secondary, 13px); line-height: calc(24px + var(--dsh-content-font-delta, 0px)); color: var(--dsw-alias-label-tertiary, currentColor); white-space: nowrap; padding-right: 12px; }
.dci-umsg-action { width: calc(28px + var(--dsh-content-font-delta, 0px)); height: calc(28px + var(--dsh-content-font-delta, 0px)); border-radius: var(--dsw-radius-sm, 8px); color: var(--dsw-alias-label-tertiary, currentColor); cursor: pointer; background: 0 0; border: none; justify-content: center; align-items: center; padding: 6px; display: inline-flex; }
.dci-umsg-action svg { width: calc(15px + var(--dsh-content-font-delta, 0px)); height: calc(15px + var(--dsh-content-font-delta, 0px)); }
@media (hover: hover) { :is([data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]):has(~ :is([data-chat-flow-kind="user"], [data-chat-flow-kind="steering"])) .dci-umsg-actions { opacity: 0; transition: opacity 80ms; } :is([data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]):hover .dci-umsg-actions, :is([data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]):focus-within .dci-umsg-actions { opacity: 1; } }
.dci-umsg-extra { margin: 8px 0 0; padding: 8px; border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); border-radius: var(--dsw-radius-sm, 8px); font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12px; line-height: 18px; overflow: auto; max-height: 200px; white-space: pre; }
.dci-umsg-md { min-width: 0; overflow-wrap: anywhere; font: var(--dsw-font-markdown-base); color: var(--dsw-alias-label-primary, inherit); white-space: normal; }
.dci-umsg-md strong { font-weight: 600; }
.dci-umsg-md h1 { font: var(--dsw-font-markdown-h1); margin: 32px 0 16px; }
.dci-umsg-md h2 { font: var(--dsw-font-markdown-h2); margin: 32px 0 16px; }
.dci-umsg-md h3 { font: var(--dsw-font-markdown-h3); margin: 32px 0 16px; }
.dci-umsg-md h4 { font: var(--dsw-font-markdown-h4); margin: 16px 0; }
.dci-umsg-md :where(h5, h6) { font: var(--dsw-font-markdown-base-strong); margin: 16px 0; }
.dci-umsg-md :where(h1, h2, h3, h4, h5, h6) strong { font-weight: inherit; }
.dci-umsg-md p { margin: 16px 0; }
.dci-umsg-md :where(h4, h5, h6) + :where(ul, ol) { margin-top: 8px; }
.dci-umsg-md :where(h4, h5, h6):has(+ :where(ul, ol)) { margin-bottom: 8px; }
.dci-umsg-md a { color: var(--dsw-alias-link, var(--dsw-alias-state-business-primary, #4c8dff)); font-weight: 500; transition: box-shadow var(--ds-transition-duration, 150ms) var(--ds-ease-in-out, ease); position: relative; text-decoration: none; border-left: 3px solid rgb(255 255 255 / 0); border-right: 3px solid rgb(255 255 255 / 0); border-top: 2px solid rgb(255 255 255 / 0); border-bottom: 2px solid rgb(255 255 255 / 0); margin-left: -3px; margin-right: -3px; }
.dci-umsg-md a:hover, .dci-umsg-md a:focus, button.dci-umsg-chip:hover, button.dci-umsg-chip:focus { outline: none; text-decoration: underline dotted var(--dsw-alias-link, var(--dsw-alias-state-business-primary, #4c8dff)); text-underline-offset: 3px; }
.dci-umsg-md a:focus-visible, button.dci-umsg-chip:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4c8dff)); }
.dci-umsg-md :where(ul, ol) { margin: 16px 0; padding-left: 18px; }
.dci-umsg-md li:not(:first-child) { margin-top: 6px; }
.dci-umsg-md li > :where(ul, ol) { margin-top: 4px; }
.dci-umsg-md li::marker { line-height: 24px; color: var(--dsw-alias-label-secondary, currentColor); }
.dci-umsg-md :where(ul, ol) ol { list-style-position: inside; padding-left: 0; }
.dci-umsg-md :where(ul, ol) ol li p { display: inline; }
.dci-umsg-md li > p { margin: 8px 0; }
.dci-umsg-md li > *:first-child { margin-top: 0; }
.dci-umsg-md hr { display: block; border: none; height: 0.5px; margin: 32px 0; background: var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-umsg-md blockquote { border-left: 2px solid var(--dsw-alias-label-caption, color-mix(in srgb, currentColor 28%, transparent)); margin: 16px 0 0; padding-left: 14px; }
.dci-umsg-md pre { margin: 16px 0; padding: 16px; font: var(--dsw-font-markdown-code-block, 0.9em/1.5 ui-monospace, monospace); background: var(--dsw-alias-markdown-code-block, color-mix(in srgb, currentColor 6%, transparent)); color: var(--dsw-alias-label-primary, inherit); white-space: pre-wrap; word-break: break-all; overflow-x: auto; border-radius: var(--dsw-radius-lg, 16px); }
.dci-umsg-md pre code { font: inherit; background: none; padding: 0; }
.dci-umsg-md :not(pre) > code { display: inline-flex; align-items: center; box-sizing: border-box; font: var(--dsw-font-markdown-code); font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 0.875em !important; background-color: var(--dsw-alias-markdown-inline-code, var(--dsw-alias-markdown-code-block, color-mix(in srgb, currentColor 6%, transparent))); border: 0.5px solid var(--dsw-alias-border-l1, color-mix(in srgb, currentColor 10%, transparent)); border-radius: var(--dsw-radius-sm, 8px); padding: 0 5px; }
.dci-umsg-md :where(h1, h2, h3, h4, h5, h6) code { font: inherit; font-family: var(--ds-font-family-code, ui-monospace, monospace); }
.dci-umsg-md input[type='checkbox'] { margin: 0 8px 0 0; accent-color: var(--dsw-alias-label-secondary, currentColor); }
.dci-umsg-md img { display: block; max-width: 100%; height: auto; margin: 0; border-radius: var(--dsw-radius-md, 12px); background: var(--dsw-alias-bg-base, transparent); object-fit: contain; }
.dci-umsg-tscroll { max-width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }
.dci-umsg-tscroll table { border-collapse: collapse; width: max-content; max-width: max-content; }
.dci-umsg-tscroll th { text-align: start; padding: 10px 16px; border-bottom: 0.5px solid var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 24%, transparent)); border-top: none; font: var(--dsw-font-markdown-table-head); max-width: min(30vw, 320px); min-width: 100px; }
.dci-umsg-tscroll td { padding: 10px 16px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); font: var(--dsw-font-markdown-table); max-width: min(30vw, 320px); min-width: 100px; }
.dci-umsg-tscroll th:first-child, .dci-umsg-tscroll td:first-child { padding-left: 0; }
.dci-umsg-tscroll td:last-child { padding-right: 0; }
.dci-umsg-tscroll table code { font-size: 11px; }
.dci-umsg-md > :first-child, .dci-umsg-md p:first-child { margin-top: 0 !important; }
.dci-umsg-md > :last-child, .dci-umsg-md p:last-child { margin-bottom: 0 !important; }
.dci-umsg-chip { display: inline; max-width: 100%; margin: 0 2px; color: var(--dsw-alias-state-business-primary, #4c8dff); font-weight: 500; white-space: inherit; overflow-wrap: anywhere; text-align: inherit; }
button.dci-umsg-chip { margin: 0; padding: 0; border: none; background: none; font: inherit; color: var(--dsw-alias-link, var(--dsw-alias-state-business-primary, #4c8dff)); text-decoration: none; cursor: pointer; }
.dci-umsg-chip[data-chip="slash"] { font-family: var(--dsw-font-markdown-code-font-family, var(--ds-font-family-code, ui-monospace, monospace)); }
.dci-umsg-chipicon { width: 1em; height: 1em; margin-right: 4px; vertical-align: -0.125em; }
/* Keyboard focus rings & forced-colors fallback */
.dci-add:focus-visible, .dci-send:focus-visible, .dci-iconbtn:focus-visible, .dci-switch:focus-visible, .dci-gauge-trigger:focus-visible, .dci-modal-close:focus-visible, .dci-btn:focus-visible, .dci-attach-thumb:focus-visible, .dci-attach-arrow:focus-visible, button.dci-attach-body:focus-visible, .dci-umsg-action:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, currentColor)); outline-offset: 2px; }
.dci-item:focus-visible, .dci-cell:focus-visible { outline: none; background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 10%, transparent)); }
@media (forced-colors: active) { .dci-trigger:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; } .dci-font-search:focus, .dci-font-search:focus-visible { outline: 2px solid Highlight; outline-offset: -2px; } }
` + markdownStyles + heavyMarkdownStyles;

export function injectStyles(): () => void {
  if (typeof document === 'undefined' || !document.head) return () => {};
  let tag = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = STYLE_ID;
    document.head.appendChild(tag);
  }
  if (tag.textContent !== CSS) tag.textContent = CSS;
  const owned = tag;
  return () => {
    if (owned.isConnected && document.getElementById(STYLE_ID) === owned) owned.remove();
  };
}
