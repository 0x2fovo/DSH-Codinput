/** 宿主服务面的最小结构类型（零运行时宿主依赖，鸭子类型消费）。 */

export interface HostObservable<T> { getSnapshot(): T; subscribe(fn: () => void): () => void }
export interface ClientContext {
  inject(services: readonly string[], fn: (scope: Record<string, unknown>) => void): void;
  effect(fn: () => (() => void) | void, label?: string): void;
  slots: SlotsService;
}
export interface SlotRegisterOptions {
  name: string; key?: string; id?: string; order?: number;
  label?: string | (() => string); priority?: number;
  inject?: (...args: unknown[]) => Record<string, unknown>;
  locale?: string; registrant?: string;
}
export interface SlotsService {
  register(options: SlotRegisterOptions, component: unknown): () => void;
  entries?(key: string): readonly unknown[];
  subscribe?(key: string, fn: () => void): () => void;
}
export interface SlotEntryLike {
  readonly component?: unknown; readonly locale?: string; readonly registrant?: string;
  readonly inject?: (...args: unknown[]) => Record<string, unknown>;
  readonly options?: {
    readonly id?: string; readonly key?: string; readonly order?: number;
    readonly priority?: number; readonly registrant?: string;
  };
}

export type DraftAttachmentId = string;
export type InputPhase = 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending';
export interface InputState {
  readonly draft: string; readonly attachmentIds: readonly DraftAttachmentId[];
  readonly draftRev: number; readonly phase: InputPhase; readonly queue: readonly unknown[];
  readonly claim?: { readonly token: string; readonly hint?: string; readonly attachments?: boolean };
}
export interface InputActions {
  setDraft(text: string): void;
  addAttachments(ids: readonly DraftAttachmentId[]): boolean;
  removeAttachment(id: DraftAttachmentId): void;
  submit(): void;
}
export interface ComposerKeyboard {
  readonly snapshot: InputState;
  submit(mode: string, source?: string): void;
  steerQueue(): void;
  arbitrate(key: string, composing: boolean): 'consumed' | 'pick-highlighted' | 'pass';
  dismissPopup(): void;
}
export interface TriggerHit {
  readonly trigger: '/' | '@'; readonly query: string; readonly quoted: boolean;
  readonly position: 'leading' | 'inline';
  readonly span: { readonly start: number; readonly end: number; readonly draftRev: number };
}
export interface MenuState { readonly open: boolean; readonly hit: TriggerHit | null; readonly generation: number }
export interface InputTriggerController {
  readonly menu: HostObservable<MenuState>;
  readonly launcher: HostObservable<string | null>;
  track(draft: string, caret: number, guard: { readonly tier: 'plain' | 'claimed' | 'frozen' }, draftRev: number): void;
  arbitrate(key: string, composing: boolean): 'consumed' | 'pick-highlighted' | 'pass';
  onSpace(): boolean;
  toggleSource(source: string, hit: TriggerHit): void;
  dismiss(): void;
}

export interface ComposerAttachment { kind: 'image' | 'file'; id: DraftAttachmentId; file: File; previewUrl?: string }
export interface SessionInput extends InputActions {
  notify(level: 'info' | 'error', text: string): void;
  readonly state: HostObservable<InputState>;
}
export interface ConversationFace {
  readonly input: {
    for(actx: unknown): SessionInput;
    shell(id: string): SessionInput & { bindFilePicker?(picker: { available(): boolean; open(): void }): () => void };
    keyboard(id: string): ComposerKeyboard;
    inputTriggers(id: string): InputTriggerController | undefined;
  };
  createDrafts(sessionId: string, files: readonly File[], uploadImages?: boolean): readonly ComposerAttachment[];
  releaseDraftAttachment(id: DraftAttachmentId): void;
  releaseDraftAttachments(attachments: readonly ComposerAttachment[]): void;
  resolveDraftAttachments(ids: readonly DraftAttachmentId[]): readonly ComposerAttachment[];
  retryFileUpload(sessionId: string, id: DraftAttachmentId): void;
  resumeQueue?(): Promise<void>;
  readonly fileUploads: HostObservable<Record<string, unknown>>;
}
export interface SessionsFace {
  binding(id: string):
    | {
        readonly session: {
          command(line: string): Promise<{ ok: boolean; value?: { matched?: boolean } }>;
          getSnapshot?(): HostSessionSnapshot;
        };
      }
    | undefined;
  scope(id: string): unknown;
}
export interface SidebarRightFace {
  isExpanded?(): boolean; toggleExpanded?(): void;
  openTab?(kind: string): void; openTabIn?(sessionId: string, kind: string): void; focus?(tabId: string): void;
}
export interface SidebarRightTabsFace { register(def: Record<string, unknown>): () => void }
export interface CommandUiFace {
  register(contribution: Record<string, unknown>): () => void;
  candidates?(session: unknown, req: { readonly query: string }): Promise<unknown[]>;
}

