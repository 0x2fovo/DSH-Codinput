/**
 * 设置 → Codinput 分组：启用接管、显示行号、编辑器字体、发送/换行快捷键、
 * 默认视图。行结构与控件对齐官方设置（T1PP：标题 + 描述 + 发丝线 +
 * 36px 选择器胶囊）；settings.section（list，须带 label/order——工程事实
 * #3），偏好经 usePrefs 与 localStorage 实时同步。
 */

import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SlotRegisterOptions } from './host-types';
import {
  DEFAULT_FONT_FALLBACK,
  FONT_PRESETS,
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  buildFontStack,
  extractPrimaryFont,
  importCustomFontFile,
  isCustomFontLoaded,
  isFontAvailable,
  querySystemFonts,
  removeCustomFont,
  supportsLocalFontPicker,
  useCustomFonts,
} from './fonts';
import { DEFAULT_PREFS, savePrefs, usePrefs, type CodinputPrefs, type Hotkey } from './prefs';
import { captureChatFlip } from './float-flip';
import { comboFromEventLike, formatCombo, hotkeysConflict } from './hotkey';
import { MenuSurface } from './components/MenuSurface';
import { IconX } from './icons';
import { t, useT } from './i18n';

export const SETTINGS_SECTION_ID = 'codinput';

export function settingsRegistration(): { options: SlotRegisterOptions; component: unknown } {
  return {
    options: {
      name: 'settings.section',
      id: SETTINGS_SECTION_ID,
      order: 60,
      label: () => 'Codinput',
      registrant: 'dsh-codinput',
    },
    component: CodinputSettingsSection,
  };
}

/** 快捷键录制器：点击进入录制态，按任意组合完成录入，Esc 取消，冲突时标红提示。 */
function HotkeyRecorder(props: {
  value: Hotkey;
  conflictWith?: Hotkey;
  ariaLabel: string;
  onChange(value: Hotkey): void;
}): JSX.Element {
  const { value, conflictWith, ariaLabel, onChange } = props;
  const [recording, setRecording] = useState(false);
  const [conflict, setConflict] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const conflictTimerRef = useRef<number>(0);

  useEffect(
    () => () => {
      if (conflictTimerRef.current !== 0) {
        window.clearTimeout(conflictTimerRef.current);
        conflictTimerRef.current = 0;
      }
    },
    [],
  );

  useEffect(() => {
    if (!recording) return;
    const onDown = (event: PointerEvent): void => {
      if (btnRef.current && event.target instanceof Node && btnRef.current.contains(event.target)) return;
      setRecording(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [recording]);

  return (
    <button
      ref={btnRef}
      type="button"
      className="dci-set-selector"
      data-recording={recording || undefined}
      data-conflict={conflict || undefined}
      aria-label={ariaLabel}
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setRecording(false);
          return;
        }
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
        const combo = comboFromEventLike(e.nativeEvent, e.key);
        if (conflictWith !== undefined && hotkeysConflict(combo, conflictWith)) {
          setConflict(true);
          if (conflictTimerRef.current !== 0) window.clearTimeout(conflictTimerRef.current);
          conflictTimerRef.current = window.setTimeout(() => {
            conflictTimerRef.current = 0;
            setConflict(false);
          }, 1500);
          return;
        }
        if (conflictTimerRef.current !== 0) {
          window.clearTimeout(conflictTimerRef.current);
          conflictTimerRef.current = 0;
        }
        setConflict(false);
        onChange(combo);
        setRecording(false);
        btnRef.current?.blur();
      }}
    >
      {recording ? t('set.recording') : formatCombo(value)}
    </button>
  );
}

/** 官方设置行（标题 + 描述 + 右侧控件，发丝线分隔）。 */
function Row(props: { title: string; desc?: string; children: React.ReactNode }): JSX.Element {
  const { title, desc, children } = props;
  return (
    <div className="dci-set-row">
      <div className="dci-set-rowText">
        <div className="dci-set-title">{title}</div>
        {desc ? <div className="dci-set-desc">{desc}</div> : null}
      </div>
      <div className="dci-set-control">{children}</div>
    </div>
  );
}

