import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { MenuSurface } from './components/MenuSurface';
import { useMenuAnchor } from './components/useAnchoredOverlay';
import { captureChatFlip } from './float-flip';
import {
  DEFAULT_FONT_FALLBACK, FONT_PRESETS, FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN,
  buildFontStack, extractFontSlots, formatFontFamilyName, importCustomFontFile,
  isCustomFontLoaded, isFontAvailable, querySystemFonts, removeCustomFont,
  splitFontStack, supportsLocalFontPicker, unquoteFontName, useCustomFonts,
} from './fonts';
import { comboFromEvent, formatCombo, hotkeysConflict } from './hotkey';
import type { SlotRegisterOptions } from './host-types';
import { t, useT } from './i18n';
import { IconX, MenuCheck } from './icons';
import { DEFAULT_PREFS, savePrefs, usePrefs, type CodinputPrefs, type Hotkey } from './prefs';
import { errorMessage } from './util';

export const SETTINGS_SECTION_ID = 'codinput';
export const settingsRegistration = (): { options: SlotRegisterOptions; component: unknown } => ({
  options: { name: 'settings.section', id: SETTINGS_SECTION_ID, order: 60, label: () => 'Codinput', registrant: 'dsh-codinput' },
  component: CodinputSettingsSection,
});

const Group = ({ title, children }: { title: string; children: ReactNode }): JSX.Element => (
  <section className="dci-set-group" aria-label={title}>
    <div className="dci-set-groupTitle">{title}</div>
    {children}
  </section>
);

const Row = ({ title, desc, disabled, children }: { title: string; desc?: string; disabled?: boolean; children: ReactNode }): JSX.Element => (
  <div className="dci-set-row" data-disabled={disabled ? 'true' : undefined}>
    <div className="dci-set-rowText">
      <div className="dci-set-title">{title}</div>
      {desc && <div className="dci-set-desc">{desc}</div>}
    </div>
    <div className="dci-set-control">{children}</div>
  </div>
);

const Switch = ({ on, label, disabled, onToggle }: { on: boolean; label: string; disabled?: boolean; onToggle(): void }): JSX.Element => (
  <button type="button" role="switch" className="dci-switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onToggle} />
);

function Selector(p: { value: string; options: readonly { value: string; label: string }[]; onChange(v: string): void; ariaLabel: string }): JSX.Element {
  const { ref, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
  return (
    <>
      <button ref={ref} type="button" className="dci-set-selector" aria-haspopup="menu" aria-expanded={open} aria-label={p.ariaLabel} onClick={toggle}>
        {p.options.find((o) => o.value === p.value)?.label ?? p.value}
        <IconChevronDownOutlineRegular size={14} />
      </button>
      {open && anchor && (
        <MenuSurface anchor={anchor} initialRect={anchorRect} side="bottom" alignEnd onClose={close} minWidth={200} ariaLabel={p.ariaLabel}>
          {p.options.map((opt) => (
            <button key={opt.value} type="button" className="dci-item" role="menuitemradio" aria-checked={opt.value === p.value} onClick={() => { p.onChange(opt.value); close(); }}>
              <span className="dci-itemLabel">{opt.label}</span>
              {opt.value === p.value && <span className="dci-check" aria-hidden="true"><MenuCheck size={16} /></span>}
            </button>
          ))}
        </MenuSurface>
      )}
    </>
  );
}

const FontSizeStepper = ({ value, onChange }: { value: number; onChange(size: number): void }): JSX.Element => (
  <div className="dci-set-stepper" role="group" aria-label={t('set.fontSize')}>
    <button type="button" className="dci-set-stepBtn" disabled={value <= FONT_SIZE_MIN} aria-label={t('set.fontSizeDec')} onClick={() => onChange(Math.max(FONT_SIZE_MIN, value - 1))}>−</button>
    <button type="button" className="dci-set-stepVal" title={t('set.fontSizeReset')} aria-label={`${value} px, ${t('set.fontSizeReset')}`} onClick={() => onChange(FONT_SIZE_DEFAULT)}>{value} px</button>
    <button type="button" className="dci-set-stepBtn" disabled={value >= FONT_SIZE_MAX} aria-label={t('set.fontSizeInc')} onClick={() => onChange(Math.min(FONT_SIZE_MAX, value + 1))}>+</button>
  </div>
);

function HotkeyRecorder(p: { value: Hotkey; conflictWith?: Hotkey; ariaLabel: string; onChange(v: Hotkey): void }): JSX.Element {
  const [recording, setRecording] = useState(false);
  const [conflict, setConflict] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef(0);
  const propsRef = useRef(p);
  propsRef.current = p;

  const clearTimer = (): void => { if (timerRef.current !== 0) { window.clearTimeout(timerRef.current); timerRef.current = 0; } };
  useEffect(() => clearTimer, []);
  useEffect(() => {
    if (!recording) return undefined;
    const onDown = (e: PointerEvent): void => {
      if (!(btnRef.current && e.target instanceof Node && btnRef.current.contains(e.target))) setRecording(false);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setRecording(false); return; }
      const combo = comboFromEvent(e);
      if (combo === null) return;
      const { conflictWith, onChange } = propsRef.current;
      clearTimer();
      if (conflictWith !== undefined && hotkeysConflict(combo, conflictWith)) {
        setConflict(true);
        timerRef.current = window.setTimeout(() => { timerRef.current = 0; setConflict(false); }, 1500);
        return;
      }
      setConflict(false);
      onChange(combo);
      setRecording(false);
      btnRef.current?.blur();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKeyDown, true); };
  }, [recording]);

  return (
    <>
      <button ref={btnRef} type="button" className="dci-set-selector" data-recording={recording || undefined}
        data-conflict={conflict || undefined} aria-label={p.ariaLabel} onClick={() => setRecording(true)} onBlur={() => setRecording(false)}>
        {recording ? t('set.recording') : formatCombo(p.value)}
      </button>
      <span className="dci-visually-hidden" aria-live="assertive">{conflict ? t('set.hotkeyConflict') : ''}</span>
    </>
  );
}

