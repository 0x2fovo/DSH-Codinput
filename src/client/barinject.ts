/**
 * bar 条目注入面中转（侧栏形态用）。
 *
 * `conversation.composer.bar` 条目的 inject 面在 rc.3 提供 `retry` 与
 * `registerFileIntake`（文档级粘贴路由）——官方只注入 bar 条目本身。本插件的
 * side 形态把输入面渲染在另一棵 React 树（`sidebar.right.pane.tab` body），
 * 拿不到这两个注入面：0.5.0 因此出现「侧栏里没有继续生成、粘贴文件没有落点」。
 *
 * 遮蔽条目在 side 形态仍然挂载（渲染唤回小球 / 承载判定），把注入面原样按
 * 会话存下来，侧栏 body 取用即可。只做转存、不复制宿主逻辑；条目卸载或换
 * 会话时清空（卸载清理按对象身份判定，避免新条目被旧清理误删）。
 */

import { useCallback, useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';
import type { ComposerFileIntakeTarget } from './host-types';

/** bar 条目注入面与 owner 态里插件需要跨树转存的部分（侧栏形态对齐主输入框）。 */
export interface BarInjectedFace {
  retry?: (failureSeq: number) => void;
  registerFileIntake?: (target: ComposerFileIntakeTarget) => () => void;
  /** 官方 bar owner props.occurrence：侧栏注册文档级粘贴路由时沿用（main/embedded）。 */
  occurrence?: 'main' | 'embedded';
  disabled?: boolean;
  blocked?: boolean;
  placeholder?: string;
}

const faces = new Map<string | undefined, BarInjectedFace>();
const emitter = createEmitter('barinject');

function sameBarFace(a: BarInjectedFace | undefined, b: BarInjectedFace): boolean {
  if (a === b) return true;
  if (!a) return false;
  return (
    a.retry === b.retry &&
    a.registerFileIntake === b.registerFileIntake &&
    a.occurrence === b.occurrence &&
    a.disabled === b.disabled &&
    a.blocked === b.blocked &&
    a.placeholder === b.placeholder
  );
}

/** bar 条目渲染时转存（同一会话后写覆盖；字段浅相等时刷新句柄身份但不重复通知）。 */
export function setBarInjected(sessionId: string | undefined, face: BarInjectedFace): void {
  const prev = faces.get(sessionId);
  if (prev === face) return;
  faces.set(sessionId, face);
  if (sameBarFace(prev, face)) return;
  emitter.emit();
}

/** 取某会话的 bar 注入面（侧栏 body 调用；没有则 undefined）。 */
export function getBarInjected(sessionId: string | undefined): BarInjectedFace | undefined {
  return faces.get(sessionId);
}

/** bar 条目卸载时清理——只清自己写的那一份（按对象身份）。 */
export function clearBarInjected(sessionId: string | undefined, face: BarInjectedFace): void {
  if (faces.get(sessionId) === face) {
    faces.delete(sessionId);
    emitter.emit();
  }
}

/** 插件卸载时清空所有转存的 bar 注入面与订阅。 */
export function clearBarInjectedAll(): void {
  faces.clear();
  emitter.clear();
}

/** 侧栏 body 的 react 侧读取：bar 条目晚于侧栏挂载时（开标签即启用）也能同步拿到面。 */
export function useBarInjected(sessionId: string | undefined): BarInjectedFace | undefined {
  const getSnapshot = useCallback(() => getBarInjected(sessionId), [sessionId]);
  return useSyncExternalStore(emitter.subscribe, getSnapshot, getSnapshot);
}
