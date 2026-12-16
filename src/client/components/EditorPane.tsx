/**
 * CodeMirror 6 editor pane: on-demand draft publishing, minimal external diff sync,
 * trigger tracking, auto-grow repeat height-lock, and menu/IME/hotkey arbitration.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { Transaction, type Text } from '@codemirror/state';
import type { ComposerKeyboard, InputState, InputActions, InputTriggerController } from '../host-types';
import * as cm from '../cm';
import { adjudicateSpace, arbitrateForMenu, reportTrack } from '../triggers';
import { loadPrefs, usePref, type CodinputPrefs } from '../prefs';
import { matchEvent } from '../hotkey';
import { diagDebug } from '../diag';

export interface EditorControl {
  flush(): void;
  flushAndTrack(): void;
  getDraft(): string;
}

export interface DraftMeta { readonly empty: boolean; readonly plain: boolean; readonly dirty: boolean }

export interface EditorPaneProps {
  state: InputState | undefined;
  actions: InputActions | undefined;
  triggers: InputTriggerController | undefined;
  keyboard?: ComposerKeyboard;
  onSendGesture(): void;
  placeholder: string;
  viewRef: { current: EditorView | null };
  editorCtlRef?: { current: EditorControl | null };
  onDraftText?(text: string): void;
  onDraftMeta?(meta: DraftMeta): void;
  onEditorScroll?(): void;
  bodyRef?: { current: HTMLDivElement | null };
  autoGrow?: boolean;
  onCaretMoved?(caret: number): void;
  autoFocus?: boolean;
  disabled?: boolean;
  solo?: boolean;
  livePreview?: boolean;
  stateKey?: string;
}

interface DraftSync {
  latestDoc: Text | null; cachedDoc: Text | null; latestText: string; localDirty: boolean;
  lastPublished: string; pending: string[]; superseded: string | null; idleTimer: number;
}

const IDLE_PUBLISH_MS = 500;
const noop = (): void => {};
const selectMarkdownMono = (p: CodinputPrefs): boolean => p.markdownMono;

const readDraft = (s: DraftSync): string => {
  if (s.latestDoc !== null && s.cachedDoc !== s.latestDoc) {
    s.latestText = s.latestDoc.toString();
    s.cachedDoc = s.latestDoc;
  }
  return s.latestText;
};

function publishDraft(s: DraftSync, text: string, target: InputActions | undefined): void {
  if (!target) return;
  if (text === s.lastPublished) { s.localDirty = false; return; }
  try { target.setDraft(text); } catch (err) { diagDebug('setDraft failed', err); return; }
  s.lastPublished = text;
  s.pending.push(text);
  if (s.pending.length > 64) s.pending.shift();
  if (s.cachedDoc === s.latestDoc && text === s.latestText) s.localDirty = false;
}

/** O(1) check of immutable CM Text for empty / non-command state without serializing. */
function classifyDoc(doc: Text): { empty: boolean; plain: boolean } {
  const iter = doc.iter();
  while (!iter.next().done) {
    const chunk = iter.value;
    for (let i = 0; i < chunk.length; i += 1) {
      const code = chunk.charCodeAt(i);
      if (code !== 32 && code !== 10 && code !== 9 && code !== 13) return { empty: false, plain: code !== 47 };
    }
  }
  return { empty: true, plain: false };
}

function tokenStart(text: string, end: number): number {
  let i = end - 1;
  for (const floor = Math.max(0, end - 256); i >= floor; i -= 1) {
    const ch = text.charAt(i);
    if (ch === ' ' || ch === '\n' || ch === '\t') break;
  }
  return i + 1;
}

const isTriggerChar = (ch: string) => ch === '/' || ch === '@';
const justStartedTrigger = (text: string, caret: number) => {
  const start = tokenStart(text, caret);
  return caret - start === 1 && isTriggerChar(text.charAt(start));
};
const tokenStartsWithTrigger = (slice: string) => {
  const start = tokenStart(slice, slice.length);
  return start < slice.length && isTriggerChar(slice.charAt(start));
};