const FontOption = (p: { label: string; stack: string; active: boolean; badge?: string; onPick(): void }): JSX.Element => (
  <button type="button" className="dci-item dci-font-item" onClick={p.onPick}>
    <span className="dci-itemLabel" style={{ fontFamily: p.stack }}>{p.label}</span>
    {p.badge && <span className="dci-font-badge">{p.badge}</span>}
    {p.active && <span className="dci-check" aria-hidden="true"><MenuCheck size={14} /></span>}
  </button>
);

function FontPicker(p: {
  label: string;
  emptyLabel?: string;
  value: string;
  defaultValue: string;
  onChange(fontName: string): void;
  onStack?(fontStack: string): void;
  onRemoveFont?(fontName: string): void;
}): JSX.Element {
  const customFonts = useCustomFonts();
  const [query, setQuery] = useState('');
  const [systemFonts, setSystemFonts] = useState<readonly string[] | null>(null);
  const [busy, setBusy] = useState<'scan' | 'import' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { ref: btnRef, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setErr(null);
    const raf = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const primary = p.value;
  const primaryLow = primary.toLowerCase();
  const sysLabel = p.emptyLabel || t('set.fontSystemDefault');
  const available = primary === '' || isFontAvailable(primary);
  const trimmed = query.trim();
  const qLow = trimmed.toLowerCase();

  const { custom, presets, sys, exactMatch, firstMatched } = useMemo(() => {
    const fc = customFonts.filter((c) => !qLow || c.name.toLowerCase().includes(qLow));
    const sp = FONT_PRESETS.filter((preset) => !qLow || (preset.family ? preset.label : sysLabel).toLowerCase().includes(qLow) || preset.family.toLowerCase().includes(qLow))
      .map((preset, idx) => ({ preset, idx, installed: preset.family !== '' && isFontAvailable(preset.family) }))
      .sort((a, b) => a.preset.id === 'jetbrains-mono' ? -1 : b.preset.id === 'jetbrains-mono' ? 1 : a.installed !== b.installed ? (a.installed ? -1 : 1) : a.idx - b.idx);
    let fs: string[] | null = null;
    if (systemFonts) {
      const seen = new Set([...FONT_PRESETS.map((preset) => preset.family.toLowerCase()).filter(Boolean), ...customFonts.map((c) => c.name.toLowerCase())]);
      fs = systemFonts.filter((n) => { const low = n.toLowerCase(); return !seen.has(low) && (!qLow || low.includes(qLow)); });
    }
    const exact = !trimmed
      || customFonts.some((c) => c.name.toLowerCase() === qLow)
      || FONT_PRESETS.some((preset) => preset.family ? (preset.family.toLowerCase() === qLow || preset.label.toLowerCase() === qLow) : sysLabel.toLowerCase() === qLow)
      || Boolean(systemFonts?.some((s) => s.toLowerCase() === qLow));
    return { custom: fc, presets: sp, sys: fs, exactMatch: exact, firstMatched: fc[0]?.name ?? sp[0]?.preset.family ?? fs?.[0] ?? null };
  }, [customFonts, systemFonts, trimmed, qLow, sysLabel]);

  const applyFont = (raw: string, allowStack = false): void => {
    if (allowStack && p.onStack && splitFontStack(raw).length > 1) {
      p.onStack(raw);
    } else {
      p.onChange(raw === '' ? '' : unquoteFontName(formatFontFamilyName(raw)));
    }
    close();
    setQuery('');
  };
  const handleScan = async (): Promise<void> => {
    if (busy === 'scan') return;
    setBusy('scan');
    setErr(null);
    const res = await querySystemFonts();
    setBusy(null);
    if (res.ok) setSystemFonts(res.fonts);
    else if (res.reason === 'denied') setErr(t('set.fontScanDenied'));
  };
  const handleImport = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('import');
    setErr(null);
    try { applyFont((await importCustomFontFile(file)).name); }
    catch (ex) { setErr(t('set.fontImportFailed', { reason: errorMessage(ex) })); }
    finally { setBusy(null); }
  };
  const handleRemove = async (name: string): Promise<void> => {
    await removeCustomFont(name);
    if (p.onRemoveFont) p.onRemoveFont(name);
    else if (primaryLow === name.toLowerCase()) p.onChange(p.defaultValue);
  };

  return (
    <div className="dci-font-controls">
      <button ref={btnRef} type="button" className="dci-set-selector dci-font-trigger" aria-haspopup="dialog" aria-expanded={open} aria-label={p.label} onClick={toggle}>
        <span className="dci-font-dot" data-status={available ? 'ok' : 'warn'} aria-hidden="true" />
        <span className="dci-font-triggerLabel" style={{ fontFamily: primary === '' ? DEFAULT_FONT_FALLBACK : buildFontStack(primary) }}>{primary || sysLabel}</span>
        <IconChevronDownOutlineRegular size={14} />
      </button>
      {primary !== p.defaultValue && (
        <button type="button" className="dci-font-reset" aria-label={t('set.fontReset')} title={t('set.fontReset')} onClick={() => p.onChange(p.defaultValue)}><IconX size={14} /></button>
      )}
      {open && anchor && (
        <MenuSurface anchor={anchor} initialRect={anchorRect} side="bottom" alignEnd onClose={close} minWidth={320} wrapViewport={false} role="dialog" ariaLabel={p.label}>
          <div role="search" className="dci-font-menuHead">
            <input
              ref={searchRef} type="search" className="dci-font-search" value={query}
              placeholder={t('set.fontSearchPlaceholder')} aria-label={t('set.fontSearchPlaceholder')}
              autoCorrect="off" autoCapitalize="none" spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && trimmed) { e.preventDefault(); applyFont(firstMatched ?? trimmed, firstMatched === null); } }}
            />
          </div>
          <div className="dci-viewport">
            {!exactMatch && (
              <button type="button" className="dci-item dci-font-item" onClick={() => applyFont(trimmed, true)}>
                <span className="dci-itemLabel">{t('set.fontUseCustom', { name: trimmed })}</span>
              </button>
            )}
            {custom.length > 0 && <div className="dci-font-groupLabel">{t('set.fontGroupImported')}</div>}
            {custom.map((meta) => (
              <div key={meta.name} className="dci-font-itemRow">
                <FontOption label={meta.name} stack={buildFontStack(meta.name)} active={primaryLow === meta.name.toLowerCase()} badge={t('set.fontLocalTag')} onPick={() => applyFont(meta.name)} />
                <button type="button" className="dci-font-del" aria-label={t('set.fontRemove', { name: meta.name })}
                  title={t('set.fontRemove', { name: meta.name })} onClick={() => void handleRemove(meta.name)}><IconX size={13} /></button>
              </div>
            ))}
            {presets.length > 0 && <div className="dci-font-groupLabel">{t('set.fontGroupPresets')}</div>}
            {presets.map(({ preset, installed }) => {
              const isSys = preset.family === '';
              return <FontOption key={preset.id} label={isSys ? sysLabel : preset.label}
                stack={isSys ? DEFAULT_FONT_FALLBACK : buildFontStack(preset.family)} onPick={() => applyFont(preset.family)}
                active={isSys ? primary === '' : primaryLow === preset.family.toLowerCase()} badge={!isSys && installed ? t('set.fontInstalled') : undefined} />;
            })}
            {supportsLocalFontPicker() && <div className="dci-font-groupLabel">{t('set.fontGroupSystem')}</div>}
            {supportsLocalFontPicker() && (sys === null ? (
              <button type="button" className="dci-item dci-font-item" disabled={busy === 'scan'} onClick={() => void handleScan()}>
                <span className="dci-itemLabel">{busy === 'scan' ? t('set.fontScanning') : t('set.fontScan')}</span>
              </button>
            ) : sys.map((n) => <FontOption key={n} label={n} stack={buildFontStack(n)} active={primaryLow === n.toLowerCase()} onPick={() => applyFont(n)} />))}
          </div>
          <div className="dci-font-menuFoot">
            <input ref={fileRef} type="file" accept=".woff2,.ttf,.otf" tabIndex={-1} aria-hidden="true" className="dci-visually-hidden" onChange={(e) => void handleImport(e)} />
            <button type="button" className="dci-font-importBtn" disabled={busy === 'import'} onClick={() => fileRef.current?.click()}>{t('set.fontImport')}</button>
            {err && <div className="dci-font-err" role="status" aria-live="polite">{err}</div>}
          </div>
        </MenuSurface>
      )}
    </div>
  );
}