/** 官方选择器：36px 胶囊触发器 + 官方 Menu 下拉（锚点下方弹出）。 */
function Selector(props: {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange(value: string): void;
  ariaLabel: string;
}): JSX.Element {
  const { value, options, onChange, ariaLabel } = props;
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [anchorRect, setAnchorRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="dci-set-selector"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!open) {
            const el = btnRef.current ?? null;
            setAnchor(el);
            setAnchorRect(el ? el.getBoundingClientRect() : null);
          }
          setOpen(!open);
        }}
      >
        {current?.label ?? value}
        <IconChevronDownOutlineRegular size={14} />
      </button>
      {open && anchor ? (
        <MenuSurface anchor={anchor} initialRect={anchorRect} side="bottom" alignEnd onClose={() => setOpen(false)} minWidth={200}>
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="dci-item"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span className="dci-itemLabel">{opt.label}</span>
            </button>
          ))}
        </MenuSurface>
      ) : null}
    </>
  );
}

function Switch(props: { on: boolean; label: string; onToggle(): void }): JSX.Element {
  const { on, label, onToggle } = props;
  return (
    <button
      type="button"
      role="switch"
      className="dci-switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
    />
  );
}

function CheckMark(): JSX.Element {
  return (
    <span className="dci-check" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** 编辑器字号步进器（11–24 px，点击数值恢复 13 px）。 */
function FontSizeStepper(props: { value: number; onChange(size: number): void }): JSX.Element {
  const { value, onChange } = props;
  return (
    <div className="dci-set-stepper" role="group" aria-label={t('set.fontSize')}>
      <button
        type="button"
        className="dci-set-stepBtn"
        disabled={value <= FONT_SIZE_MIN}
        aria-label={t('set.fontSizeDec')}
        onClick={() => onChange(Math.max(FONT_SIZE_MIN, value - 1))}
      >
        −
      </button>
      <button
        type="button"
        className="dci-set-stepVal"
        title={t('set.fontSizeReset')}
        aria-label={t('set.fontSizeReset')}
        onClick={() => onChange(FONT_SIZE_DEFAULT)}
      >
        {value} px
      </button>
      <button
        type="button"
        className="dci-set-stepBtn"
        disabled={value >= FONT_SIZE_MAX}
        aria-label={t('set.fontSizeInc')}
        onClick={() => onChange(Math.min(FONT_SIZE_MAX, value + 1))}
      >
        +
      </button>
    </div>
  );
}

/** 字体选择器：预设（按本机已安装置顶）+ 搜索/任意 CSS 栈 + 本机扫描 + 本地字体文件导入。 */
function FontPicker(props: {
  value: string;
  onChange(fontFamily: string): void;
}): JSX.Element {
  const { value, onChange } = props;
  const customFonts = useCustomFonts();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [systemFonts, setSystemFonts] = useState<readonly string[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [anchorRect, setAnchorRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedbackError(null);
    const raf = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const primary = extractPrimaryFont(value);
  const isDefault = value === DEFAULT_PREFS.fontFamily;
  const isLocal = primary !== '' && isCustomFontLoaded(primary);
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
    setOpen(false);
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
      setOpen(false);
      setQuery('');
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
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

  return (
    <div className="dci-font-controls">
      <button
        ref={btnRef}
        type="button"
        className="dci-set-selector dci-font-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('set.font')}
        onClick={() => {
          if (!open) {
            const el = btnRef.current ?? null;
            setAnchor(el);
            setAnchorRect(el ? el.getBoundingClientRect() : null);
          }
          setOpen(!open);
        }}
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
          onClose={() => setOpen(false)}
          minWidth={320}
          wrapViewport={false}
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
                  applyFont(trimmedQuery);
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
                        {active ? <CheckMark /> : null}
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
                      {active ? <CheckMark /> : null}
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
                        {active ? <CheckMark /> : null}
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

function FontLivePreview(props: { fontFamily: string; fontSize: number }): JSX.Element {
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

export function CodinputSettingsSection(): JSX.Element {
  const prefs = usePrefs();
  useT();

  const update = (patch: Partial<CodinputPrefs>): void => {
    savePrefs(patch);
  };

  return (
    <div className="dci-settings">
      <Row title={t('set.enabled')} desc={t('set.enabledDesc')}>
        <Switch on={prefs.enabled} label={t('set.enabled')} onToggle={() => update({ enabled: !prefs.enabled })} />
      </Row>
      <Row title={t('set.userMarkdown')} desc={t('set.userMarkdownDesc')}>
        <Switch
          on={prefs.userMarkdown}
          label={t('set.userMarkdown')}
          onToggle={() => update({ userMarkdown: !prefs.userMarkdown })}
        />
      </Row>
      <Row title={t('set.lineNumbers')} desc={t('set.lineNumbersDesc')}>
        <Switch on={prefs.lineNumbers} label={t('set.lineNumbers')} onToggle={() => update({ lineNumbers: !prefs.lineNumbers })} />
      </Row>
      <Row title={t('set.markdownMono')} desc={t('set.markdownMonoDesc')}>
        <Switch
          on={prefs.markdownMono}
          label={t('set.markdownMono')}
          onToggle={() => update({ markdownMono: !prefs.markdownMono })}
        />
      </Row>
      <Row title={t('set.float3d')} desc={t('set.float3dDesc')}>
        <Switch on={prefs.float3d} label={t('set.float3d')} onToggle={() => update({ float3d: !prefs.float3d })} />
      </Row>
      <div className="dci-font-block">
        <Row title={t('set.font')} desc={t('set.fontDesc')}>
          <FontPicker
            value={prefs.fontFamily}
            onChange={(fontFamily) => update({ fontFamily })}
          />
        </Row>
        <FontLivePreview fontFamily={prefs.fontFamily} fontSize={prefs.fontSize} />
      </div>
      <Row title={t('set.fontSize')} desc={t('set.fontSizeDesc')}>
        <FontSizeStepper value={prefs.fontSize} onChange={(fontSize) => update({ fontSize })} />
      </Row>
      <Row title={t('set.sendKey')} desc={t('set.sendKeyDesc')}>
        <HotkeyRecorder
          value={prefs.sendHotkey}
          conflictWith={prefs.lineBreakHotkey}
          ariaLabel={t('set.sendKey')}
          onChange={(v) => update({ sendHotkey: v })}
        />
      </Row>
      <Row title={t('set.lineBreakKey')} desc={t('set.lineBreakKeyDesc')}>
        <HotkeyRecorder
          value={prefs.lineBreakHotkey}
          conflictWith={prefs.sendHotkey}
          ariaLabel={t('set.lineBreakKey')}
          onChange={(v) => update({ lineBreakHotkey: v })}
        />
      </Row>
      <Row title={t('set.defaultView')} desc={t('set.defaultViewDesc')}>
        <Selector
          value={prefs.defaultEdit && prefs.defaultPreview ? 'split' : prefs.defaultPreview ? 'preview' : 'edit'}
          ariaLabel={t('set.defaultView')}
          onChange={(v) =>
            update({
              defaultEdit: v !== 'preview',
              defaultPreview: v !== 'edit',
            })
          }
          options={[
            { value: 'edit', label: t('head.editOnly') },
            { value: 'split', label: t('head.split') },
            { value: 'preview', label: t('head.previewOnly') },
          ]}
        />
      </Row>
      <Row title={t('set.reset')} desc={t('set.resetAll')}>
        <button
          type="button"
          className="dci-set-selector"
          onClick={() => {
            if (prefs.mode !== DEFAULT_PREFS.mode) captureChatFlip();
            savePrefs({ ...DEFAULT_PREFS });
          }}
        >
          {t('set.resetAction')}
        </button>
      </Row>
    </div>
  );
}
