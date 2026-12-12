/**
 * Codinput 主体表面：头部行（编辑/预览双开关 + 拖动区）、编辑预览区
 * （左右分屏）、工具行。主输入（composer bar 遮蔽条目）与侧边标签页共用
 * 本表面；读写同一台官方输入机，草稿天然同源。底部数据行（StatsRow）固定
 * 留在 CodinputBar 原位，不随形态迁移。
 */

import type * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  ComposerFileIntakeTarget,
  ComposerKeyboard,
  ContinueState,
  InputActions,
  InputState,
  InputTriggerController,
  UseProjection,
} from '../host-types';
import { stash, useService } from '../services';
import { loadPrefs } from '../prefs';
import { bindSessionFilePicker } from '../attachments';
import { clearSessionDiag, diagError, diagSession, diagWindow } from '../diag';
import { IconEdit, IconEye } from '../icons';
import { t, useT } from '../i18n';
import { renderMarkdown } from '../markdown';
import { EditorPane, type EditorControl } from './EditorPane';
import { type FloatDragContext } from './FloatingShell';
import { InputSlotSeat } from './InputSlotSeat';
import { AttachmentsSeat, useOfficialAttachmentsActive } from './AttachmentsSeat';
import { Toolbar } from './Toolbar';
import { useAdaptiveOverlayHost } from './overlay-host';
import { PreviewPane } from './PreviewPane';
import { useBodyResize } from './useBodyResize';
import { useCardFileIntake } from './useCardFileIntake';
import { useDraftMirror } from './useDraftMirror';
import { useSplitScrollSync } from './useSplitScrollSync';
import { useSubmitController } from './useSubmitController';

/**
 * 官方 overlay 座位（`conversation.input.overlay`，list/session）：宿主官方
 * client-ui-input-trigger 的 MenuView（`/` 候选）、client-ui-commands 的
 * PopupSelectView（`/model` `/permission` 等弹层）、message-feedback 的
 * FeedbackDialog 都注册在这里。原样渲染进 `.dci-overlay-anchor`（与官方同构）。
 */
const OVERLAY_SLOT = 'conversation.input.overlay';

export interface CodinputSurfaceProps {
  sessionId: string | undefined;
  state: InputState | undefined;
  actions: InputActions | undefined;
  useProjection: UseProjection | undefined;
  /**
   * conversation.input.left / .right 条目的 standard props 原样面（宿主
   * kit − owner props），经 Toolbar 转给输入座位镜像转发渲染。
   */
  inputStandard?: Record<string, unknown> | undefined;
  /** 宿主 bar owner props 透传：占位文案与禁用。 */
  placeholder?: string;
  disabled?: boolean;
  /** 会话级阻塞（宿主 blocked）：编辑器与发送锁死，但停止钮仍可点（官方同款）。 */
  blocked?: boolean;
  /** 会话运行中（useSession s.running）：空草稿时主按钮变停止（官方同款）。 */
  running?: boolean;
  /** 是否允许运行中插话（普通会话与可续跑子智能体为 true）。 */
  steeringAvailable?: boolean;
  /** rc.3 Continue/Retry 信号（bar 条目层用 useSession/useProjection 读到后下发）。 */
  continueState?: ContinueState;
  /** 本 composer 的 occurrence：文档级粘贴路由按 main/embedded 选举。 */
  occurrence?: 'main' | 'embedded';
  /** rc.3 bar 注入的文档级粘贴路由注册器。 */
  registerFileIntake?: (target: ComposerFileIntakeTarget) => () => void;
  /** 侧栏形态（视觉略紧凑）。 */
  side?: boolean;
  /** 悬浮形态（卡片在 FloatingShell 内 portal 渲染；拖动由 FloatingShell 管理）。 */
  float?: boolean;
  /** 顶部行拖动区的 pointerdown（悬浮进出会话，FloatingShell 提供）。 */
  onDragZonePointerDown?: (event: React.PointerEvent<HTMLDivElement>, context?: FloatDragContext) => void;
}

