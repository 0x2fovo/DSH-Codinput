/**
 * 稳定版 standard kit：先过滤掉 owner props 得到 `nextKit`，再逐键浅比较
 * `prevKit` 与 `nextKit`——被剔除的 owner prop（placeholder/blocked/disabled/
 * useTabInfo 等）变化时不再误杀 kit 引用，`React.memo` 子组件（StatsRow /
 * 各镜像座位）真正稳定 bail-out。
 */

import { useRef } from 'react';

export function useStableKit(
  props: Record<string, unknown>,
  extraOmit: readonly string[] = [],
): Record<string, unknown> {
  const cache = useRef<Record<string, unknown> | null>(null);
  const nextKit = kitFromBarProps(props, extraOmit);
  const prev = cache.current;
  if (prev !== null) {
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(nextKit);
    if (prevKeys.length === nextKeys.length) {
      let same = true;
      for (const key of nextKeys) {
        if (!Object.prototype.hasOwnProperty.call(prev, key) || prev[key] !== nextKit[key]) {
          same = false;
          break;
        }
      }
      if (same) return prev;
    }
  }
  cache.current = nextKit;
  return nextKit;
}

export function kitFromBarProps(
  props: Record<string, unknown>,
  extraOmit: readonly string[] = [],
): Record<string, unknown> {
  const {
    variant: _variant,
    occurrence: _occurrence,
    blocked: _blocked,
    disabled: _disabled,
    placeholder: _placeholder,
    workspacePickerOpen: _workspacePickerOpen,
    onRequestWorkspace: _onRequestWorkspace,
    accessory: _accessory,
    hero: _hero,
    retry: _retry,
    registerFileIntake: _registerFileIntake,
    ...kit
  } = props;
  void _variant;
  void _occurrence;
  void _blocked;
  void _disabled;
  void _placeholder;
  void _workspacePickerOpen;
  void _onRequestWorkspace;
  void _accessory;
  void _hero;
  void _retry;
  void _registerFileIntake;
  for (const key of extraOmit) delete kit[key];
  return kit;
}
