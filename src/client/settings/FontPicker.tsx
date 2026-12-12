/**
 * 编辑器字体选择器与实时预览：预设（已安装置顶）+ 搜索/任意 CSS 栈 + 本机扫描 + 本地字体导入。
 */

import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MenuSurface } from '../components/MenuSurface';
import { useMenuAnchor } from '../components/useAnchoredOverlay';
import {
  DEFAULT_FONT_FALLBACK,
  FONT_PRESETS,
  buildFontStack,
  extractPrimaryFont,
  importCustomFontFile,
  isCustomFontLoaded,
  isFontAvailable,
  querySystemFonts,
  removeCustomFont,
  supportsLocalFontPicker,
  useCustomFonts,
} from '../fonts';
import { t } from '../i18n';
import { IconX, MenuCheck } from '../icons';
import { DEFAULT_PREFS } from '../prefs';
import { errorMessage } from '../util';

export function FontPicker(props: {
  value: string;
  onChange(fontFamily: string): void;
}): JSX.Element {
  const { value, onChange } = props;
  const customFonts = useCustomFonts();
  const [query, setQuery] = useState('');
  const [systemFonts, setSystemFonts] = useState<readonly string[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const { ref: btnRef, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setFeedbackError(null);
    const raf = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const primary = extractPrimaryFont(value);
  const isDefault = value === DEFAULT_PREFS.fontFamily;
  const available = primary === '' ? true : isFontAvailable(primary);
  const triggerLabel = primary || t('set.fontSystemDefault');

  const trimmedQuery = query.trim();
  const qLower = trimmedQuery.toLowerCase();

  const filteredCustom = useMemo(
    () => customFonts.filter((item) => qLower === '' || item.name.toLowerCase().includes(qLower)),
    [customFonts, qLower],
  );

  const sortedPresets = useMemo(() => {
    const matched = FONT_PRESETS.filter((p) => {
      if (qLower === '') return true;
      const display = p.family === '' ? t('set.fontSystemDefault') : p.label;
      return display.toLowerCase().includes(qLower) || p.family.toLowerCase().includes(qLower);
    });
    return matched
      .map((preset, index) => ({
        preset,
        index,
        installed: preset.family === '' ? false : isFontAvailable(preset.family),
      }))
      .sort((a, b) => {
        if (a.preset.id === 'jetbrains-mono') return -1;
        if (b.preset.id === 'jetbrains-mono') return 1;
        if (a.installed !== b.installed) return a.installed ? -1 : 1;
        return a.index - b.index;
      });
  }, [qLower, customFonts]);

  const filteredSystem = useMemo(() => {
    if (!systemFonts) return null;
    const presetSet = new Set(FONT_PRESETS.map((p) => p.family.toLowerCase()).filter(Boolean));
    const customSet = new Set(customFonts.map((c) => c.name.toLowerCase()));
    return systemFonts.filter((name) => {
      const lower = name.toLowerCase();
      if (presetSet.has(lower) || customSet.has(lower)) return false;
      return qLower === '' || lower.includes(qLower);
    });
  }, [systemFonts, customFonts, qLower]);

  const exactMatchExists = useMemo(() => {
    if (trimmedQuery === '') return true;
    const lower = trimmedQuery.toLowerCase();
    if (customFonts.some((c) => c.name.toLowerCase() === lower)) return true;
    if (FONT_PRESETS.some((p) => p.family.toLowerCase() === lower || p.label.toLowerCase() === lower)) return true;
    if (systemFonts?.some((s) => s.toLowerCase() === lower)) return true;
    return false;
  }, [trimmedQuery, customFonts, systemFonts]);

  const applyFont = (rawInput: string): void => {
    onChange(rawInput === '' ? DEFAULT_FONT_FALLBACK : buildFontStack(rawInput));
    close();
    setQuery('');
  };

  const handleScan = async (): Promise<void> => {
    if (scanning) return;
    setScanning(true);
    setFeedbackError(null);
    const res = await querySystemFonts();
    setScanning(false);
    if (res.ok) {
      setSystemFonts(res.fonts);
    } else if (res.reason === 'denied') {
      setFeedbackError(t('set.fontScanDenied'));
    }
  };

  const handleImportChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setFeedbackError(null);
    try {
      const meta = await importCustomFontFile(file);
      onChange(buildFontStack(meta.name));
      close();
      setQuery('');
    } catch (err) {
      const reason = errorMessage(err);
      setFeedbackError(t('set.fontImportFailed', { reason }));
    } finally {
      setImporting(false);
    }
  };

  const handleRemoveCustom = async (name: string): Promise<void> => {
    await removeCustomFont(name);
    if (primary.toLowerCase() === name.toLowerCase()) {
      onChange(DEFAULT_PREFS.fontFamily);
    }
  };

  const firstMatchedFont =
    filteredCustom[0]?.name ??
    sortedPresets[0]?.preset.family ??
    filteredSystem?.[0] ??
    null;

  return (
    <div className="dci-font-controls">
      <button
        ref={btnRef}
        type="button"
        className="dci-set-selector dci-font-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('set.font')}
        onClick={toggle}
      >
        <span className="dci-font-dot" data-status={available ? 'ok' : 'warn'} aria-hidden="true" />
        <span className="dci-font-triggerLabel" style={{ fontFamily: value }}>
          {triggerLabel}
        </span>
        <IconChevronDownOutlineRegular size={14} />
      </button>
      {!isDefault ? (
        <button
          type="button"
          className="dci-font-reset"
          aria-label={t('set.fontReset')}
          title={t('set.fontReset')}
          onClick={() => onChange(DEFAULT_PREFS.fontFamily)}
        >
          <IconX size={14} />
        </button>
      ) : null}
      {open && anchor ? (
        <MenuSurface
          anchor={anchor}
          initialRect={anchorRect}
          side="bottom"
          alignEnd
          onClose={close}
          minWidth={320}
          wrapViewport={false}
          role="dialog"
          ariaLabel={t('set.font')}
        >
          <div role="search" className="dci-font-menuHead">
            <input
              ref={searchRef}
              type="search"
              className="dci-font-search"
              value={query}
              placeholder={t('set.fontSearchPlaceholder')}
              aria-label={t('set.fontSearchPlaceholder')}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && trimmedQuery !== '') {
                  e.preventDefault();
                  applyFont(firstMatchedFont !== null ? firstMatchedFont : trimmedQuery);
                }
              }}
            />
          </div>
          <div className="dci-viewport">
            {!exactMatchExists ? (
              <button type="button" className="dci-item dci-font-item" onClick={() => applyFont(trimmedQuery)}>
                <span className="dci-itemLabel">{t('set.fontUseCustom', { name: trimmedQuery })}</span>
              </button>
            ) : null}

            {filteredCustom.length > 0 ? (
              <>
                <div className="dci-font-groupLabel">{t('set.fontGroupImported')}</div>
                {filteredCustom.map((meta) => {
                  const active = primary.toLowerCase() === meta.name.toLowerCase();
                  return (
                    <div key={meta.name} className="dci-font-itemRow">
                      <button type="button" className="dci-item dci-font-item" onClick={() => applyFont(meta.name)}>
                        <span className="dci-itemLabel" style={{ fontFamily: buildFontStack(meta.name) }}>
                          {meta.name}
                        </span>
                        <span className="dci-font-badge">{t('set.fontLocalTag')}</span>
                        {active ? (
                          <span className="dci-check" aria-hidden="true">
                            <MenuCheck size={14} />
                          </span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className="dci-font-del"
                        aria-label={t('set.fontRemove', { name: meta.name })}
                        title={t('set.fontRemove', { name: meta.name })}
                        onClick={() => void handleRemoveCustom(meta.name)}
                      >
                        <IconX size={13} />
                      </button>
                    </div>
                  );
                })}
              </>
            ) : null}

            {sortedPresets.length > 0 ? (
              <>
                <div className="dci-font-groupLabel">{t('set.fontGroupPresets')}</div>
                {sortedPresets.map(({ preset, installed }) => {
                  const isSys = preset.family === '';
                  const label = isSys ? t('set.fontSystemDefault') : preset.label;
                  const stack = isSys ? DEFAULT_FONT_FALLBACK : buildFontStack(preset.family);
                  const active = isSys ? primary === '' : primary.toLowerCase() === preset.family.toLowerCase();
                  return (
                    <button key={preset.id} type="button" className="dci-item dci-font-item" onClick={() => applyFont(preset.family)}>
                      <span className="dci-itemLabel" style={{ fontFamily: stack }}>
                        {label}
                      </span>
                      {!isSys && installed ? <span className="dci-font-badge">{t('set.fontInstalled')}</span> : null}
                      {active ? (
                        <span className="dci-check" aria-hidden="true">
                          <MenuCheck size={14} />
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </>
            ) : null}

            {supportsLocalFontPicker() ? (
              <>
                <div className="dci-font-groupLabel">{t('set.fontGroupSystem')}</div>
                {filteredSystem === null ? (
                  <button
                    type="button"
                    className="dci-item dci-font-item"
                    disabled={scanning}
                    onClick={() => void handleScan()}
                  >
                    <span className="dci-itemLabel">{scanning ? t('set.fontScanning') : t('set.fontScan')}</span>
                  </button>
                ) : (
                  filteredSystem.map((name) => {
                    const active = primary.toLowerCase() === name.toLowerCase();
                    return (
                      <button key={name} type="button" className="dci-item dci-font-item" onClick={() => applyFont(name)}>
                        <span className="dci-itemLabel" style={{ fontFamily: buildFontStack(name) }}>
                          {name}
                        </span>
                        {active ? (
                          <span className="dci-check" aria-hidden="true">
                            <MenuCheck size={14} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </>
            ) : null}
          </div>
          <div className="dci-font-menuFoot">
            <input
              ref={fileRef}
              type="file"
              accept=".woff2,.ttf,.otf"
              tabIndex={-1}
              aria-hidden="true"
              className="dci-visually-hidden"
              onChange={(e) => void handleImportChange(e)}
            />
            <button
              type="button"
              className="dci-font-importBtn"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              {t('set.fontImport')}
            </button>
            {feedbackError ? (
              <div className="dci-font-err" role="status" aria-live="polite">
                {feedbackError}
              </div>
            ) : null}
          </div>
        </MenuSurface>
      ) : null}
    </div>
  );
}

export function FontLivePreview(props: { fontFamily: string; fontSize: number }): JSX.Element {
  const { fontFamily, fontSize } = props;
  useCustomFonts();
  const primary = extractPrimaryFont(fontFamily);
  const isLocal = primary !== '' && isCustomFontLoaded(primary);
  const available = primary === '' ? true : isFontAvailable(primary);

  const statusText =
    primary === ''
      ? `✓ ${t('set.fontStatusSystem')}`
      : isLocal
        ? `✓ ${t('set.fontStatusLocal', { name: primary })}`
        : available
          ? `✓ ${t('set.fontStatusLoaded', { name: primary })}`
          : `⚠ ${t('set.fontStatusFallback', { name: primary })}`;

  return (
    <div className="dci-font-preview">
      <div
        className="dci-font-sample"
        style={{
          fontFamily,
          fontSize: `${fontSize}px`,
          fontVariantLigatures: 'none',
          fontFeatureSettings: '"liga" 0, "calt" 0',
        }}
      >
        <div>const fn = (a, b) =&gt; a !== b &amp;&amp; a &gt;= 0; // 0O 1lI</div>
        <div>你好世界，Codinput 实时预览 · 1234567890</div>
      </div>
      <div className="dci-font-meta">
        <span className="dci-font-status" data-status={available ? 'ok' : 'warn'}>
          {statusText}
        </span>
        <span className="dci-font-stack" title={fontFamily}>
          {fontFamily}
        </span>
      </div>
    </div>
  );
}
