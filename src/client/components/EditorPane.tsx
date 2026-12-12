/**
 * 编辑区：CodeMirror 6 本体 + 草稿单写镜像。
 *
 * 官方输入机是唯一事实源：本地键入经 setDraft 单写入口上报；官方侧变化
 * （pick 补全、claim、提交清空、会话切换）回写灌入编辑器（external 标注，
 * 不再回写）。草稿与光标全程保留，形态切换不触碰。
 *
 * 拆分模块：
 * - `editor-draft-sync.ts`：草稿惰性序列化、空闲去抖发布、外部差异回写对账；
 * - `editor-track.ts`：触发词判定与 rAF 合并上报；
 * - `editor-height-lock.ts`：自动增高连按稳高；
 * - `editor-keymap.ts`：菜单裁决、IME 守卫与发送/换行快捷键。
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import type { Text } from '@codemirror/state';
import type { ComposerKeyboard, InputState, InputActions, InputTriggerController } from '../host-types';
import {
  createEditorExtensions,
  createEditorState,
  ensureEditorShadow,
  applyEditorOptions,
  subscribeEditorPrefs,
  setEditorEditable,
  setEditorHooks,
  clearEditorHooks,
  takeEditorSnapshot,
  putEditorSnapshot,
  readEditorDoc,
  readEditorDocRef,
  rememberEditorDoc,
  enterEditor,
  leaveEditor,
  rememberDetachedHost,
  takeDetachedHost,
  installEditor3dCompat,
} from '../cm';
import { reportTrack } from '../triggers';
import { loadPrefs } from '../prefs';
import {
  clearDraftIdleTimer,
  createDraftSyncState,
  flushDraftToHost,
  publishDraftToHost,
  readLatestDraftText,
  reconcileExternalHostDraft,
  scheduleIdleDraftPublish,
} from './editor-draft-sync';
import { createHeightLock } from './editor-height-lock';
import { createEditorKeyHandlers } from './editor-keymap';
import { classifyDoc, createEditorTrack, justStartedTrigger } from './editor-track';

/** 宿主语义动作前可调的编辑器控制面（表面/工具行持有）。 */
export interface EditorControl {
  /** 把本地草稿同步给官方输入机（有差异才写）。 */
  flush(): void;
  /** flush + 用当前光标重新上报触发管线（pick/claim 的 draftRev CAS 需要）。 */
  flushAndTrack(): void;
  /**
   * 同步读编辑器里最新文本（本地事实源）。界面侧的 draftRef 只跟 rAF 回调更新，
   * 「最后一笔输入 + 同一帧点发送」会读到上一拍的旧值（误判空草稿走 Steer）。
   */
  getDraft(): string;
}

export interface DraftMeta {
  readonly empty: boolean;
  readonly plain: boolean;
  readonly dirty: boolean;
}

export interface EditorPaneProps {
  state: InputState | undefined;
  actions: InputActions | undefined;
  triggers: InputTriggerController | undefined;
  /** 键盘面：track 上报取实时 snapshot（pick 的 draftRev CAS 要求机器当拍修订号）。 */
  keyboard?: ComposerKeyboard;
  /** 发送手势（Enter/Ctrl+Enter 由偏好决定）：空草稿转队列全量 Steer。 */
  onSendGesture(): void;
  placeholder: string;
  /** 宿主表面持有的编辑器句柄（caret 屏幕坐标锚定候选菜单）。 */
  viewRef: { current: EditorView | null };
  /** 表面持有时可执行「同步草稿」控制（发送按钮 / 菜单遮罩层等宿主读写前）。 */
  editorCtlRef?: { current: EditorControl | null };
  /** 本地草稿文本上报（挂载/外部回写/状态切换时使用）。 */
  onDraftText?(text: string): void;
  /** 零序列化草稿元状态上报（热输入路径仅传 O(1) 空/命令判定与脏标记）。 */
  onDraftMeta?(meta: DraftMeta): void;
  /** ShadowRoot 内 `.cm-scroller` 滚动回调（scroll 不跨阴影边界冒泡，供分屏同步滚动用）。 */
  onEditorScroll?(): void;
  /** 外层 `.dci-body` 引用与是否自动增高：连按 Enter/Backspace 时临时稳高，避免宿主 ResizeObserver 每行触发整页样式重算。 */
  bodyRef?: { current: HTMLDivElement | null };
  autoGrow?: boolean;
  /** caret 移动回调（表面用于菜单锚点）。 */
  onCaretMoved?(caret: number): void;
  /** 挂载后自动聚焦（侧栏打开等场景）。 */
  autoFocus?: boolean;
  /** owner disabled（blocked/disabled 场景软禁用）。 */
  disabled?: boolean;
  /** 独占整行（预览关闭时）；分屏下必须为 false，两栏各占一半。 */
  solo?: boolean;
  /** 撤销历史/选区暂存的键（会话 id；hero 态用固定键）。 */
  stateKey?: string;
}

