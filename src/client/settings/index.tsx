/**
 * 设置 → Codinput 分组主入口与槽位注册。
 */

import type { SlotRegisterOptions } from '../host-types';
import { captureChatFlip } from '../float-flip';
import { t, useT } from '../i18n';
import { DEFAULT_PREFS, savePrefs, usePrefs, type CodinputPrefs } from '../prefs';
import { FontLivePreview, FontPicker } from './FontPicker';
import { HotkeyRecorder } from './HotkeyRecorder';
import { FontSizeStepper, Row, Selector, Switch } from './controls';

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
