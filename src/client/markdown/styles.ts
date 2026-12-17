/** Markdown 管线基础样式：预览面板排版 + `.dci-md` 扩展块样式（callout / 脚注 / 高亮 / wikilink）。 */
export const markdownStyles = `
.dci-preview { flex: 1 1 100%; min-width: 0; box-sizing: border-box; overflow: auto; padding: 8px 14px 10px; font-size: var(--dci-font-size, 13px); line-height: 1.65; }
.dci-preview h1, .dci-preview h2, .dci-preview h3, .dci-preview h4 { margin: 0.7em 0 0.35em; line-height: 1.3; }
.dci-preview h1 { font-size: 1.35em; }
.dci-preview h2 { font-size: 1.2em; }
.dci-preview h3 { font-size: 1.08em; }
.dci-preview p { margin: 0.45em 0; }
.dci-preview ul, .dci-preview ol { margin: 0.45em 0; padding-left: 1.5em; }
.dci-preview code { font-family: inherit; background: color-mix(in srgb, currentColor 9%, transparent); border-radius: 4px; padding: 0.1em 0.35em; font-size: 0.92em; }
.dci-preview pre { background: color-mix(in srgb, currentColor 7%, transparent); border-radius: 8px; padding: 10px 12px; overflow-x: auto; }
.dci-preview pre code { background: transparent; padding: 0; }
.dci-preview blockquote { margin: 0.5em 0; padding: 0.1em 0.9em; border-left: 3px solid color-mix(in srgb, currentColor 22%, transparent); opacity: 0.85; }
.dci-preview table { border-collapse: collapse; margin: 0.6em 0; }
.dci-preview th, .dci-preview td { border: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding: 4px 9px; }
.dci-preview th { background: color-mix(in srgb, currentColor 5%, transparent); font-weight: 600; }
.dci-preview a { color: var(--dsw-alias-link, #4c8dff); }
.dci-preview img { max-width: 100%; }
.dci-preview hr { border: none; border-top: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
.dci-md { min-width: 0; }
.dci-md[data-mono='true'], .dci-preview .dci-md[data-mono='true'] :not(pre) > code, .dci-umsg-md[data-mono='true'] :not(pre) > code, .dci-umsg-md[data-mono='true'] :is(h1, h2, h3, h4, h5, h6), .dci-umsg-md[data-mono='true'] .dci-umsg-tscroll :is(th, td) { font-family: var(--dci-font-family, 'JetBrains Mono', var(--ds-font-family-code, ui-monospace, monospace)); }
.dci-md[data-mono='true'] pre { font-family: var(--ds-font-family-code, ui-monospace, monospace); }
.dci-md[data-lig='true'], .dci-preview .dci-md[data-lig='true'] :not(pre) > code, .dci-umsg-md[data-lig='true'] :not(pre) > code, .dci-umsg-md[data-lig='true'] :is(h1, h2, h3, h4, h5, h6), .dci-umsg-md[data-lig='true'] .dci-umsg-tscroll :is(th, td) { font-variant-ligatures: normal; font-feature-settings: 'calt' 1, 'liga' 1; }
.dci-md:not([data-lig='true']), .dci-preview .dci-md:not([data-lig='true']) :not(pre) > code, .dci-umsg-md:not([data-lig='true']) :not(pre) > code { font-variant-ligatures: none; font-feature-settings: 'liga' 0, 'calt' 0, 'clig' 0, 'dlig' 0, 'hlig' 0; }
.dci-md :is(.dci-md-codeblock, pre, .dci-md-embed) { font-variant-ligatures: normal; font-feature-settings: normal; }
.dci-md img { max-width: 100%; height: auto; cursor: zoom-in; }
.dci-md li:has(> input[type='checkbox']) { list-style: none; }
.dci-md li > input[type='checkbox'] { width: 14px; height: 14px; margin: 0 6px 0 0; vertical-align: -2px; accent-color: var(--dsw-alias-label-secondary, currentColor); }
.dci-md ul:has(> li > input[type='checkbox']) { padding-left: 4px; }
.dci-md :is(th, td)[align='center'] { text-align: center; }
.dci-md :is(th, td)[align='right'] { text-align: right; }
.dci-md :is(th, td)[align='left'] { text-align: left; }
.dci-md mark { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d9a400) 34%, transparent); color: inherit; border-radius: 3px; padding: 0 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.dci-md .dci-md-wikilink { display: inline; max-width: 100%; margin: 0 2px; padding: 0 4px; font: inherit; font-weight: 500; color: var(--dsw-alias-state-business-primary, #4c8dff); cursor: copy; white-space: normal; overflow-wrap: anywhere; border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 32%, transparent); border-radius: var(--dsw-radius-sm, 6px); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 10%, transparent); }
.dci-md .dci-md-wikilink:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 18%, transparent); }
.dci-md .dci-md-wikilink:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4c8dff)); outline-offset: 2px; }
.dci-md .dci-md-wikilink[data-dci-copied='true'] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8dff) 26%, transparent); }
.dci-md .dci-md-embed { display: inline; padding: 0 4px; font-family: var(--ds-font-family-code, monospace); font-size: 0.9em; color: var(--dsw-alias-markdown-placeholder, var(--dsw-alias-label-tertiary, currentColor)); background: var(--dsw-alias-markdown-code-block, color-mix(in srgb, currentColor 8%, transparent)); border-radius: var(--dsw-radius-sm, 6px); }
.dci-md span[data-dci-wire] { color: var(--dsw-alias-state-business-primary, #4c8dff); font-weight: 500; }
.dci-md .dci-md-callout { --dci-md-accent-hue: var(--dsw-alias-state-business-primary, #4c8dff); --dci-md-accent: color-mix(in srgb, var(--dci-md-accent-hue) 55%, var(--dsw-alias-label-primary, currentColor) 45%); margin: 14px 0; padding: 8px 12px; border-left: 3px solid var(--dci-md-accent); border-radius: var(--dsw-radius-sm, 6px); background: color-mix(in srgb, var(--dci-md-accent) 9%, transparent); color: var(--dsw-alias-label-primary, inherit); }
.dci-md .dci-md-callout[data-family='green'] { --dci-md-accent-hue: var(--dsw-alias-state-success-primary, #2f9e6e); }
.dci-md .dci-md-callout[data-family='amber'] { --dci-md-accent-hue: var(--dsw-alias-state-warn-primary, #d9a400); }
.dci-md .dci-md-callout[data-family='red'] { --dci-md-accent-hue: var(--dsw-alias-state-error-primary, #e5484d); }
.dci-md .dci-md-callout[data-family='purple'] { --dci-md-accent-hue: #8b7cf6; }
.dci-md .dci-md-callout[data-family='gray'] { --dci-md-accent-hue: var(--dsw-alias-label-secondary, currentColor); }
.dci-md .dci-md-callout-head { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dci-md-accent); font-weight: 600; line-height: 24px; }
.dci-md .dci-md-callout-label { min-width: 0; overflow-wrap: anywhere; }
.dci-md .dci-md-callout-body { margin-top: 2px; }
.dci-md .dci-md-callout-body > :first-child { margin-top: 0; }
.dci-md .dci-md-callout-body > :last-child { margin-bottom: 0; }
.dci-md details.dci-md-callout > summary { list-style: none; cursor: pointer; }
.dci-md details.dci-md-callout > summary::-webkit-details-marker { display: none; }
.dci-md .dci-md-callout-chevron { flex: none; width: 14px; height: 14px; margin-left: auto; opacity: 0.72; background-color: currentColor; transition: transform 0.14s ease, opacity 0.14s ease; -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 18 6-6-6-6'/%3E%3C/svg%3E") center / 14px 14px no-repeat; mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 18 6-6-6-6'/%3E%3C/svg%3E") center / 14px 14px no-repeat; }
.dci-md details.dci-md-callout > summary:hover .dci-md-callout-chevron { opacity: 1; }
.dci-md details.dci-md-callout[open] > summary .dci-md-callout-chevron { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .dci-md .dci-md-callout-chevron { transition: none; } }
.dci-md .dci-md-callout-icon { --dci-md-icon: none; flex: none; width: 16px; height: 16px; background-color: currentColor; -webkit-mask: var(--dci-md-icon) center / 16px 16px no-repeat; mask: var(--dci-md-icon) center / 16px 16px no-repeat; }
.dci-md .dci-md-callout-icon[data-icon='pencil'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'/%3E%3Cpath d='m15 5 4 4'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='info'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpath d='M12 16v-4'/%3E%3Cpath d='M12 8h.01'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='bulb'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5'/%3E%3Cpath d='M9 18h6'/%3E%3Cpath d='M10 22h4'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='check-circle'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21.801 10A10 10 0 1 1 17 3.335'/%3E%3Cpath d='m9 11 3 3L22 4'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='check-square'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m9 11 3 3L22 4'/%3E%3Cpath d='M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='alert-triangle'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3'/%3E%3Cpath d='M12 9v4'/%3E%3Cpath d='M12 17h.01'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='x-octagon'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.586 16.726A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2h6.624a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586z'/%3E%3Cpath d='m15 9-6 6'/%3E%3Cpath d='m9 9 6 6'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='help-circle'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpath d='M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'/%3E%3Cpath d='M12 17h.01'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='quote'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'/%3E%3Cpath d='M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='list'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 6h.01'/%3E%3Cpath d='M3 12h.01'/%3E%3Cpath d='M3 18h.01'/%3E%3Cpath d='M8 6h13'/%3E%3Cpath d='M8 12h13'/%3E%3Cpath d='M8 18h13'/%3E%3C/svg%3E"); }
.dci-md .dci-md-callout-icon[data-icon='flame'] { --dci-md-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z'/%3E%3C/svg%3E"); }
.dci-md .dci-md-fnref { font-size: 0.72em; line-height: 0; vertical-align: super; }
.dci-md .dci-md-fnref a { padding: 0 1px; color: var(--dsw-alias-state-business-primary, #4c8dff); font-weight: 600; text-decoration: none; }
.dci-md .dci-md-fnref a:hover, .dci-md .dci-md-fnback:hover { text-decoration: underline; }
.dci-md .dci-md-footnotes { margin-top: 20px; padding-top: 10px; border-top: 0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 14%, transparent)); font-size: 0.9em; color: var(--dsw-alias-label-secondary, inherit); }
.dci-md .dci-md-fnlist { margin: 0; padding: 0; list-style: none; }
.dci-md .dci-md-fnitem { position: relative; margin: 6px 0; }
.dci-md .dci-md-fnnum { margin-right: 6px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary, currentColor); user-select: none; }
.dci-md .dci-md-fnitem > :is(p, div) { display: inline; margin: 0; }
.dci-md .dci-md-fnback { margin-left: 4px; color: var(--dsw-alias-state-business-primary, #4c8dff); font-size: 0.9em; text-decoration: none; }
`;
