/**
 * 主输入卡片、编辑器容器、工具行与草稿附件轨样式（与官方 InputBar / AttachmentRail 对齐）。
 */
export const composerStyles = `
/* ===== 拖文件入卡片：落区提示（粘贴/拖入附件入口）===== */
.dci-card[data-drop] { outline: 2px solid var(--dsw-alias-state-business-primary, currentColor); outline-offset: -2px; }

/* ===== 侧栏重复标签提示（同会话第二个 Codinput 标签不渲染第二个编辑面）===== */
.dci-side-notice { box-sizing: border-box; width: 100%; padding: 24px 16px; text-align: center;
  color: var(--dsw-alias-label-tertiary, currentColor); font-size: 13px; line-height: 20px; }

/* ===== 官方卡片（InputBar .card）：编辑器+预览+工具行合入一张卡 ===== */
.dci-surface { display: flex; flex-direction: column; gap: 6px; min-width: 0; color: inherit; }
.dci-card { box-sizing: border-box; width: 100%; max-width: var(--dsh-composer-card-max-width, 760px); margin-inline: auto;
  background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 4%, transparent));
  box-shadow: var(--dsw-elevation-soft, none); font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  border: 0; border-radius: var(--dsw-radius-panel, 22px); flex-direction: column; gap: 0; padding-top: 2px; display: flex; position: relative; min-width: 0; }

/* 主输入根壳（CodinputBar 原位容器） */
.dci-bar-root { display: flex; flex-direction: column; align-items: center; width: 100%; min-width: 0;
  box-sizing: border-box; padding: 0 var(--dsh-composer-side-clearance, 0px) 4px; color: inherit; }
.dci-bar-root:empty { display: none; }
.dci-surface:not([data-side]):not([data-float]) { width: 100%; align-items: center; gap: 0; }

/* 卡片边缘调节把手 */
.dci-rip { position: absolute; z-index: 60; touch-action: none; }
.dci-rip[data-axis="y"] { left: 12px; right: 12px; height: 9px; cursor: ns-resize; }
.dci-rip[data-axis="y"][data-side="top"] { top: -4px; }
.dci-rip::after { content: ''; position: absolute; inset: 0; margin: auto; border-radius: 3px; background: transparent; transition: background 0.12s; }
.dci-rip[data-axis="y"]::after { height: 3px; width: 44px; }
.dci-rip:hover::after, .dci-rip[data-dragging="true"]::after { background: var(--dsw-alias-state-business-primary, currentColor); }
.dci-accessory { position: relative; align-items: center; gap: 2px; padding: 2px 12px 0; display: flex; }
.dci-accessory .dci-iconbtn { position: relative; z-index: 1; }
.dci-iconbtn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px;
  background: transparent; color: inherit; opacity: 0.62; cursor: pointer;
}
.dci-iconbtn:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); }
.dci-iconbtn[data-on="true"] { opacity: 1; background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-iconbtn:disabled { opacity: 0.3; cursor: default; background: transparent; }

/* ===== 编辑区（无框，由卡片承担外观）===== */
.dci-body { position: relative; display: flex; gap: 0; min-height: 30px; max-height: var(--dci-body-max, 46vh); overflow: hidden; }
.dci-body[data-resized="true"] { height: var(--dci-body-h); min-height: 0; }
.dci-rip[data-dragging="true"] ~ .dci-body { height: var(--dci-body-h, auto); min-height: 0; }
.dci-body[data-split="true"] { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: minmax(0, 1fr); }
.dci-body[data-split="true"] > * { min-height: 0; }
.dci-body[data-split="true"] .dci-preview { scrollbar-width: none; }
.dci-body[data-split="true"] .dci-preview::-webkit-scrollbar { display: none; }
.dci-body[data-split="true"] .dci-editor-wrap { border-right: 1px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent)); }
.dci-body[data-split="true"] .dci-preview { will-change: transform; }
.dci-editor-wrap { position: relative; flex: 1 1 100%; min-width: 0; box-sizing: border-box; display: flex; flex-direction: column; }
.dci-cm-host { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }

/* ===== 工具行（官方 0.2.2 InputBar .row / .tools / .modes / .trailing 逐值）===== */
.dci-row { flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; min-width: 0; padding: 2px 8px 6px;
  display: flex; container-type: inline-size;
  --dci-model-icon: url("data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2016%2016'%20fill%3D'none'%20stroke-width%3D'1'%3E%3Cpath%20d%3D'M7.8667%200.349609C8.96906%200.349634%2010.0601%200.481272%2011.0317%200.735352C11.9973%200.987845%2012.8453%201.362%2013.4644%201.84766C14.0744%202.32629%2014.507%202.95539%2014.5161%203.69336H14.5171V8.53516C14.0843%208.32076%2013.6108%208.17679%2013.1108%208.11816C13.1831%207.96848%2013.2162%207.82856%2013.2163%207.70312V5.76758C12.6269%206.16618%2011.8739%206.47995%2011.0317%206.7002C10.0602%206.95423%208.96896%207.08494%207.8667%207.08496C6.76461%207.08493%205.67411%206.95415%204.70264%206.7002C3.85994%206.48006%203.10694%206.1662%202.51709%205.76758V7.70312L2.521%207.78418C2.56374%208.19554%202.93361%208.74414%203.91357%209.23145C4.9281%209.73585%206.35004%2010.0371%207.8667%2010.0371C8.26373%2010.0371%208.6543%2010.0141%209.03271%209.97461C8.75596%2010.3799%208.54664%2010.8349%208.42041%2011.3232C8.23666%2011.3313%208.0518%2011.3369%207.8667%2011.3369C6.20108%2011.3369%204.57025%2011.01%203.33447%2010.3955C3.04163%2010.2499%202.76658%2010.0836%202.51709%209.90039V11.6738C2.51728%2012.1379%202.88589%2012.7556%203.92236%2013.292C4.93457%2013.8157%206.35342%2014.1289%207.8667%2014.1289C8.12318%2014.1289%208.37694%2014.1161%208.62646%2014.0986C8.82021%2014.5535%209.08999%2014.9682%209.41943%2015.3271C8.91285%2015.3934%208.39149%2015.4287%207.8667%2015.4287C6.19761%2015.4287%204.56379%2015.0869%203.32568%2014.4463C2.11244%2013.8185%201.21649%2012.8562%201.21631%2011.6738V3.76367C1.21595%203.74853%201.21438%203.733%201.21436%203.71777C1.21436%202.96917%201.65103%202.33053%202.26807%201.84668C2.88747%201.36112%203.73675%200.987685%204.70264%200.735352C5.67413%200.481376%206.76457%200.349636%207.8667%200.349609ZM7.8667%201.65039C6.86269%201.65042%205.88326%201.77028%205.03076%201.99316C4.17183%202.2176%203.50421%202.52956%203.06982%202.87012C2.65043%203.19909%202.52622%203.48898%202.51709%203.69336V3.74414C2.52719%203.94845%202.65185%204.23772%203.06982%204.56543C3.50425%204.90601%204.17172%205.21795%205.03076%205.44238C5.88326%205.66527%206.8627%205.78513%207.8667%205.78516C8.8707%205.78513%209.85015%205.66525%2010.7026%205.44238C11.5611%205.21787%2012.2286%204.9049%2012.6626%204.56445C13.0982%204.22252%2013.2163%203.9231%2013.2163%203.71777L13.2104%203.63574C13.1818%203.43623%2013.044%203.16941%2012.6626%202.87012C12.2286%202.52957%2011.5614%202.21773%2010.7026%201.99316C9.85009%201.77025%208.8708%201.65041%207.8667%201.65039Z'%20fill%3D'%23fff'%2F%3E%3Cpath%20d%3D'M12.8936%2010.0361L13.2061%2010.5566C13.2296%2010.5959%2013.2651%2010.6562%2013.3027%2010.707C13.3469%2010.7666%2013.4148%2010.8431%2013.5195%2010.9023C13.6244%2010.9617%2013.725%2010.9801%2013.7988%2010.9873C13.8619%2010.9934%2013.9318%2010.9932%2013.9775%2010.9932H14.6162L14.8896%2011.4502L14.5947%2011.9443C14.5698%2011.9859%2014.5312%2012.0483%2014.5029%2012.1084C14.4781%2012.1611%2014.4514%2012.2312%2014.4395%2012.3164L14.4326%2012.4072L14.4395%2012.4971C14.4514%2012.5825%2014.4781%2012.6532%2014.5029%2012.7061C14.5312%2012.7661%2014.5689%2012.8287%2014.5938%2012.8701L14.8896%2013.3633L14.6162%2013.8213H13.9775C13.9318%2013.8213%2013.8619%2013.821%2013.7988%2013.8271C13.7433%2013.8326%2013.6728%2013.8442%2013.5967%2013.875L13.5195%2013.9121C13.4148%2013.9714%2013.3469%2014.0478%2013.3027%2014.1074C13.265%2014.1583%2013.2296%2014.2186%2013.2061%2014.2578L12.8936%2014.7783H12.3115L11.999%2014.2578C11.9755%2014.2186%2011.9401%2014.1583%2011.9023%2014.1074C11.8693%2014.0628%2011.823%2014.0083%2011.7578%2013.959L11.6855%2013.9121L11.6074%2013.875C11.5316%2013.8445%2011.4615%2013.8325%2011.4062%2013.8271C11.3432%2013.821%2011.2733%2013.8213%2011.2275%2013.8213H10.5889L10.3135%2013.3633L10.6104%2012.8701C10.6352%2012.8287%2010.6739%2012.7661%2010.7021%2012.7061C10.7352%2012.6357%2010.7724%2012.534%2010.7725%2012.4072C10.7724%2012.2804%2010.7352%2012.1788%2010.7021%2012.1084C10.6739%2012.0483%2010.6353%2011.9859%2010.6104%2011.9443L10.3135%2011.4502L10.5889%2010.9932H11.2275C11.2733%2010.9932%2011.3432%2010.9934%2011.4062%2010.9873C11.4801%2010.9801%2011.5808%2010.9616%2011.6855%2010.9023C11.7903%2010.843%2011.8582%2010.7666%2011.9023%2010.707C11.94%2010.6562%2011.9755%2010.5959%2011.999%2010.5566L12.3115%2010.0361H12.8936Z'%20stroke%3D'%23fff'%20stroke-miterlimit%3D'10'%2F%3E%3C%2Fsvg%3E"); }
.dci-row[data-model-compact] .dci-trigger[data-model] .dci-triggerLabel,
.dci-row[data-model-compact] .dci-trigger[data-model] .dci-triggerEffort { display: none; }
.dci-row[data-model-compact] .dci-trigger[data-model]::before { content: ''; flex: none; width: 16px; height: 16px;
  background-color: currentColor; -webkit-mask: var(--dci-model-icon) center / 16px 16px no-repeat;
  mask: var(--dci-model-icon) center / 16px 16px no-repeat; }
.dci-tools, .dci-modes, .dci-trailing { align-items: center; min-width: 0; display: flex; }
.dci-tools, .dci-modes { gap: 12px; }
.dci-trailing { flex: none; gap: 12px; margin-left: auto; }
@container (max-width: 560px) { .dci-tools, .dci-modes, .dci-trailing { gap: 8px; } }
.dci-tools[hidden], .dci-standard-controls[hidden] { display: none; }
.dci-trailing-active { flex: 1; margin-left: 0; }

/* 语音输入座位 */
.dci-standard-controls { align-items: center; min-width: 0; gap: 12px; display: flex; }
.dci-voice-seat { flex: none; align-items: center; display: flex; }
.dci-voice-seat-expanded { flex: 1; min-width: 0; }

/* 圆形图标按钮（官方 .add）*/
.dci-add { background: var(--dsw-specific-selector, color-mix(in srgb, currentColor 8%, transparent));
  width: 28px; height: 28px; color: var(--dsw-alias-label-primary, currentColor); cursor: pointer; border: none;
  border-radius: 999px; corner-shape: round; flex: none; place-items: center; display: grid; }
.dci-add:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 14%, transparent)); }
.dci-add:disabled { opacity: 0.5; cursor: default; }

/* 下拉触发（官方 PermissionSelect / ModelSelect .trigger）*/
.dci-trigger { min-width: 0; max-width: 220px; height: 28px; color: var(--dsw-alias-label-secondary, currentColor); cursor: pointer;
  background: transparent; border: none; border-radius: var(--dsw-radius-sm, 24px); outline: none; align-items: center; gap: 4px;
  padding: 0 4px 0 8px; font-size: 13px; font-weight: 500; line-height: 20px; display: inline-flex; }
.dci-trigger[data-model] { font-weight: 400; }
.dci-trigger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent)); }
.dci-trigger:focus-visible { box-shadow: 0 0 0 2px var(--dsw-alias-border-l3, transparent); }
.dci-trigger:disabled { color: var(--dsw-alias-label-dimmed, currentColor); cursor: default; opacity: 0.5; }
.dci-triggerIcon { flex: none; display: inline-flex; }
.dci-triggerIcon svg { width: 14px; height: 14px; }
.dci-triggerLabel { text-overflow: ellipsis; white-space: nowrap; min-width: 0; overflow: hidden; }
.dci-triggerEffort { color: var(--dsw-alias-label-caption, currentColor); flex-shrink: 1000; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dci-chev { color: var(--dsw-alias-label-caption, currentColor); flex: none; transition: transform 0.12s; display: inline-flex; }
.dci-chev[data-open="true"] { transform: rotate(180deg); }

/* 发送（官方 .primary）*/
.dci-send { background: var(--dsw-alias-button-info-fill, color-mix(in srgb, currentColor 85%, transparent)); color: #fff; cursor: pointer;
  border: none; border-radius: 999px; corner-shape: round; flex: none; place-items: center; width: 34px; height: 34px;
  transition: background-color 0.1s; display: grid; transform: translateY(-2px); }
.dci-send:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover, color-mix(in srgb, currentColor 70%, transparent)); }
.dci-send:disabled { opacity: 0.4; cursor: default; }
.dci-send[data-sending]:disabled { opacity: 1; cursor: progress; }
.dci-sending-spinner { animation: 0.8s linear infinite dci-input-sending; }
.dci-continue-icon { transform: scale(1.5); }
@media (prefers-reduced-motion: reduce) { .dci-sending-spinner { animation-duration: 2.4s; } }
@keyframes dci-input-sending { to { transform: rotate(360deg); } }

/* ===== 草稿附件轨（官方 ComposerAttachments/AttachmentRail/FileCard 逐值复刻）===== */
.dci-attach-root { position: relative; min-width: 0; margin: 6px 12px 0; }
.dci-attach-rail { display: flex; align-items: stretch; gap: 10px; overflow: auto hidden;
  scrollbar-width: none; --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, transparent);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, transparent); }
.dci-attach-rail::-webkit-scrollbar { display: none; }
.dci-attach-item { position: relative; flex: none; height: 64px; }
.dci-attach-thumb { box-sizing: border-box; width: 64px; height: 64px; padding: 0; overflow: hidden;
  cursor: zoom-in; border: 0.5px solid var(--dsw-alias-border-l2-darkmode-thin, color-mix(in srgb, currentColor 12%, transparent));
  border-radius: 16px; background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent));
  display: grid; place-items: center; color: var(--dsw-alias-label-tertiary, currentColor); }
.dci-attach-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.dci-attach-remove { position: absolute; top: 4px; right: 4px; z-index: 1; box-sizing: border-box;
  width: 18px; height: 18px; padding: 0; border: none; border-radius: 50%; corner-shape: round;
  background: var(--dsw-alias-button-contrast-fill, rgba(0, 0, 0, 0.72));
  color: var(--dsw-alias-label-primary-inverted, #fff); cursor: pointer; opacity: 0;
  display: grid; place-items: center; transition: opacity 0.2s ease-in-out; }
.dci-attach-item:hover .dci-attach-remove, .dci-attach-remove:focus-visible { opacity: 1; }
@media (pointer: coarse) { .dci-attach-remove { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dci-attach-remove { transition: none; } }
.dci-attach-card { box-sizing: border-box; position: relative; display: inline-flex; align-items: center;
  gap: 10px; width: 240px; height: 64px; padding: 0 12px; text-align: left;
  border: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 12%, transparent));
  border-radius: 16px; background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 4%, transparent)); }
.dci-attach-cardFailed { border-color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-attach-icon { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; color: var(--dsw-alias-label-secondary, currentColor); }
.dci-attach-spinner { box-sizing: border-box; width: 20px; height: 20px; border: 2px solid; border-top-color: transparent;
  border-radius: 50%; corner-shape: round; animation: dci-attach-spin 0.8s linear infinite; }
@keyframes dci-attach-spin { to { transform: rotate(360deg); } }
.dci-attach-body { display: flex; flex-direction: column; flex: 1; min-width: 0; padding: 8px 0; }
button.dci-attach-body { color: inherit; font: inherit; text-align: left; background: none; border: 0; cursor: pointer; }
.dci-attach-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  color: var(--dsw-alias-label-primary, inherit); font-size: 14px; font-weight: 500; line-height: 22px; }
.dci-attach-card:hover .dci-attach-name, .dci-attach-card:focus-within .dci-attach-name { padding-right: 18px; }
.dci-attach-meta { overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  color: var(--dsw-alias-label-tertiary, currentColor); font-size: 12px; line-height: 15px; }
.dci-attach-metaFailed { color: var(--dsw-alias-state-error-primary, #d54941); }
.dci-attach-removeInline { position: absolute; top: 6px; right: 6px; box-sizing: border-box;
  width: 18px; height: 18px; padding: 0; border: none; border-radius: 50%; corner-shape: round;
  background: var(--dsw-alias-button-contrast-fill, rgba(0, 0, 0, 0.72));
  color: var(--dsw-alias-label-primary-inverted, #fff); cursor: pointer; opacity: 0;
  display: inline-flex; align-items: center; justify-content: center; transition: opacity 0.2s ease-in-out; }
.dci-attach-card:hover .dci-attach-removeInline, .dci-attach-removeInline:focus-visible { opacity: 1; }
.dci-attach-cardFailedRemove { background: var(--dsw-alias-state-error-primary, #d54941); color: #fff; opacity: 1; }
.dci-attach-progress { position: absolute; bottom: 5px; left: 12px; right: 12px; height: 2px;
  border-radius: 1px; background: var(--dsw-alias-fill-tertiary, color-mix(in srgb, currentColor 8%, transparent));
  overflow: hidden; }
.dci-attach-item .dci-attach-progress { left: 4px; right: 4px; }
.dci-attach-progressBar { display: block; height: 100%; border-radius: inherit;
  background: var(--dsw-alias-brand-primary, currentColor); animation: dci-attach-progress 1.2s ease-in-out infinite alternate; }
.dci-attach-progress[data-determinate] .dci-attach-progressBar { animation: none; }
@keyframes dci-attach-progress { 0% { transform: translate(-70%); } to { transform: translate(220%); } }
.dci-attach-thumb:not([data-previewable]) { cursor: default; }
.dci-attach-arrow { position: absolute; top: 50%; transform: translateY(-50%); z-index: 2; box-sizing: border-box;
  width: 24px; height: 24px; padding: 0; border: 0; border-radius: 999px; corner-shape: round;
  background: var(--dsw-specific-input-major, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--dsw-alias-label-secondary, currentColor); box-shadow: var(--dsw-elevation-panel, none);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l2-darkmode-thin, transparent);
  cursor: pointer; display: grid; place-items: center; }
.dci-attach-arrow:hover { background: var(--dsw-alias-interactive-bg-hover-solid, color-mix(in srgb, currentColor 14%, transparent)); }
.dci-attach-arrowLeft { left: 4px; }
.dci-attach-arrowRight { right: 4px; }

/* ===== 侧栏形态（dockkit 标签页）===== */
.dci-side-body { position: absolute; inset: 0; min-height: 0; display: flex; flex-direction: column; }
.dci-surface[data-side] { flex: 1 1 auto; min-height: 0; }
.dci-surface[data-side] .dci-card { flex: 1 1 auto; min-height: 0; max-width: none; margin-inline: 0;
  background: transparent; box-shadow: none; border-radius: 0; padding-top: 0; }
.dci-surface[data-side] .dci-rip { display: none; }
.dci-surface[data-side] .dci-accessory { padding: 8px 12px 6px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, transparent); }
.dci-surface[data-side] .dci-body { flex: 1 1 auto; max-height: none; min-height: 0; }
.dci-surface[data-side] .dci-row { padding: 6px 8px; }
`;
