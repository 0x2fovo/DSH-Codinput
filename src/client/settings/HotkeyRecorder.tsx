/**
 * 快捷键录制器：点击进入录制态，捕获相位监听组合键录入，Esc 取消，冲突时标红提示并播报。
 */

import { useEffect, useRef, useState } from 'react';
import { comboFromEvent, formatCombo, hotkeysConflict } from '../hotkey';
import { t } from '../i18n';
import type { Hotkey } from '../prefs';

export function HotkeyRecorder(props: {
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
  const conflictWithRef = useRef(conflictWith);
  conflictWithRef.current = conflictWith;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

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
    if (!recording) return undefined;
    const onDown = (event: PointerEvent): void => {
      if (btnRef.current && event.target instanceof Node && btnRef.current.contains(event.target)) return;
      setRecording(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setRecording(false);
        return;
      }
      const combo = comboFromEvent(event);
      if (combo === null) return;
      const other = conflictWithRef.current;
      if (other !== undefined && hotkeysConflict(combo, other)) {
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
      onChangeRef.current(combo);
      setRecording(false);
      btnRef.current?.blur();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recording]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="dci-set-selector"
        data-recording={recording || undefined}
        data-conflict={conflict || undefined}
        aria-label={ariaLabel}
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
      >
        {recording ? t('set.recording') : formatCombo(value)}
      </button>
      <span className="dci-visually-hidden" aria-live="assertive">
        {conflict ? t('set.hotkeyConflict') : ''}
      </span>
    </>
  );
}
