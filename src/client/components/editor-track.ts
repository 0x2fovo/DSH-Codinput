/**
 * 编辑区触发管线与行列指示调度：O(1) 不可变 Text 树空态/命令态判定 + 每帧 rAF 合并上报。
 */

import type { Text } from '@codemirror/state';
import type { ComposerKeyboard, InputState, InputTriggerController } from '../host-types';
import { reportTrack } from '../triggers';

export interface TrackMeta {
  readonly empty: boolean;
  readonly plain: boolean;
  readonly dirty: boolean;
}

export interface TrackSnapshotLive {
  readonly triggers: InputTriggerController | undefined;
  readonly keyboard?: ComposerKeyboard;
  readonly state: InputState | undefined;
  onDraftMeta?(meta: TrackMeta): void;
}

/**
 * 刚刚开始一个触发词（当前 token 恰好是刚敲下的单个 `/` 或 `@`）。
 * 只有这一刻需要先同步草稿：宿主按此 track 打开候选菜单，菜单 hit 的
 * span/draftRev 要与宿主文档对齐，之后 pick/claim 的 CAS 才命中。
 */
export function justStartedTrigger(text: string, caret: number): boolean {
  let i = caret - 1;
  const floor = Math.max(0, caret - 256);
  for (; i >= floor; i -= 1) {
    const ch = text.charAt(i);
    if (ch === ' ' || ch === '\n' || ch === '\t') break;
  }
  const start = i + 1;
  if (caret - start !== 1) return false;
  const ch = text.charAt(start);
  return ch === '/' || ch === '@';
}

/** 当前光标所在 token（最多回看 256 字符）是否以 `/` 或 `@` 开头。 */
export function tokenStartsWithTrigger(slice: string): boolean {
  let i = slice.length - 1;
  for (; i >= 0; i -= 1) {
    const ch = slice.charAt(i);
    if (ch === ' ' || ch === '\n' || ch === '\t') break;
  }
  const start = i + 1;
  if (start >= slice.length) return false;
  const ch = slice.charAt(start);
  return ch === '/' || ch === '@';
}

/** O(1) 判定不可变 Text 文档的空态与非命令态（零整篇字符串分配）。 */
export function classifyDoc(doc: Text): { empty: boolean; plain: boolean } {
  const iter = doc.iter();
  while (!iter.next().done) {
    const chunk = iter.value;
    for (let i = 0; i < chunk.length; i += 1) {
      const code = chunk.charCodeAt(i);
      if (code === 32 || code === 10 || code === 9 || code === 13) continue;
      return { empty: false, plain: code !== 47 /* '/' */ };
    }
  }
  return { empty: true, plain: false };
}

/** 当前是否命令草稿（行首非空白后的第一个字符是 `/`）：空格 claim 只在这种草稿里发生。 */
export function isDocCommand(doc: Text): boolean {
  const { empty, plain } = classifyDoc(doc);
  return !empty && !plain;
}

export interface EditorTrackController {
  writePos(doc: Text, caret: number): void;
  schedule(doc: Text, docChanged: boolean, caret: number): void;
  markActive(active: boolean): void;
  cancel(): void;
}

export function createEditorTrack(deps: {
  posEl: HTMLDivElement;
  getLive: () => TrackSnapshotLive;
  readLatestText: () => string;
  shouldPublishBeforeTrack: (fullText: string) => boolean;
  publish: (text: string) => void;
  isTriggerStart?: (text: string, caret: number) => boolean;
}): EditorTrackController {
  const { posEl, getLive, readLatestText, shouldPublishBeforeTrack, publish } = deps;
  const isTriggerStart = deps.isTriggerStart ?? justStartedTrigger;
  const lastPos = { line: -1, col: -1 };
  let trackRaf = 0;
  let pendingTrack: { doc: Text; docChanged: boolean; caret: number } | null = null;
  let trackActive = false;

  const writePos = (doc: Text, caret: number): void => {
    const clamped = Math.max(0, Math.min(doc.length, caret));
    const line = doc.lineAt(clamped);
    const col = clamped - line.from + 1;
    if (lastPos.line === line.number && lastPos.col === col) return;
    lastPos.line = line.number;
    lastPos.col = col;
    posEl.textContent = `${line.number}, ${col}`;
  };

  const schedule = (doc: Text, docChanged: boolean, caret: number): void => {
    pendingTrack = { doc, docChanged: docChanged || (pendingTrack?.docChanged ?? false), caret };
    if (trackRaf !== 0) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = 0;
      const pending = pendingTrack;
      pendingTrack = null;
      if (pending === null) return;
      writePos(pending.doc, pending.caret);
      const cur = getLive();
      if (pending.docChanged) {
        const { empty, plain } = classifyDoc(pending.doc);
        cur.onDraftMeta?.({ empty, plain, dirty: true });
      }
      const menuOpen = cur.triggers?.menu.getSnapshot().open === true;
      const sliceFrom = Math.max(0, pending.caret - 256);
      const slice = pending.doc.sliceString(sliceFrom, pending.caret);
      const inTrigger = tokenStartsWithTrigger(slice);
      if (menuOpen || inTrigger || trackActive) {
        const fullText = readLatestText();
        if (cur.triggers && shouldPublishBeforeTrack(fullText) && isTriggerStart(slice, slice.length)) {
          publish(fullText);
        }
        // 官方同源：track 带机器当拍修订号（keyboard 面实时读）。
        reportTrack(cur.triggers, fullText, pending.caret, cur.keyboard?.snapshot ?? cur.state);
        trackActive = inTrigger || cur.triggers?.menu.getSnapshot().open === true;
      }
    });
  };

  const cancel = (): void => {
    if (trackRaf !== 0) {
      cancelAnimationFrame(trackRaf);
      trackRaf = 0;
    }
    pendingTrack = null;
  };

  return {
    writePos,
    schedule,
    markActive: (active) => {
      trackActive = active;
    },
    cancel,
  };
}