export function CodinputSurface(props: CodinputSurfaceProps): JSX.Element {
  const {
    sessionId,
    state,
    actions,
    useProjection,
    inputStandard,
    placeholder,
    disabled,
    blocked,
    running,
    steeringAvailable,
    side,
    float,
    onDragZonePointerDown,
    continueState,
    occurrence,
    registerFileIntake,
  } = props;
  // 语言切换时整棵表面重渲染（文案都走 i18n 的 t()）。
  useT();
  // 官方附件条目是否可镜像（决定卡片层粘贴/拖放处理器是否让位给官方链路）。
  const officialAttachments = useOfficialAttachmentsActive(sessionId);

  const [editOn, setEditOn] = useState<boolean>(() => {
    const prefs = loadPrefs();
    return prefs.defaultEdit || !prefs.defaultPreview;
  });
  const [previewOn, setPreviewOn] = useState<boolean>(() => loadPrefs().defaultPreview);

  /** 宿主语义动作前同步草稿的控制面（EditorPane 挂载时填充）。 */
  const editorCtlRef = useRef<EditorControl | null>(null);
  const previewOnRef = useRef<boolean>(previewOn);
  previewOnRef.current = previewOn;

  const hostDraft = state?.draft ?? '';
  const { draftKind, previewDraft, onDraftMeta, onDraftText, getLiveDraft } = useDraftMirror({
    initialDraft: hostDraft,
    hostDraft,
    editOn,
    previewOn,
    sessionId,
    readEditorDraft: () => editorCtlRef.current?.getDraft(),
  });

  /** 遮罩层（官方菜单/弹层）里按下指针：宿主 pick/claim 会立即读写草稿，先同步。 */
  const onOverlayPointerDown = useCallback((): void => {
    editorCtlRef.current?.flushAndTrack();
  }, []);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const allowFloat = occurrence !== 'embedded';
  const isFloat = float === true && allowFloat;
  /** 官方 overlay 座位锚点（float/side 形态下由 overlay-host 改为固定自适应宿主）。 */
  const overlayHostRef = useRef<HTMLDivElement | null>(null);
  const overlayAdaptive = side === true || isFloat;
  useAdaptiveOverlayHost(overlayHostRef, cardRef, overlayAdaptive);
  const viewRef = useRef<EditorView | null>(null);
  const caretRef = useRef<number | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const { bodyHeight, startDrag, resetBodyHeight } = useBodyResize({ bodyRef, side, isFloat });

  // 服务响应式读取：conversation 异步就绪时立即触发重算；会话面瞬时未绑定时再短轮询兜底。
  const conversation = useService('conversation');
  const [, setSvcEpoch] = useState(0);

  useEffect(() => {
    // 至少开启一个开关。
    if (!editOn && !previewOn) setEditOn(true);
  }, [editOn, previewOn]);

  // 逐会话解析官方服务面：触发管线 + 键盘面（每次渲染现解析，跟随会话绑定换代）。
  const resolveTriggers = (): InputTriggerController | undefined => {
    if (!sessionId || !conversation) return undefined;
    try {
      return conversation.input.inputTriggers(sessionId) ?? undefined;
    } catch {
      return undefined;
    }
  };
  const resolveKeyboard = (): ComposerKeyboard | undefined => {
    if (!sessionId || !conversation) return undefined;
    try {
      return conversation.input.keyboard(sessionId);
    } catch {
      return undefined;
    }
  };
  const triggers = resolveTriggers();
  const keyboard = resolveKeyboard();

  // conversation 已就绪但该会话的触发器/键盘面瞬时不可解析时的短轮询兜底。
  useEffect(() => {
    if (!sessionId || !conversation || (triggers && keyboard)) return;
    const timer = window.setInterval(() => setSvcEpoch((n) => n + 1), 300);
    const stop = window.setTimeout(() => window.clearInterval(timer), 10_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [sessionId, conversation, triggers, keyboard]);

  // 文件拾取绑定：官方 InputBar 挂载时把 shell 的 filePicker 绑给自己，卸载解绑。
  useEffect(() => {
    if (!sessionId || !conversation) return;
    return bindSessionFilePicker(sessionId);
  }, [sessionId, conversation]);

  // 诊断口：__dshCodinputSessionId / Triggers / Keyboard（docs/idea.md 附录约定）。
  useEffect(() => {
    diagSession(sessionId ?? null);
    const w = diagWindow();
    const shellMarker = sessionId ? { surface: true, side: side === true } : undefined;
    if (sessionId) {
      if (triggers) w.__dshCodinputTriggers[sessionId] = triggers;
      if (keyboard) w.__dshCodinputKeyboard[sessionId] = keyboard;
      w.__dshCodinputShell[sessionId] = shellMarker;
    }
    return () => {
      clearSessionDiag(sessionId, triggers, keyboard, shellMarker);
    };
  }, [sessionId, triggers, keyboard, side]);

  const caretMoved = useCallback((caret: number): void => {
    caretRef.current = caret;
  }, []);

  const flushEditorDraft = useCallback((): void => {
    editorCtlRef.current?.flush();
  }, []);

  const {
    inert,
    sending,
    machineBusy,
    canSteer,
    primarySubmitMode,
    primaryStops,
    primaryRetries,
    sendDisabled,
    onEnterSend,
    onClickSend,
    onStop,
    onRetry,
  } = useSubmitController({
    sessionId,
    state,
    actions,
    keyboard,
    disabled,
    blocked,
    running,
    steeringAvailable,
    continueState,
    draftKind,
    flushDraft: flushEditorDraft,
    getLiveDraft,
  });

  const notify = useMemo(() => notifyFor(sessionId), [sessionId]);
  const bindFileIntake = useMemo(
    () => (registerFileIntake ? (target: ComposerFileIntakeTarget) => registerFileIntake(target) : undefined),
    [registerFileIntake],
  );
  const { dropActive, onPasteCapture, onDragOverCapture, onDragLeave, onDropCapture } = useCardFileIntake({
    cardRef,
    sessionId,
    actions,
    occurrence,
    officialAttachments,
    inert,
    machineBusy,
    notify,
    bindFileIntake,
  });

  const html = useMemo(
    () => (previewOn ? renderMarkdown(previewDraft, { surface: 'preview' }) : ''),
    [previewDraft, previewOn],
  );
  const { onEditorScroll, syncSplitScroll } = useSplitScrollSync({
    editOn,
    previewOn,
    previewOnRef,
    viewRef,
    previewRef,
    html,
    sessionId,
  });

  const toggleEdit = (): void => {
    if (!editOn && previewOn) setEditOn(true);
    else if (editOn && previewOn) setEditOn(false);
  };
  const togglePreview = (): void => {
    if (!previewOn && editOn) setPreviewOn(true);
    else if (previewOn && editOn) setPreviewOn(false);
  };

  const placeholderText = placeholder ?? t('editor.placeholder');

  const onDragZoneDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      if (occurrence === 'embedded') return;
      const barNode = cardRef.current?.closest('.dci-bar-root');
      onDragZonePointerDown?.(event, {
        sessionId,
        barRoot: barNode instanceof HTMLElement ? barNode : null,
        occurrence,
      });
    },
    [occurrence, onDragZonePointerDown, sessionId],
  );

  return (
    <div className="dci-surface" data-side={side || undefined} data-float={isFloat || undefined}>
      <div
        className="dci-card"
        data-composer-card="codinput"
        data-occurrence={occurrence}
        data-session-id={sessionId}
        data-drop={dropActive || undefined}
        ref={cardRef}
        onPasteCapture={onPasteCapture}
        onDragOverCapture={onDragOverCapture}
        onDragLeave={onDragLeave}
        onDropCapture={onDropCapture}
      >
        {/* 官方 overlay 座位渲染点（官方 InputBar .overlayAnchor 同构）。 */}
        <div className="dci-overlay-anchor" data-composer-overlay
          data-adaptive={overlayAdaptive ? '' : undefined}
          ref={overlayHostRef}
          onPointerDownCapture={onOverlayPointerDown}
        >
          {sessionId !== undefined ? (
            <InputSlotSeat slot={OVERLAY_SLOT} sessionId={sessionId} standard={inputStandard} />
          ) : null}
        </div>
        <div className="dci-rip" data-axis="y" data-side="top" onPointerDown={startDrag} onDoubleClick={resetBodyHeight} />
        <div className="dci-accessory">
          <Tooltip label={t('head.edit')} side="top" delayMs={500} portal>
            <button type="button" className="dci-iconbtn" data-on={editOn} onClick={toggleEdit} aria-label={t('head.edit')}>
              <IconEdit size={14} />
            </button>
          </Tooltip>
          <Tooltip label={t('head.preview')} side="top" delayMs={500} portal>
            <button type="button" className="dci-iconbtn" data-on={previewOn} onClick={togglePreview} aria-label={t('head.preview')}>
              <IconEye size={14} />
            </button>
          </Tooltip>
          {/* 主输入卡片：顶部居中抓取条与空白拖动区——一拖自动脱出悬浮，拖回底部自动回普通。
              使用官方 Tooltip 原语保持与其余按钮一致的悬停提示样式（不用原生 title）。 */}
          {!side && allowFloat ? (
            <Tooltip label={isFloat ? t('float.dragToMove') : t('float.dragToFloat')} side="top" delayMs={500} portal>
              <div
                className="dci-float-dragzone"
                aria-label={isFloat ? t('float.dragToMove') : t('float.dragToFloat')}
                onPointerDown={onDragZoneDown}
              />
            </Tooltip>
          ) : null}
        </div>

        {/* 官方附件座位（0.5.0）：条目可镜像时渲染官方 ComposerAttachments；缺席时回退自绘。 */}
        <AttachmentsSeat
          sessionId={sessionId}
          state={state}
          actions={actions}
          standard={inputStandard}
          useProjection={useProjection}
          disabled={inert}
          machineBusy={machineBusy}
          onNotify={notify}
        />

        <div
          className="dci-body"
          ref={bodyRef}
          data-split={editOn && previewOn}
          data-resized={!side && !isFloat && bodyHeight !== null ? 'true' : undefined}
          onScrollCapture={syncSplitScroll}
          style={
            !side && !isFloat && bodyHeight !== null
              ? ({ '--dci-body-h': `${bodyHeight}px`, '--dci-body-max': `${bodyHeight}px` } as React.CSSProperties)
              : undefined
          }
        >
          {editOn ? (
            <EditorPane
              state={state}
              actions={actions}
              triggers={triggers}
              keyboard={keyboard}
              onSendGesture={onEnterSend}
              placeholder={placeholderText}
              viewRef={viewRef}
              editorCtlRef={editorCtlRef}
              onDraftText={onDraftText}
              onDraftMeta={onDraftMeta}
              onEditorScroll={onEditorScroll}
              bodyRef={bodyRef}
              autoGrow={!side && !isFloat && bodyHeight === null}
              onCaretMoved={caretMoved}
              disabled={inert || sending}
              autoFocus={occurrence !== 'embedded'}
              solo={!previewOn}
              stateKey={sessionId ?? 'hero'}
            />
          ) : null}
          {previewOn ? (
            <PreviewPane html={html} solo={!editOn} previewRef={previewRef} />
          ) : null}
        </div>

        <Toolbar
          sessionId={sessionId}
          state={state}
          actions={actions}
          triggers={triggers}
          keyboard={keyboard}
          caretRef={caretRef}
          useProjection={useProjection}
          disabled={disabled === true}
          blocked={blocked === true}
          running={running === true}
          primaryStops={primaryStops}
          primaryRetries={primaryRetries}
          onRetry={onRetry}
          onStop={onStop}
          subagentActive={continueState?.subagentActive}
          onNotify={notify}
          onSend={onClickSend}
          primarySubmitMode={primarySubmitMode}
          steeringAvailable={canSteer}
          sendDisabled={sendDisabled}
          inputStandard={inputStandard}
          draftKind={draftKind}
          getDraft={getLiveDraft}
          onBeforeHostAction={onOverlayPointerDown}
        />
      </div>
    </div>
  );
}

function notifyFor(sessionId: string | undefined): ((level: 'info' | 'error', text: string) => void) | undefined {
  if (!sessionId) return undefined;
  return (level, text) => {
    try {
      const actx = stash.sessions?.scope(sessionId);
      if (!actx || !stash.conversation) return;
      stash.conversation.input.for(actx).notify(level, text);
    } catch (error) {
      diagError('notify', error);
    }
  };
}