export function EditorPane(props: EditorPaneProps): JSX.Element {
  const { state, placeholder, autoFocus, viewRef, disabled, solo, stateKey, autoGrow } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const composingRef = useRef(false);
  const compTimerRef = useRef(0);
  const caretOffsetRef = useRef(0);
  const syncRef = useRef<DraftSync>({
    latestDoc: null, cachedDoc: null, latestText: '', localDirty: false,
    lastPublished: '', pending: [], superseded: null, idleTimer: 0,
  });
  const opsRef = useRef({ flush: noop, markTrack: noop, releaseLock: noop });
  const appliedOptsRef = useRef<{ view: EditorView; sig: string } | null>(null);
  const appliedEditRef = useRef<{ view: EditorView; editable: boolean } | null>(null);
  const appliedLiveRef = useRef<{ view: EditorView; live: boolean; mono: boolean } | null>(null);
  const markdownMono = usePref(selectMarkdownMono);
  const liveRef = useRef(props);
  liveRef.current = props;

  const hostDraft = state?.draft ?? '';
  const key = stateKey ?? 'default';
  // Keep latest hydrated actions per session key so layout cleanup flushes to the departing session.
  const latestKeyActionsRef = useRef<{ key: string; actions: InputActions | undefined }>({ key, actions: props.actions });
  useLayoutEffect(() => { latestKeyActionsRef.current = { key, actions: props.actions }; }, [key, props.actions]);

  const locked = disabled === true || (state !== undefined && (state.phase === 'adjudicating' || state.phase === 'submitting'));

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const prefs = loadPrefs();
    const { shadow, mount, posEl } = cm.ensureEditorShadow(host);
    const sync = syncRef.current;

    const clearComp = () => { if (compTimerRef.current !== 0) { window.clearTimeout(compTimerRef.current); compTimerRef.current = 0; } };
    const clearIdle = () => { if (sync.idleTimer !== 0) { window.clearTimeout(sync.idleTimer); sync.idleTimer = 0; } };
    const readText = () => readDraft(sync);
    const flushDraft = (): void => {
      clearIdle();
      if (!sync.localDirty && sync.latestText === sync.lastPublished) return;
      const text = readText();
      if (text !== sync.lastPublished) publishDraft(sync, text, liveRef.current.actions);
      else sync.localDirty = false;
    };
    const scheduleIdle = (): void => {
      clearIdle();
      sync.idleTimer = window.setTimeout(() => { sync.idleTimer = 0; publishDraft(sync, readText(), liveRef.current.actions); }, IDLE_PUBLISH_MS);
    };

    let lastLine = -1; let lastCol = -1; let trackRaf = 0; let trackActive = false;
    let pendingTrack: { doc: Text; docChanged: boolean; caret: number } | null = null;

    const writePos = (doc: Text, caret: number): void => {
      const c = Math.max(0, Math.min(doc.length, caret));
      const line = doc.lineAt(c);
      const col = c - line.from + 1;
      if (lastLine === line.number && lastCol === col) return;
      lastLine = line.number; lastCol = col;
      posEl.textContent = `${line.number}, ${col}`;
    };

    const scheduleTrack = (doc: Text, docChanged: boolean, caret: number): void => {
      pendingTrack = { doc, docChanged: docChanged || (pendingTrack?.docChanged ?? false), caret };
      if (trackRaf !== 0) return;
      trackRaf = requestAnimationFrame(() => {
        trackRaf = 0;
        const p = pendingTrack; pendingTrack = null;
        if (!p) return;
        writePos(p.doc, p.caret);
        const cur = liveRef.current;
        if (p.docChanged) cur.onDraftMeta?.({ ...classifyDoc(p.doc), dirty: true });
        const slice = p.doc.sliceString(Math.max(0, p.caret - 256), p.caret);
        const inTrigger = tokenStartsWithTrigger(slice);
        if (cur.triggers?.menu.getSnapshot().open === true || inTrigger || trackActive) {
          const fullText = readText();
          if (cur.triggers && (sync.localDirty || fullText !== sync.lastPublished) && justStartedTrigger(slice, slice.length)) {
            publishDraft(sync, fullText, cur.actions);
          }
          reportTrack(cur.triggers, fullText, p.caret, cur.keyboard?.snapshot ?? cur.state);
          trackActive = inTrigger || cur.triggers?.menu.getSnapshot().open === true;
        }
      });
    };

    const flushAndTrack = (): void => {
      flushDraft();
      const live = liveRef.current;
      reportTrack(live.triggers, readText(), caretOffsetRef.current, live.keyboard?.snapshot ?? live.state);
      trackActive = true;
    };

    // Auto-grow repeat height-lock to avoid per-line host relayout on key-repeat.
    let lockEl: HTMLDivElement | null = null;
    let lockMaxH = 0; let lockStepAt = 0; let lockTimer = 0; let lockCustomLB = false;
    const releaseLock = (scroll = true): void => {
      if (lockTimer !== 0) { window.clearTimeout(lockTimer); lockTimer = 0; }
      lockCustomLB = false;
      const el = lockEl;
      if (!el) return;
      lockEl = null; el.style.height = '';
      if (scroll && viewRef.current) {
        viewRef.current.dispatch({ effects: EditorView.scrollIntoView(viewRef.current.state.selection.main.head) });
      }
    };
    const engageLock = (v: EditorView, growing: boolean, customLB = false): void => {
      const bodyEl = liveRef.current.autoGrow === true ? liveRef.current.bodyRef?.current ?? null : null;
      if (!bodyEl) return;
      if (customLB) lockCustomLB = true;
      const now = performance.now();
      if (lockEl !== bodyEl) {
        const maxRaw = parseFloat(getComputedStyle(bodyEl).maxHeight);
        lockMaxH = Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : window.innerHeight * 0.46;
        bodyEl.style.height = `${bodyEl.getBoundingClientRect().height}px`;
        lockEl = bodyEl; lockStepAt = now;
      } else if (growing && now - lockStepAt >= 200) {
        const curLocked = parseFloat(bodyEl.style.height) || 0;
        const desired = Math.min(lockMaxH, Math.max(curLocked, v.scrollDOM.scrollHeight));
        if (curLocked < lockMaxH - 1 && desired > curLocked + 1) { bodyEl.style.height = `${desired}px`; lockStepAt = now; }
      }
      if (lockTimer !== 0) window.clearTimeout(lockTimer);
      lockTimer = window.setTimeout(() => releaseLock(true), 180);
    };

    opsRef.current = { flush: flushDraft, markTrack: () => { trackActive = true; }, releaseLock: () => releaseLock(true) };
    const onPageHide = () => flushDraft();
    const onVisChange = () => { if (document.visibilityState === 'hidden') flushDraft(); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisChange);

    const hooks: cm.EditorHooks = {
      onKeydown: (v, e) => {
        const triggers = liveRef.current.triggers;
        const composing = composingRef.current || e.isComposing || e.keyCode === 229;
        if (triggers?.menu.getSnapshot().open === true && (e.key === 'Enter' || e.key === 'Tab')) flushAndTrack();
        if (arbitrateForMenu(triggers, e, composing)) { e.preventDefault(); return true; }
        if (composing) return false;
        if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const { empty, plain } = classifyDoc(v.state.doc);
          if (!empty && !plain) { flushAndTrack(); if (adjudicateSpace(triggers)) { e.preventDefault(); return true; } }
        }
        const p = loadPrefs();
        if (matchEvent(p.sendHotkey, e)) { releaseLock(true); flushDraft(); e.preventDefault(); liveRef.current.onSendGesture(); return true; }
        const customLB = matchEvent(p.lineBreakHotkey, e) && p.lineBreakHotkey !== 'enter';
        if (e.repeat) {
          if (customLB || e.key === 'Enter') engageLock(v, true, customLB);
          else if (e.key === 'Backspace' || e.key === 'Delete') engageLock(v, false);
        }
        if (customLB) {
          e.preventDefault();
          const sel = v.state.selection.main;
          v.dispatch({ changes: { from: sel.from, to: sel.to, insert: '\n' }, selection: { anchor: sel.from + 1 }, scrollIntoView: true });
          return true;
        }
        return false;
      },
      onKeyup: (_v, e) => {
        if (lockEl && (lockCustomLB || /^(Enter|Backspace|Delete)$/.test(e.key) || matchEvent(loadPrefs().lineBreakHotkey, e))) releaseLock(true);
      },
      onLocalChange: (doc) => { sync.latestDoc = doc; sync.localDirty = true; cm.rememberEditorDoc(key, doc); scheduleIdle(); },
      onCaret: (doc, docChanged, caret) => {
        sync.latestDoc = doc; caretOffsetRef.current = caret;
        liveRef.current.onCaretMoved?.(caret); scheduleTrack(doc, docChanged, caret);
      },
      onCompositionChange: (composing) => {
        clearComp();
        if (composing) { composingRef.current = true; return; }
        compTimerRef.current = window.setTimeout(() => { compTimerRef.current = 0; composingRef.current = false; }, 0);
      },
      onFocusChange: (focused) => { if (!focused) { releaseLock(true); flushDraft(); } },
    };

    const concurrent = cm.enterEditor(key);
    const hostAtMount = props.state?.draft ?? '';
    const restored = cm.takeEditorSnapshot(key);
    const liveDoc = cm.readEditorDoc(key);
    const snapDoc = restored?.state.doc.toString();
    const localDoc = concurrent ? (liveDoc ?? snapDoc ?? hostAtMount) : (snapDoc ?? liveDoc ?? hostAtMount);
    const detached = cm.takeDetachedHost(key);
    const staleEcho = detached !== undefined && Date.now() - detached.at < 300 && hostAtMount === detached.stale && detached.stale !== detached.published;
    const seedDoc = concurrent || snapDoc === undefined || staleEcho ? localDoc : hostAtMount;
    const reuseSnap = restored !== undefined && seedDoc === snapDoc;

    const live = liveRef.current.livePreview === true;
    const view = new EditorView({
      state: reuseSnap ? restored.state : cm.createEditorState(
        cm.createEditorExtensions({
          lineNumbers: prefs.lineNumbers, fontFamily: prefs.fontFamily, fontSize: prefs.fontSize,
          placeholder, editable: !locked, livePreview: live, markdownMono: prefs.markdownMono,
        }),
        seedDoc,
      ),
      parent: mount, root: shadow,
    });
    cm.setEditorHooks(view, hooks);
    const dispose3d = cm.installEditor3dCompat(view, host);
    if (reuseSnap) {
      view.scrollDOM.scrollTop = restored.scrollTop;
      cm.setEditorEditable(view, !locked);
      cm.setEditorLivePreview(view, live, prefs.markdownMono);
      appliedOptsRef.current = null;
    } else {
      cm.markEditorLivePreview(view, live);
      appliedOptsRef.current = { view, sig: `${prefs.lineNumbers}|${prefs.fontFamily}|${prefs.fontSize}|${placeholder}` };
    }
    appliedEditRef.current = { view, editable: !locked };
    appliedLiveRef.current = { view, live, mono: prefs.markdownMono };
    clearComp(); composingRef.current = false;
    const onScroll = () => { liveRef.current.onEditorScroll?.(); };
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    viewRef.current = view;

    const text0 = view.state.doc.toString();
    Object.assign(sync, {
      latestDoc: view.state.doc, cachedDoc: view.state.doc, latestText: text0,
      localDirty: text0 !== hostAtMount, lastPublished: hostAtMount, pending: [],
      superseded: text0 !== hostAtMount ? hostAtMount : null,
    });
    cm.rememberEditorDoc(key, view.state.doc);
    if (text0 !== hostAtMount) { publishDraft(sync, text0, liveRef.current.actions); scheduleIdle(); }

    const ctl: EditorControl = { flush: flushDraft, flushAndTrack, getDraft: readText };
    if (props.editorCtlRef) props.editorCtlRef.current = ctl;
    props.onDraftText?.(text0);
    props.onDraftMeta?.({ ...classifyDoc(view.state.doc), dirty: false });
    caretOffsetRef.current = view.state.selection.main.head;
    writePos(view.state.doc, caretOffsetRef.current);
    if (autoFocus) view.focus();

    return () => {
      releaseLock(false);
      opsRef.current = { flush: noop, markTrack: noop, releaseLock: noop };
      clearComp(); composingRef.current = false; clearIdle();
      view.scrollDOM.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisChange);
      const liveDocRef = cm.readEditorDocRef(key);
      if (liveDocRef === undefined || liveDocRef === view.state.doc) {
        const finalText = readText();
        cm.rememberEditorDoc(key, view.state.doc);
        const staleHost = sync.lastPublished;
        const flushActions = latestKeyActionsRef.current.key === key ? latestKeyActionsRef.current.actions : undefined;
        if (flushActions && finalText !== sync.lastPublished) publishDraft(sync, finalText, flushActions);
        cm.rememberDetachedHost(key, finalText, staleHost);
        cm.putEditorSnapshot(key, { state: view.state, scrollTop: view.scrollDOM.scrollTop });
      }
      if (appliedOptsRef.current?.view === view) appliedOptsRef.current = null;
      if (appliedEditRef.current?.view === view) appliedEditRef.current = null;
      if (appliedLiveRef.current?.view === view) appliedLiveRef.current = null;
      if (trackRaf !== 0) { cancelAnimationFrame(trackRaf); trackRaf = 0; }
      pendingTrack = null;
      if (props.editorCtlRef?.current === ctl) props.editorCtlRef.current = null;
      if (viewRef.current === view) viewRef.current = null;
      cm.leaveEditor(key); dispose3d(); cm.clearEditorHooks(view, hooks); view.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => { if (autoGrow !== true) opsRef.current.releaseLock(); }, [autoGrow]);

  // External hostDraft -> editor minimal diff reconciliation.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const s = syncRef.current;
    const hasUnsynced = readDraft(s) !== s.lastPublished;
    if (!hasUnsynced) s.localDirty = false;
    const pIdx = s.pending.indexOf(hostDraft);
    if (pIdx !== -1) { s.pending.splice(0, pIdx + 1); s.superseded = null; return; }
    if (hostDraft === s.lastPublished) { s.superseded = null; return; }
    const wasSuperseded = hostDraft === s.superseded;
    s.superseded = null;
    if (wasSuperseded || hasUnsynced) { if (hasUnsynced) opsRef.current.flush(); return; }

    const current = view.state.doc.toString();
    s.lastPublished = hostDraft; s.pending = []; s.localDirty = false;
    if (hostDraft === current) return;

    s.latestText = hostDraft;
    opsRef.current.markTrack();
    let prefix = 0;
    const maxPre = Math.min(current.length, hostDraft.length);
    while (prefix < maxPre && current.charCodeAt(prefix) === hostDraft.charCodeAt(prefix)) prefix += 1;
    let suffix = 0;
    const maxSuf = Math.min(current.length - prefix, hostDraft.length - prefix);
    while (
      suffix < maxSuf &&
      current.charCodeAt(current.length - 1 - suffix) === hostDraft.charCodeAt(hostDraft.length - 1 - suffix)
    ) {
      suffix += 1;
    }

    view.dispatch({
      annotations: [cm.externalAnnotation.of(true), Transaction.addToHistory.of(false)],
      changes: { from: prefix, to: current.length - suffix, insert: hostDraft.slice(prefix, hostDraft.length - suffix) },
      selection: { anchor: Math.max(0, Math.min(hostDraft.length, hostDraft.length - suffix)) },
      scrollIntoView: true,
    });
    s.latestDoc = s.cachedDoc = view.state.doc;
    cm.rememberEditorDoc(key, view.state.doc);
    liveRef.current.onDraftText?.(hostDraft);
    liveRef.current.onDraftMeta?.({ ...classifyDoc(view.state.doc), dirty: true });
  }, [hostDraft, key, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const dispose = cm.subscribeEditorPrefs(view, placeholder);
    const p = loadPrefs();
    const sig = `${p.lineNumbers}|${p.fontFamily}|${p.fontSize}|${placeholder}`;
    if (appliedOptsRef.current?.view !== view || appliedOptsRef.current.sig !== sig) {
      appliedOptsRef.current = { view, sig };
      cm.applyEditorOptions(view, { lineNumbers: p.lineNumbers, fontFamily: p.fontFamily, fontSize: p.fontSize, placeholder });
    }
    return dispose;
  }, [key, placeholder, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const editable = !locked;
    if (appliedEditRef.current?.view === view && appliedEditRef.current.editable === editable) return;
    appliedEditRef.current = { view, editable };
    cm.setEditorEditable(view, editable);
  }, [key, locked, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const live = props.livePreview === true;
    if (appliedLiveRef.current?.view === view && appliedLiveRef.current.live === live && appliedLiveRef.current.mono === markdownMono) return;
    appliedLiveRef.current = { view, live, mono: markdownMono };
    cm.setEditorLivePreview(view, live, markdownMono);
  }, [key, props.livePreview, markdownMono, viewRef]);

  return (
    <div className="dci-editor-wrap" data-solo={solo || undefined}>
      <div className="dci-cm-host" ref={hostRef} />
    </div>
  );
}
