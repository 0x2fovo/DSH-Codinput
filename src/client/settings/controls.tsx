/**
 * 设置页通用基础控件：Row、Selector、Switch、FontSizeStepper。
 */

import type { ReactNode } from 'react';
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { MenuSurface } from '../components/MenuSurface';
import { useMenuAnchor } from '../components/useAnchoredOverlay';
import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN } from '../fonts';
import { MenuCheck } from '../icons';
import { t } from '../i18n';

/** 官方设置行（标题 + 描述 + 右侧控件，发丝线分隔）。 */
export function Row(props: { title: string; desc?: string; children: ReactNode }): JSX.Element {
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
export function Selector(props: {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange(value: string): void;
  ariaLabel: string;
}): JSX.Element {
  const { value, options, onChange, ariaLabel } = props;
  const { ref: btnRef, open, anchor, anchorRect, close, toggle } = useMenuAnchor<HTMLButtonElement>();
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
        onClick={toggle}
      >
        {current?.label ?? value}
        <IconChevronDownOutlineRegular size={14} />
      </button>
      {open && anchor ? (
        <MenuSurface
          anchor={anchor}
          initialRect={anchorRect}
          side="bottom"
          alignEnd
          onClose={close}
          minWidth={200}
          ariaLabel={ariaLabel}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                className="dci-item"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onChange(opt.value);
                  close();
                }}
              >
                <span className="dci-itemLabel">{opt.label}</span>
                {active ? (
                  <span className="dci-check" aria-hidden="true">
                    <MenuCheck size={16} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </MenuSurface>
      ) : null}
    </>
  );
}

export function Switch(props: { on: boolean; label: string; onToggle(): void }): JSX.Element {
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

/** 编辑器字号步进器（11–24 px，点击数值恢复 13 px）。 */
export function FontSizeStepper(props: { value: number; onChange(size: number): void }): JSX.Element {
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
        aria-label={`${value} px, ${t('set.fontSizeReset')}`}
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