const LITERAL_SAMPLE_STYLE = {
  fontVariantLigatures: 'none',
  fontFeatureSettings: '"liga" 0, "calt" 0, "clig" 0, "dlig" 0, "hlig" 0',
} as const;
const LIGATURE_SAMPLE_STYLE = {
  fontVariantLigatures: 'normal',
  fontFeatureSettings: '"calt" 1, "liga" 1',
} as const;

function FontLivePreview({ fontFamily, primaryFont, fallbackFont, fontSize, ligatures }: { fontFamily: string; primaryFont: string; fallbackFont: string; fontSize: number; ligatures: boolean }): JSX.Element {
  useCustomFonts();
  const statusOf = (name: string): string =>
    name === '' ? `✓ ${t('set.fontStatusSystem')}`
      : isCustomFontLoaded(name) ? `✓ ${t('set.fontStatusLocal', { name })}`
        : isFontAvailable(name) ? `✓ ${t('set.fontStatusLoaded', { name })}`
          : `⚠ ${t('set.fontStatusFallback', { name })}`;
  const status = `${statusOf(primaryFont)}${fallbackFont ? ` | ${statusOf(fallbackFont)}` : ''}`;
  const available = (primaryFont === '' || isFontAvailable(primaryFont)) && (fallbackFont === '' || isFontAvailable(fallbackFont));
  const sampleBase = { fontFamily, fontSize: `${fontSize}px` };
  return (
    <div className="dci-font-preview">
      <div className="dci-font-sampleGroup">
        <div className="dci-font-sampleItem">
          <span className="dci-font-sampleTag">{t('set.fontSampleLiteral')}</span>
          <div className="dci-font-sample" style={{ ...sampleBase, ...LITERAL_SAMPLE_STYLE }}>
            const fn = (a, b) =&gt; a !== b &amp;&amp; a &gt;= 0; // 0O 1lI
          </div>
        </div>
        <div className="dci-font-sampleItem">
          <span className="dci-font-sampleTag" data-active={ligatures ? 'true' : undefined}>
            {t(ligatures ? 'set.fontSampleLigatureOn' : 'set.fontSampleLigatureOff')}
          </span>
          <div className="dci-font-sample" style={{ ...sampleBase, ...(ligatures ? LIGATURE_SAMPLE_STYLE : LITERAL_SAMPLE_STYLE) }}>
            a =&gt; b !== c &amp;&amp; x &gt;= 0 -&gt; 你好世界，Codinput · 1234567890
          </div>
        </div>
      </div>
      <div className="dci-font-meta">
        <span className="dci-font-status" data-status={available ? 'ok' : 'warn'}>{status}</span>
        <span className="dci-font-stack" title={fontFamily}>{fontFamily}</span>
      </div>
    </div>
  );
}