/** 停手多久后把草稿同步给官方输入机（持久化/其它插件读数用）。 */
const IDLE_PUBLISH_MS = 500;

export function EditorPane(props: EditorPaneProps): JSX.Element {
  const { state, placeholder, autoFocus, viewRef, disabled, solo, stateKey, autoGrow } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const composingRef = useRef(false);
  const compositionTimerRef = useRef(0);
  const syncRef = useRef(createDraftSyncState());
  const flushRef = useRef<() => void>(() => {});
  const markTrackActiveRef = useRef<() => void>(() => {});
  const releaseHeightLockRef = useRef<() => void>(() => {});
  const appliedOptionsRef = useRef<{
    view: EditorView;
    lineNumbers: boolean;
    fontFamily: string;
    fontSize: number;
    placeholder: string;
  } | null>(null);
  const appliedEditableRef = useRef<{ view: EditorView; editable: boolean } | null>(null);
  const caretOffsetRef = useRef(0);

  const clearCompositionTimer = (): void => {
    if (compositionTimerRef.current !== 0) {
      window.clearTimeout(compositionTimerRef.current);
      compositionTimerRef.current = 0;
    }
  };

  // 每次渲染读取最新协作对象进闭包（避免重建编辑器）。
  const liveRef = useRef(props);
  liveRef.current = props;

  const hostDraft = state?.draft ?? '';
  /** 撤销历史/选区暂存键：会话变了就换一份编辑器（各自的历史互不串台）。 */
  const key = stateKey ?? 'default';
  /**
   * 当前会话键对应的最新 hydrated actions：切会话时 render 已把 liveRef 换成新会话
   * props，而 layout cleanup 必须在 mutation 阶段比任何新 layout setup 先跑，
   * 因此这里保存的仍是离场会话的最新 actions，不会误写进新会话。
   */
  const latestKeyActionsRef = useRef<{ key: string; actions: InputActions | undefined }>({
    key,
    actions: props.actions,
  });
  useLayoutEffect(() => {
    latestKeyActionsRef.current = { key, actions: props.actions };
  }, [key, props.actions]);
  /** busy 阶段软锁（adjudicating / submitting 只读）与 owner disabled。 */
  const locked =
    disabled === true || (state !== undefined && (state.phase === 'adjudicating' || state.phase === 'submitting'));

  // ---- 创建编辑器（按会话键） ----
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const prefs = loadPrefs();
    const { shadow, mount, posEl } = ensureEditorShadow(host);
    const syncState = syncRef.current;

    const getActions = (): InputActions | undefined => liveRef.current.actions;
    const readLatestText = (): string => readLatestDraftText(syncState);
    const flushDraft = (): void => flushDraftToHost(syncState, getActions);
    const scheduleIdlePublish = (): void => scheduleIdleDraftPublish(syncState, IDLE_PUBLISH_MS, getActions);

    const track = createEditorTrack({
      posEl,
      getLive: () => liveRef.current,
      readLatestText,
      shouldPublishBeforeTrack: (fullText) => syncState.localDirty || fullText !== syncState.lastPublished,
      publish: (text) => publishDraftToHost(syncState, text, getActions()),
      isTriggerStart: justStartedTrigger,
    });
    markTrackActiveRef.current = () => track.markActive(true);

    /** flush + 用当前光标重报触发管线（宿主 pick/claim 的 span.draftRev 必须当拍）。 */
    const flushAndTrack = (): void => {
      flushDraft();
      const live = liveRef.current;
      const text = readLatestText();
      reportTrack(live.triggers, text, caretOffsetRef.current, live.keyboard?.snapshot ?? live.state);
      track.markActive(true);
    };

    const heightLock = createHeightLock({
      getAutoGrow: () => liveRef.current.autoGrow === true,
      getBodyEl: () => liveRef.current.bodyRef?.current ?? null,
      getView: () => viewRef.current,
    });
    releaseHeightLockRef.current = () => heightLock.release(true);
    flushRef.current = flushDraft;

    /** 页面隐藏 / 关窗 / 刷新前兜底：把最后几个字符同步给当前会话。 */
    const onPageHide = (): void => flushDraft();
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const { onKeydown, onKeyup } = createEditorKeyHandlers({
      getTriggers: () => liveRef.current.triggers,
      isComposing: () => composingRef.current,
      flushDraft,
      flushAndTrack,
      onSendGesture: () => liveRef.current.onSendGesture(),
      heightLock,
    });

    const hooks = {
      onKeydown,
      onKeyup,
      onLocalChange: (doc: Text): void => {
        syncState.latestDoc = doc;
        syncState.localDirty = true;
        // 实时镜像：O(1) 存不可变 Text 树，重叠挂载读时再按需序列化。
        rememberEditorDoc(key, doc);
        scheduleIdlePublish();
      },
      onCaret: (doc: Text, docChanged: boolean, caret: number): void => {
        syncState.latestDoc = doc;
        caretOffsetRef.current = caret;
        liveRef.current.onCaretMoved?.(caret);
        track.schedule(doc, docChanged, caret);
      },
      onCompositionChange: (composing: boolean): void => {
        clearCompositionTimer();
        if (composing) {
          composingRef.current = true;
          return;
        }
        // compositionend 落在 DOM 变更之后；延一帧避免选词回车误入 send 分支（卸载时可取消）。
        compositionTimerRef.current = window.setTimeout(() => {
          compositionTimerRef.current = 0;
          composingRef.current = false;
        }, 0);
      },
      onFocusChange: (focused: boolean): void => {
        // 失焦即把草稿交给官方并释放高度锁（切换窗口/其它控件时持久化不滞后）。
        if (!focused) {
          heightLock.release(true);
          flushDraft();
        }
      },
    };

    // ---- 挂载对账：快照 / 实时文档 / 宿主草稿 ----
    const concurrent = enterEditor(key);
    const hostAtMount = props.state?.draft ?? '';
    const restored = takeEditorSnapshot(key);
    const liveDoc = readEditorDoc(key);
    const snapshotDoc = restored === undefined ? undefined : restored.state.doc.toString();
    const localDoc = concurrent
      ? (liveDoc ?? snapshotDoc ?? hostAtMount)
      : (snapshotDoc ?? liveDoc ?? hostAtMount);
    const detached = takeDetachedHost(key);
    const staleEcho =
      detached !== undefined &&
      Date.now() - detached.at < 300 &&
      hostAtMount === detached.stale &&
      detached.stale !== detached.published;
    const adoptLocal = concurrent || snapshotDoc === undefined || staleEcho;
    const seedDoc = adoptLocal ? localDoc : hostAtMount;
    const reuseSnapshot = restored !== undefined && seedDoc === snapshotDoc;
    const view = new EditorView({
      state:
        reuseSnapshot && restored !== undefined
          ? restored.state
          : createEditorState(
              createEditorExtensions({
                lineNumbers: prefs.lineNumbers,
                fontFamily: prefs.fontFamily,
                fontSize: prefs.fontSize,
                placeholder,
                editable: !locked,
              }),
              seedDoc,
            ),
      parent: mount,
      root: shadow,
    });
    // 按视图实例绑定 hooks（WeakMap 隔离并发编辑器）。
    setEditorHooks(view, hooks);
    const dispose3dCompat = installEditor3dCompat(view, host);
    if (reuseSnapshot && restored !== undefined) {
      view.scrollDOM.scrollTop = restored.scrollTop;
      // 复用快照时同步当前会话的锁定态（离开时可能是另一状态）。
      setEditorEditable(view, !locked);
      appliedOptionsRef.current = null;
    } else {
      appliedOptionsRef.current = {
        view,
        lineNumbers: prefs.lineNumbers,
        fontFamily: prefs.fontFamily,
        fontSize: prefs.fontSize,
        placeholder,
      };
    }
    appliedEditableRef.current = { view, editable: !locked };
    clearCompositionTimer();
    composingRef.current = false;
    const onScroll = (): void => {
      liveRef.current.onEditorScroll?.();
    };
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    viewRef.current = view;

    // 本地镜像初始化：编辑器文档为准；宿主草稿只作为「已同步」基准。
    syncState.latestDoc = view.state.doc;
    syncState.latestText = view.state.doc.toString();
    syncState.cachedTextDoc = view.state.doc;
    syncState.localDirty = syncState.latestText !== hostAtMount;
    track.markActive(false);
    syncState.lastPublished = hostAtMount;
    syncState.pendingPublished = [];
    rememberEditorDoc(key, view.state.doc);

    // 本地领先：立即补写宿主，并记住被顶掉的旧值——回声到达前的那次对账要忽略它。
    if (syncState.latestText !== hostAtMount) {
      syncState.supersededHostDraft = hostAtMount;
      publishDraftToHost(syncState, syncState.latestText, getActions());
      // 宿主此刻可能还没就绪（publish 空转）：停手后补一次，保证最终一致。
      scheduleIdlePublish();
    } else {
      syncState.supersededHostDraft = null;
    }

    // 控制面身份：重叠挂载时旧实例的卸载不得把新实例的控制面清空（见 cleanup）。
    const ctl: EditorControl = { flush: flushDraft, flushAndTrack, getDraft: readLatestText };
    if (props.editorCtlRef) props.editorCtlRef.current = ctl;
    props.onDraftText?.(syncState.latestText);
    const { empty: initEmpty, plain: initPlain } = classifyDoc(view.state.doc);
    props.onDraftMeta?.({ empty: initEmpty, plain: initPlain, dirty: false });
    // 行列指示按恢复后的选区初始化（否则要先动一下才显示真实位置）。
    const head = view.state.selection.main.head;
    caretOffsetRef.current = head;
    track.writePos(view.state.doc, head);
    if (autoFocus) view.focus();

    return () => {
      heightLock.release(false);
      releaseHeightLockRef.current = () => {};
      markTrackActiveRef.current = () => {};
      clearCompositionTimer();
      composingRef.current = false;
      view.scrollDOM.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushRef.current = () => {};
      clearDraftIdleTimer(syncState);
      // ---- 收尾不变量：只有「仍是该会话最新文档」的实例才允许回写（O(1) 引用比对） ----
      const liveDocRef = readEditorDocRef(key);
      if (liveDocRef === undefined || liveDocRef === view.state.doc) {
        const finalText = readLatestText();
        rememberEditorDoc(key, view.state.doc);
        // 把本会话最后一版本地草稿写回**本会话**（latestKeyActionsRef），不是新会话。
        const staleHost = syncState.lastPublished;
        const flushActions = latestKeyActionsRef.current.key === key ? latestKeyActionsRef.current.actions : undefined;
        if (flushActions && finalText !== syncState.lastPublished) {
          publishDraftToHost(syncState, finalText, flushActions);
        }
        // 记录「宿主应持有 / 写前投影」：同树重挂载的 props 滞后回声据此识别。
        rememberDetachedHost(key, finalText, staleHost);
        // 暂存编辑器状态（撤销栈 + 选区 + 文档 + 滚动），下次挂载原样装回。
        putEditorSnapshot(key, { state: view.state, scrollTop: view.scrollDOM.scrollTop });
      }
      if (appliedOptionsRef.current?.view === view) appliedOptionsRef.current = null;
      if (appliedEditableRef.current?.view === view) appliedEditableRef.current = null;
      track.cancel();
      // 重叠挂载时新实例可能已经接管了这两个共享句柄：按身份判断，别清别人的。
      if (props.editorCtlRef && props.editorCtlRef.current === ctl) props.editorCtlRef.current = null;
      if (viewRef.current === view) viewRef.current = null;
      leaveEditor(key);
      dispose3dCompat();
      clearEditorHooks(view, hooks);
      view.destroy();
    };
    // key 变化（切会话）= 换一份编辑器，各自历史互不串台。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // 脱离自动增高态（如切到手动拖高/侧栏/悬浮）时立刻释放任何进行中的高度锁。
  useEffect(() => {
    if (autoGrow !== true) releaseHeightLockRef.current();
  }, [autoGrow]);

  // ---- 官方草稿 → 编辑器回写（外部变化：pick / claim / 提交清空 / 会话切换） ----
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    reconcileExternalHostDraft({
      view,
      key,
      hostDraft,
      state: syncRef.current,
      flush: () => flushRef.current(),
      markTrackActive: () => markTrackActiveRef.current(),
      onDraftText: liveRef.current.onDraftText,
      onDraftMeta: liveRef.current.onDraftMeta,
    });
  }, [hostDraft, key]);

  // ---- 偏好（行号/字体）与占位文案热更新 ----
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const dispose = subscribeEditorPrefs(view, placeholder);
    const opts = currentOptions(placeholder);
    const prev = appliedOptionsRef.current;
    if (
      !prev ||
      prev.view !== view ||
      prev.lineNumbers !== opts.lineNumbers ||
      prev.fontFamily !== opts.fontFamily ||
      prev.fontSize !== opts.fontSize ||
      prev.placeholder !== opts.placeholder
    ) {
      appliedOptionsRef.current = { view, ...opts };
      applyEditorOptions(view, opts);
    }
    return dispose;
  }, [key, placeholder, viewRef]);

  // ---- busy 阶段软锁与 owner disabled（依赖含 key，切到锁定会话时同步锁定新 view） ----
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const nextEditable = !locked;
    const prev = appliedEditableRef.current;
    if (prev && prev.view === view && prev.editable === nextEditable) return;
    appliedEditableRef.current = { view, editable: nextEditable };
    setEditorEditable(view, nextEditable);
  }, [key, locked, viewRef]);

  return (
    <div className="dci-editor-wrap" data-solo={solo || undefined}>
      <div className="dci-cm-host" ref={hostRef} />
    </div>
  );
}

function currentOptions(placeholder: string): { lineNumbers: boolean; fontFamily: string; fontSize: number; placeholder: string } {
  const prefs = loadPrefs();
  return { lineNumbers: prefs.lineNumbers, fontFamily: prefs.fontFamily, fontSize: prefs.fontSize, placeholder };
}