export interface ModelCatalogModel {
  readonly id: string; readonly name: string; readonly description?: string;
  readonly reasoning?: {
    readonly efforts: readonly { readonly id: string; readonly name: string; readonly description?: string }[];
    readonly defaultEffort?: string;
  };
}
export interface ModelProviderGroup { readonly id: string; readonly name: string; readonly models: readonly ModelCatalogModel[] }
export interface ModelSelection { readonly provider: string; readonly model: string; readonly reasoningEffort?: string }
export interface ModelCatalog { readonly default?: ModelSelection; readonly groups: readonly ModelProviderGroup[] }
export interface ModelDirectoriesFace {
  directoryFor?<TSnapshot = unknown>(id: string):
    | { readonly store: HostObservable<TSnapshot>; load(): Promise<unknown>; select(selection: ModelSelection): Promise<void> }
    | undefined;
}

export interface HostSessionSnapshot {
  readonly running?: boolean; readonly openState?: string; readonly removed?: boolean;
  readonly subagent?: { readonly address?: { readonly mode?: unknown } } | null;
  readonly pendingSubmissions?: readonly unknown[];
}
export interface UseProjection {
  <T = unknown>(key: string): T | undefined;
  <T>(key: string, selector: (value: unknown) => T): T | undefined;
}
export interface ContinueState {
  readonly retry: ((failureSeq: number) => void) | undefined;
  readonly retryableFailure: number | undefined;
  readonly pendingHumanInput: boolean; readonly historyOpen: boolean;
  readonly submissionPending: boolean; readonly removed: boolean; readonly subagentActive: boolean;
}
export interface ComposerFileIntakeTarget {
  readonly card: HTMLElement; readonly occurrence: 'main' | 'embedded';
  readonly accepts: () => boolean;
  readonly add: (files: readonly File[], directories?: ReadonlySet<File>) => void;
}
export type UseAccess = (capability: string) => boolean | undefined;
export interface SessionMaybeStandard {
  useSession: <S>(sel: (s: HostSessionSnapshot | undefined) => S) => S | undefined;
  sessionId: string | undefined;
  useInput: <S>(sel: (s: InputState) => S) => S | undefined;
  inputActions: InputActions | undefined;
  useProjection: UseProjection;
  useAccess?: UseAccess;
}
export interface SessionStandard {
  useSession: <S>(sel: (s: HostSessionSnapshot | undefined) => S) => S;
  sessionId: string;
  useInput: <S>(sel: (s: InputState) => S) => S;
  inputActions: InputActions;
  useProjection: UseProjection;
  useAccess?: UseAccess;
}
export interface SidebarTabInfo {
  readonly sidebar: { readonly expanded: boolean; readonly fullscreen: boolean };
  readonly tab: {
    readonly visible: boolean; readonly id?: string; readonly title?: string;
    readonly actions?: { readonly close?: () => void };
  };
}
export interface UserTextTransformContextFace { read(key: string): unknown }
export interface UserTextNodeFace { readonly id: string; readonly start: number; readonly end: number; readonly data: Record<string, unknown> }
export interface UserTextRuleFace {
  readonly id: string; readonly order: number;
  match(text: string, from: number, context: UserTextTransformContextFace): UserTextNodeFace | undefined;
}
export interface UiConversationFace { readonly userText?: { register?(rule: UserTextRuleFace): () => void } }