const HOTKEY_ROWS = [
  ['sendHotkey', 'lineBreakHotkey', 'set.sendKey', 'set.sendKeyDesc'],
  ['lineBreakHotkey', 'sendHotkey', 'set.lineBreakKey', 'set.lineBreakKeyDesc'],
] as const;

export function CodinputSettingsSection(): JSX.Element {
  const prefs = usePrefs();
  useT();
  const update = (patch: Partial<CodinputPrefs>): void => { savePrefs(patch); };
  const handleRemoveCustomFont = (name: string): void => {
    const low = name.toLowerCase();
    const patch: Partial<CodinputPrefs> = {};
    if (prefs.primaryFont.toLowerCase() === low) patch.primaryFont = DEFAULT_PREFS.primaryFont;
    if (prefs.fallbackFont.toLowerCase() === low) patch.fallbackFont = DEFAULT_PREFS.fallbackFont;
    if (Object.keys(patch).length > 0) update(patch);
  };
  const toggleRow = (key: 'enabled' | 'lineNumbers' | 'float3d' | 'previewMono' | 'ligatures' | 'userMarkdown' | 'userMessageMono', titleKey: Parameters<typeof t>[0], descKey: Parameters<typeof t>[0], disabled = false): JSX.Element => (
    <Row key={key} title={t(titleKey)} desc={t(descKey)} disabled={disabled}>
      <Switch on={prefs[key]} label={t(titleKey)} disabled={disabled} onToggle={() => update({ [key]: !prefs[key] })} />
    </Row>
  );
  return (
    <div className="dci-settings">
      <Group title={t('set.groupGeneral')}>
        {toggleRow('enabled', 'set.enabled', 'set.enabledDesc')}
        <Row title={t('set.defaultView')} desc={t('set.defaultViewDesc')}>
          <Selector
            value={prefs.defaultLive ? 'live' : prefs.defaultEdit && prefs.defaultPreview ? 'split' : prefs.defaultPreview ? 'preview' : 'edit'}
            ariaLabel={t('set.defaultView')}
            onChange={(v) => update({
              defaultLive: v === 'live',
              defaultEdit: v !== 'preview',
              defaultPreview: v === 'split' || v === 'preview',
            })}
            options={[
              { value: 'edit', label: t('head.editOnly') },
              { value: 'live', label: t('head.liveOnly') },
              { value: 'split', label: t('head.split') },
              { value: 'preview', label: t('head.previewOnly') },
            ]}
          />
        </Row>
        {toggleRow('float3d', 'set.float3d', 'set.float3dDesc')}
      </Group>

      <Group title={t('set.groupEditor')}>
        {toggleRow('lineNumbers', 'set.lineNumbers', 'set.lineNumbersDesc')}
        <div className="dci-font-block">
          <Row title={t('set.fontPrimary')} desc={t('set.fontPrimaryDesc')}>
            <FontPicker
              label={t('set.fontPrimary')}
              value={prefs.primaryFont}
              defaultValue={DEFAULT_PREFS.primaryFont}
              onChange={(primaryFont) => update({ primaryFont })}
              onRemoveFont={handleRemoveCustomFont}
              onStack={(stack) => {
                const [first, second] = extractFontSlots(stack);
                update({ primaryFont: first, fallbackFont: second });
              }}
            />
          </Row>
          <Row title={t('set.fontFallback')} desc={t('set.fontFallbackDesc')}>
            <FontPicker
              label={t('set.fontFallback')}
              emptyLabel={t('set.fontFallbackNone')}
              value={prefs.fallbackFont}
              defaultValue={DEFAULT_PREFS.fallbackFont}
              onChange={(fallbackFont) => update({ fallbackFont })}
              onRemoveFont={handleRemoveCustomFont}
              onStack={(stack) => update({ fallbackFont: extractFontSlots(stack)[0] })}
            />
          </Row>
          <FontLivePreview fontFamily={prefs.fontFamily} primaryFont={prefs.primaryFont} fallbackFont={prefs.fallbackFont} fontSize={prefs.fontSize} ligatures={prefs.ligatures} />
        </div>
        <Row title={t('set.fontSize')} desc={t('set.fontSizeDesc')}>
          <FontSizeStepper value={prefs.fontSize} onChange={(fontSize) => update({ fontSize })} />
        </Row>
      </Group>

      <Group title={t('set.groupMarkdown')}>
        {toggleRow('previewMono', 'set.previewMono', 'set.previewMonoDesc')}
        {toggleRow('ligatures', 'set.ligatures', 'set.ligaturesDesc')}
      </Group>

      <Group title={t('set.groupUserMsg')}>
        {toggleRow('userMarkdown', 'set.userMarkdown', 'set.userMarkdownDesc')}
        {toggleRow('userMessageMono', 'set.userMessageMono', 'set.userMessageMonoDesc', !prefs.userMarkdown)}
      </Group>

      <Group title={t('set.groupHotkeys')}>
        {HOTKEY_ROWS.map(([key, otherKey, titleKey, descKey]) => (
          <Row key={key} title={t(titleKey)} desc={t(descKey)}>
            <HotkeyRecorder value={prefs[key]} conflictWith={prefs[otherKey]} ariaLabel={t(titleKey)} onChange={(v) => update({ [key]: v })} />
          </Row>
        ))}
        <Row title={t('set.reset')} desc={t('set.resetAll')}>
          <button type="button" className="dci-set-selector" onClick={() => { if (prefs.mode !== DEFAULT_PREFS.mode) captureChatFlip(); savePrefs({ ...DEFAULT_PREFS }); }}>{t('set.resetAction')}</button>
        </Row>
      </Group>
    </div>
  );
}
