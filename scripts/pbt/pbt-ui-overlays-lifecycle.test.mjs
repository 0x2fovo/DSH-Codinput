import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDomHarness, fc, mockElementBox, PBT_DOM_RUNS } from './dom-harness.mjs';

let h;

before(async () => {
  h = await createDomHarness({
    index: 'src/client/index.tsx',
    services: 'src/client/services.ts',
    prefs: 'src/client/prefs.ts',
    i18n: 'src/client/i18n.ts',
    settings: 'src/client/settings.tsx',
    sideinput: 'src/client/sideinput.ts',
    barinject: 'src/client/barinject.ts',
    continuation: 'src/client/continuation.ts',
    permission: 'src/client/permission.ts',
    cm: 'src/client/cm.ts',
    diag: 'src/client/diag.ts',
    anchoredOverlay: 'src/client/components/useAnchoredOverlay.ts',
    menuSurface: 'src/client/components/MenuSurface.tsx',
    codinputBar: 'src/client/components/CodinputBar.tsx',
    sidebar: 'src/client/sidebar.tsx',
    permissionMenu: 'src/client/components/PermissionMenu.tsx',
    attachmentsSeat: 'src/client/components/AttachmentsSeat.tsx',
    statsRow: 'src/client/components/StatsRow.tsx',
    voiceActivity: 'src/client/components/VoiceActivity.tsx',
    userMessageMarkdown: 'src/client/components/UserMessageMarkdown.tsx',
    expandBall: 'src/client/components/ExpandBall.tsx',
    composerDockSlot: 'src/client/components/ComposerDockSlot.tsx',
    modelMenu: 'src/client/components/ModelMenu.tsx',
    floatingShell: 'src/client/components/FloatingShell.tsx',
  });
  h.setViewport(1280, 800);
  if (typeof h.document.execCommand !== 'function') {
    h.document.execCommand = () => false;
  }
});

after(async () => {
  await h?.dispose();
});

function installFakeWindowTimers(win) {
  const orig = {
    setTimeout: win.setTimeout.bind(win),
    clearTimeout: win.clearTimeout.bind(win),
    setInterval: win.setInterval.bind(win),
    clearInterval: win.clearInterval.bind(win),
  };
  let seq = 1;
  let now = 0;
  const tasks = new Map();

  win.setTimeout = (fn, delay = 0, ...args) => {
    const id = seq++;
    tasks.set(id, { fn, args, at: now + Math.max(0, Number(delay) || 0), interval: null });
    return id;
  };
  win.clearTimeout = (id) => { tasks.delete(id); };
  win.setInterval = (fn, delay = 0, ...args) => {
    const id = seq++;
    const ms = Math.max(1, Number(delay) || 1);
    tasks.set(id, { fn, args, at: now + ms, interval: ms });
    return id;
  };
  win.clearInterval = (id) => { tasks.delete(id); };

  return {
    advance(ms) {
      const target = now + Math.max(0, ms);
      while (true) {
        let nextId = null;
        let nextTask = null;
        for (const [id, task] of tasks) {
          if (task.at <= target && (nextTask === null || task.at < nextTask.at)) {
            nextId = id;
            nextTask = task;
          }
        }
        if (!nextTask || nextId === null) break;
        now = nextTask.at;
        if (nextTask.interval !== null) nextTask.at = now + nextTask.interval;
        else tasks.delete(nextId);
        if (typeof nextTask.fn === 'function') nextTask.fn(...nextTask.args);
      }
      now = target;
    },
    pendingCount: () => tasks.size,
    restore() {
      tasks.clear();
      win.setTimeout = orig.setTimeout;
      win.clearTimeout = orig.clearTimeout;
      win.setInterval = orig.setInterval;
      win.clearInterval = orig.clearInterval;
    },
  };
}

function resetPrefs() {
  const { prefs } = h.modules;
  h.window.localStorage.clear();
  prefs.resetPrefsCache();
  prefs.savePrefs({ ...prefs.DEFAULT_PREFS });
}

function makeObservable(initial) {
  let value = initial;
  const subs = new Set();
  return {
    getSnapshot: () => value,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    set(next) {
      value = next;
      for (const fn of [...subs]) fn();
    },
  };
}

function makeMockSlots(map = {}) {
  const subs = new Map();
  const empty = [];
  return {
    entries(key) {
      return map[key] ?? empty;
    },
    subscribe(key, fn) {
      let set = subs.get(key);
      if (!set) subs.set(key, (set = new Set()));
      set.add(fn);
      return () => set.delete(fn);
    },
  };
}

describe('BUG-29: useAnchoredOverlay reasons/clamping, MenuSurface portal/focus-restore & HotkeyRecorder Escape isolation', () => {
  it('useAnchoredOverlay reports outside/escape reasons, tracks live anchor & clamps within viewport', async () => {
    const { anchoredOverlay } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 480, max: 1400 }),
        fc.integer({ min: 360, max: 1000 }),
        fc.integer({ min: 0, max: 1200 }),
        fc.integer({ min: 0, max: 900 }),
        fc.integer({ min: 140, max: 320 }),
        fc.integer({ min: 100, max: 280 }),
        fc.constantFrom('top', 'bottom'),
        fc.boolean(),
        async (vw, vh, rawAx, rawAy, panelW, panelH, side, alignEnd) => {
          h.setViewport(vw, vh);
          const ax = Math.min(rawAx, vw - 40);
          const ay = Math.min(rawAy, vh - 32);
          const anchor = h.document.createElement('button');
          mockElementBox(anchor, { left: ax, top: ay, width: 40, height: 32 });
          h.document.body.appendChild(anchor);

          const reasons = [];
          let latestPos = null;
          let panelNode = null;

          function OverlayProbe({ open }) {
            const panelRef = React.useRef(null);
            const pos = anchoredOverlay.useAnchoredOverlay({
              open,
              anchor,
              panelRef,
              onClose: (r) => reasons.push(r),
              side,
              alignEnd,
              margin: 12,
            });
            latestPos = pos;
            if (!open) return null;
            return React.createElement(
              'div',
              {
                ref: (el) => {
                  if (el) mockElementBox(el, { width: panelW, height: panelH });
                  panelRef.current = el;
                  panelNode = el;
                },
              },
              'panel',
            );
          }

          const mounted = await h.renderReact(React.createElement(OverlayProbe, { open: true }));
          try {
            assert.ok(latestPos !== null, 'expected computed position');
            assert.ok(latestPos.left >= 12 && latestPos.left <= Math.max(12, vw - panelW - 12));
            assert.ok(latestPos.top >= 12 && latestPos.top <= Math.max(12, vh - panelH - 12));

            // Dynamic anchor shift updates position via scroll/resize + rAF
            const shiftedX = Math.max(20, Math.min(vw - 60, ax === 20 ? 120 : 20));
            const shiftedY = Math.max(20, Math.min(vh - 60, ay === 20 ? 140 : 20));
            mockElementBox(anchor, { left: shiftedX, top: shiftedY, width: 40, height: 32 });
            await h.act(async () => {
              h.window.dispatchEvent(new h.window.Event('resize'));
              h.flushRaf();
            });
            assert.ok(latestPos.left >= 12 && latestPos.left <= Math.max(12, vw - panelW - 12));
            assert.ok(latestPos.top >= 12 && latestPos.top <= Math.max(12, vh - panelH - 12));

            // Inside clicks on anchor & panel do NOT close
            anchor.dispatchEvent(new h.window.PointerEvent('pointerdown', { bubbles: true }));
            panelNode.dispatchEvent(new h.window.PointerEvent('pointerdown', { bubbles: true }));
            assert.deepEqual(reasons, []);

            // Outside click calls onClose('outside')
            h.document.body.dispatchEvent(new h.window.PointerEvent('pointerdown', { bubbles: true }));
            assert.deepEqual(reasons, ['outside']);

            // Escape calls onClose('escape') and prevents default
            const esc = new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            h.window.dispatchEvent(esc);
            assert.equal(esc.defaultPrevented, true);
            assert.deepEqual(reasons, ['outside', 'escape']);
          } finally {
            await mounted.unmount();
            anchor.remove();
            h.flushRaf();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('MenuSurface portals out of transformed ancestor, calls 0-arg onClose & restores focus only on Escape', async () => {
    const { menuSurface } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('escape', 'outside'),
        fc.stringMatching(/^[a-z]{3,10}$/),
        async (closeVia, label) => {
          h.setViewport(1280, 800);
          const anchor = h.document.createElement('button');
          anchor.textContent = label;
          mockElementBox(anchor, { left: 200, top: 300, width: 80, height: 32 });
          const transformedParent = h.document.createElement('div');
          transformedParent.style.transform = 'translate3d(40px, 50px, 0)';
          transformedParent.appendChild(anchor);
          h.document.body.appendChild(transformedParent);

          const otherBtn = h.document.createElement('button');
          h.document.body.appendChild(otherBtn);
          otherBtn.focus();

          const closeCalls = [];
          const mounted = await h.renderReact(
            React.createElement(
              'div',
              { style: { transform: 'translate3d(10px, 20px, 0)' } },
              React.createElement(
                menuSurface.MenuSurface,
                {
                  anchor,
                  onClose: (...args) => closeCalls.push(args),
                  ariaLabel: label,
                },
                React.createElement('button', { type: 'button', className: 'dci-item', role: 'menuitem' }, 'Item 1'),
              ),
            ),
          );

          try {
            const menu = h.document.body.querySelector('.dci-menu');
            assert.ok(menu);
            assert.ok(menu.parentElement === h.document.body, 'expected .dci-menu portaled to document.body');
            mockElementBox(menu, { width: 220, height: 120 });

            if (closeVia === 'escape') {
              h.window.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            } else {
              otherBtn.focus();
              otherBtn.dispatchEvent(new h.window.PointerEvent('pointerdown', { bubbles: true }));
            }

            assert.equal(closeCalls.length, 1);
            assert.equal(closeCalls[0].length, 0);

            await mounted.unmount();
            if (closeVia === 'escape') {
              assert.ok(h.document.activeElement === anchor, 'expected focus restored to anchor on Escape');
            } else {
              assert.ok(h.document.activeElement !== anchor, 'expected focus not restored to anchor on outside click');
            }
          } finally {
            await mounted.unmount();
            transformedParent.remove();
            otherBtn.remove();
            h.flushRaf();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('HotkeyRecorder stops immediate propagation of Escape in capture phase during recording', async () => {
    const { settings } = h.modules;
    const { React } = h;
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('mod+enter', 'ctrl+enter'),
        async (sendHotkey) => {
          resetPrefs();
          h.modules.prefs.savePrefs({ sendHotkey, lineBreakHotkey: 'enter' });
          const mounted = await h.renderReact(React.createElement(settings.CodinputSettingsSection));
          let siblingSawEscape = false;
          const sibling = (e) => {
            if (e.key === 'Escape') siblingSawEscape = true;
          };
          try {
            const btns = [...mounted.container.querySelectorAll('button.dci-set-selector')];
            const recorderBtn = btns.find((b) => b.getAttribute('aria-label')?.toLowerCase().includes('send') || b.textContent?.includes('Enter'));
            assert.ok(recorderBtn, 'expected HotkeyRecorder button');
            await h.act(async () => {
              recorderBtn.click();
            });
            assert.equal(recorderBtn.getAttribute('data-recording'), 'true');

            // Attach sibling window capture listener AFTER recorder entered recording mode
            h.window.addEventListener('keydown', sibling, true);
            await h.act(async () => {
              h.window.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            });
            assert.equal(siblingSawEscape, false);
            assert.equal(recorderBtn.getAttribute('data-recording'), null);
          } finally {
            h.window.removeEventListener('keydown', sibling, true);
            await mounted.unmount();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-33b: Rules of Hooks stability (Bar/Sidebar/Title/continuation/Permission/Attachments/Stats) & VoiceActivity reset', () => {
  it('survives arbitrary toggles of useProjection/useSession/useTabInfo across all guarded components', async () => {
    const {
      codinputBar, sidebar, continuation, permissionMenu, attachmentsSeat, statsRow, services, cm, sideinput, barinject,
    } = h.modules;
    const { React } = h;

    const inputObs = makeObservable({ draft: 'hi', attachmentIds: [], phase: 'plain', queue: [] });
    const useInput = (sel) => React.useSyncExternalStore(inputObs.subscribe, () => sel(inputObs.getSnapshot()), () => sel(inputObs.getSnapshot()));
    const projObs = makeObservable({
      permissions: { currentValue: 'workspace-write', options: [] },
      contextPressure: { contextWindow: 1000, pressureTokens: 200 },
      contextBreakdown: { systemTokens: 100, toolsTokens: 50, messageTokens: 50 },
      imageLimits: { maxImagesPerMessage: 4, maxImageBytes: 1024 },
      conversationContinuation: undefined,
      inbox: { 'next-step': [] },
    });
    const useProjection = (key, sel) => {
      const snap = React.useSyncExternalStore(projObs.subscribe, () => projObs.getSnapshot()[key], () => projObs.getSnapshot()[key]);
      return sel ? sel(snap) : snap;
    };
    const sessObs = makeObservable({ running: false, subagent: null, openState: 'open', pendingSubmissions: [], removed: false });
    const useSession = (sel) => React.useSyncExternalStore(sessObs.subscribe, () => sel(sessObs.getSnapshot()), () => sel(sessObs.getSnapshot()));
    const useTabInfo = () => ({ tab: { id: 'codinput', title: 'Codinput', visible: true, actions: {} }, sidebar: { expanded: true } });

    function StatusChild(p) {
      const status = continuation.useSessionStatus(p.useSession);
      return React.createElement('span', null, String(status.running));
    }
    function ContinueChild(p) {
      const status = continuation.useSessionStatus(p.useSession);
      const cont = continuation.useContinueState({ retry: undefined, useProjection: p.useProjection, useSession: p.useSession });
      return React.createElement('span', null, `${status.running}:${cont.historyOpen}`);
    }
    function ContinuationProbe(p) {
      if (typeof p.useSession === 'function' && typeof p.useProjection === 'function') {
        return React.createElement(ContinueChild, { useProjection: p.useProjection, useSession: p.useSession });
      }
      if (typeof p.useSession === 'function') {
        return React.createElement(StatusChild, { useSession: p.useSession });
      }
      return React.createElement('span', null, 'none');
    }

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()), { minLength: 4, maxLength: 8 }),
        async (steps) => {
          resetPrefs();
          const prevSlots = services.stash.slots;
          const prevConv = services.stash.conversation;
          services.stash.slots = makeMockSlots();
          services.stash.conversation = {
            input: { inputTriggers: () => undefined, keyboard: () => undefined, shell: () => undefined },
          };

          const actions = { setDraft() {}, submit() {}, addAttachments: () => true, removeAttachment() {} };
          const renderAll = ([hasProj, hasSess, hasTab]) => {
            const p = hasProj ? useProjection : undefined;
            const s = hasSess ? useSession : undefined;
            const t = hasTab ? useTabInfo : undefined;
            return React.createElement(
              React.Fragment,
              null,
              React.createElement(codinputBar.CodinputBar, {
                variant: 'composer',
                sessionId: 'sid-33b',
                useInput,
                inputActions: actions,
                useProjection: p,
                useSession: s,
              }),
              React.createElement(sidebar.SidebarCodinputBody, {
                sessionId: 'sid-33b',
                useInput,
                inputActions: actions,
                useProjection: p,
                useSession: s,
                useTabInfo: t,
              }),
              React.createElement(sidebar.SidebarCodinputTitle, { useTabInfo: t }),
              React.createElement(permissionMenu.PermissionMenu, {
                sessionId: 'sid-33b',
                actions,
                currentDraft: '',
                useProjection: p,
              }),
              React.createElement(attachmentsSeat.AttachmentsSeat, {
                sessionId: 'sid-33b',
                state: inputObs.getSnapshot(),
                actions,
                standard: {},
                useProjection: p,
              }),
              React.createElement(statsRow.StatsRow, { useProjection: p, sessionId: 'sid-33b' }),
              React.createElement(ContinuationProbe, { useProjection: p, useSession: s }),
            );
          };

          const mounted = await h.renderReact(renderAll(steps[0]));
          try {
            for (let i = 1; i < steps.length; i += 1) {
              await mounted.rerender(renderAll(steps[i]));
            }
          } finally {
            await mounted.unmount();
            services.stash.slots = prevSlots;
            services.stash.conversation = prevConv;
            sideinput.clearSidebarInput();
            barinject.clearBarInjectedAll();
            cm.resetEditorCaches();
            h.flushRaf();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('VoiceActivity calls onActiveChange(false) on child error, unready transition & unmount', async () => {
    const { voiceActivity, services, i18n } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('throw', 'unready', 'unmount'),
        async (mode) => {
          const offI18n = i18n.installI18n({ bind: () => (k) => k });
          let shouldThrow = false;
          function FakeVoiceComp() {
            if (shouldThrow) throw new Error('voice boom');
            return React.createElement('span', { className: 'fake-voice' }, 'mic');
          }
          const prevSlots = services.stash.slots;
          services.stash.slots = makeMockSlots({
            'conversation.input.activity': [{
              options: { id: 'voice' },
              component: FakeVoiceComp,
              inject: () => ({ ok: true }),
            }],
          });

          const activeLog = [];
          const origErr = console.error;
          console.error = () => {};

          const mounted = await h.renderReact(
            React.createElement(voiceActivity.VoiceActivity, {
              sessionId: 'sid-voice',
              standard: {},
              inputActions: {},
              locked: false,
              onActiveChange: (v) => activeLog.push(v),
            }),
          );

          try {
            assert.ok(mounted.container.querySelector('.fake-voice'));
            if (mode === 'throw') {
              shouldThrow = true;
              await mounted.rerender(
                React.createElement(voiceActivity.VoiceActivity, {
                  sessionId: 'sid-voice',
                  standard: {},
                  inputActions: {},
                  locked: false,
                  onActiveChange: (v) => activeLog.push(v),
                }),
              );
              assert.ok(activeLog.includes(false));
            } else if (mode === 'unready') {
              await mounted.rerender(
                React.createElement(voiceActivity.VoiceActivity, {
                  sessionId: undefined,
                  standard: {},
                  inputActions: {},
                  locked: false,
                  onActiveChange: (v) => activeLog.push(v),
                }),
              );
              assert.ok(activeLog.includes(false));
            } else {
              await mounted.unmount();
              assert.ok(activeLog.includes(false));
            }
          } finally {
            console.error = origErr;
            await mounted.unmount();
            services.stash.slots = prevSlots;
            offI18n?.();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-34: PermissionMenu session-switch reset & permission.ts draft-exchange restore timer safety/disposal', () => {
  it('applyViaDraftExchange cancels prior same-session timer, aborts on modified snapshot & clears on dispose', () => {
    const { permission, services } = h.modules;
    fc.assert(
      fc.property(
        fc.constantFrom('read-only', 'workspace-write', 'danger-full-access'),
        fc.constantFrom('read-only', 'workspace-write', 'danger-full-access'),
        fc.stringMatching(/^[a-z0-9]{1,12}$/),
        fc.stringMatching(/^[a-z0-9]{1,12}$/),
        fc.constantFrom('plain', 'adjudicating', 'submitting'),
        fc.boolean(),
        fc.boolean(),
        (p1, p2, d1, d2, snapPhase, snapUserEdited, disposeEarly) => {
          const fakeTimers = installFakeWindowTimers(h.window);
          const prevConv = services.stash.conversation;
          const setDrafts1 = [];
          const setDrafts2 = [];
          const actions1 = { setDraft: (t) => setDrafts1.push(t), submit() {}, addAttachments: () => true, removeAttachment() {} };
          const actions2 = { setDraft: (t) => setDrafts2.push(t), submit() {}, addAttachments: () => true, removeAttachment() {} };

          const cmd2 = `/permission ${p2}`;
          const snapDraft = snapUserEdited ? 'new-user-draft' : cmd2;
          services.stash.conversation = {
            input: {
              shell: () => ({ state: { getSnapshot: () => ({ phase: snapPhase, draft: snapDraft }) } }),
            },
          };

          try {
            permission.applyViaDraftExchange(p1, actions1, d1, 'sid-34');
            permission.applyViaDraftExchange(p2, actions2, d2, 'sid-34');
            if (disposeEarly) permission.disposePermissionTimers();

            fakeTimers.advance(700);
            // actions1 must NEVER receive restore (its timer was superseded)
            assert.deepEqual(setDrafts1, [`/permission ${p1}`]);

            const shouldRestore2 = !disposeEarly && snapPhase === 'plain' && !snapUserEdited;
            if (shouldRestore2) {
              assert.deepEqual(setDrafts2, [cmd2, d2]);
            } else {
              assert.deepEqual(setDrafts2, [cmd2]);
            }
          } finally {
            permission.disposePermissionTimers();
            fakeTimers.restore();
            services.stash.conversation = prevConv;
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('PermissionMenu closes RiskConfirmation and drops stale in-flight command outcomes on sessionId switch', async () => {
    const { permissionMenu, services } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^s1-[a-z0-9]{2,6}$/),
        fc.stringMatching(/^s2-[a-z0-9]{2,6}$/),
        fc.constantFrom('confirm', 'stale-command'),
        async (s1, s2, mode) => {
          const prevSess = services.stash.sessions;
          let rejectPending = null;
          services.stash.sessions = {
            binding: (sid) => ({
              session: {
                command: () => new Promise((_res, rej) => {
                  if (sid === s1) rejectPending = rej;
                }),
              },
            }),
          };

          const projObs = makeObservable({ permissions: { currentValue: 'workspace-write', options: [] } });
          const useProjection = (k) => React.useSyncExternalStore(projObs.subscribe, () => projObs.getSnapshot()[k], () => projObs.getSnapshot()[k]);
          const notifications = [];
          const actions = { setDraft() {}, submit() {}, addAttachments: () => true, removeAttachment() {} };

          const mounted = await h.renderReact(
            React.createElement(permissionMenu.PermissionMenu, {
              sessionId: s1,
              actions,
              currentDraft: '',
              useProjection,
              onNotify: (lvl, msg) => notifications.push({ lvl, msg }),
            }),
          );

          try {
            const trigger = mounted.container.querySelector('.dci-trigger');
            assert.ok(trigger);
            await h.act(async () => {
              trigger.click();
            });
            const items = [...h.document.body.querySelectorAll('.dci-menu .dci-item')];
            assert.ok(items.length >= 3);

            if (mode === 'confirm') {
              // Pick danger-full-access (last preset)
              const fullBtn = items[2];
              await h.act(async () => {
                fullBtn.click();
              });
              assert.ok(h.document.body.querySelector('[role="dialog"]'), 'expected RiskConfirmation modal');

              // Switch sessionId -> confirmation modal must close immediately
              await mounted.rerender(
                React.createElement(permissionMenu.PermissionMenu, {
                  sessionId: s2,
                  actions,
                  currentDraft: '',
                  useProjection,
                  onNotify: (lvl, msg) => notifications.push({ lvl, msg }),
                }),
              );
              assert.ok(h.document.body.querySelector('[role="dialog"]') === null, 'expected RiskConfirmation modal closed');
            } else {
              // Pick read-only (index 0) -> starts in-flight session.command
              await h.act(async () => {
                items[0].click();
              });
              assert.ok(rejectPending);

              // Switch sessionId before promise settles
              await mounted.rerender(
                React.createElement(permissionMenu.PermissionMenu, {
                  sessionId: s2,
                  actions,
                  currentDraft: '',
                  useProjection,
                  onNotify: (lvl, msg) => notifications.push({ lvl, msg }),
                }),
              );
              await h.act(async () => {
                rejectPending(new Error('stale failure'));
                await Promise.resolve();
              });
              assert.equal(notifications.length, 0);
            }
          } finally {
            await mounted.unmount();
            services.stash.sessions = prevSess;
            h.flushRaf();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-35: UserMessageMarkdown image/{attachment}/question-reply/copy-timer, ContextGauge projectedTokens & ExpandBall collapsed/late-header', () => {
  it('UserMessageMarkdown skips user-question-reply, wraps image attachments as { attachment } & cleans copy timer on unmount', async () => {
    const { userMessageMarkdown } = h.modules;
    const { React } = h;
    const origClipboard = h.window.navigator.clipboard;
    Object.defineProperty(h.window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });

    try {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom('user', 'user-question-reply', undefined),
          fc.stringMatching(/^[a-z0-9 ]{2,16}$/),
          fc.integer({ min: 1, max: 3 }),
          async (sourceKind, bodyText, imgCount) => {
            const fakeTimers = installFakeWindowTimers(h.window);
            const seenImages = [];
            const content = [
              { type: 'text', text: bodyText },
              ...Array.from({ length: imgCount }, (_, i) => ({
                type: 'image',
                attachment: { attachmentId: `att-${i}`, name: `pic-${i}.png`, mediaType: 'image/png', bytes: 2048 },
              })),
            ];
            const mounted = await h.renderReact(
              React.createElement(userMessageMarkdown.UserMessageMarkdown, {
                node: { kind: 'user', data: { content, source: sourceKind ? { kind: sourceKind } : undefined } },
                renderMessageImages: ({ images }) => {
                  seenImages.push(...images);
                  return React.createElement('div', { className: 'stub-imgs' }, String(images.length));
                },
              }),
            );
            try {
              if (sourceKind === 'user-question-reply') {
                assert.ok(mounted.container.firstChild === null, 'expected null render for user-question-reply');
                assert.equal(seenImages.length, 0);
              } else {
                assert.equal(seenImages.length, imgCount);
                for (let i = 0; i < imgCount; i += 1) {
                  assert.equal(seenImages[i].attachment.attachmentId, `att-${i}`);
                }
                const copyBtn = mounted.container.querySelector('.dci-umsg-action');
                assert.ok(copyBtn);
                await h.act(async () => {
                  copyBtn.click();
                  await Promise.resolve();
                });
                assert.ok(fakeTimers.pendingCount() >= 1);
                await mounted.unmount();
                assert.equal(fakeTimers.pendingCount(), 0);
              }
            } finally {
              await mounted.unmount();
              fakeTimers.restore();
            }
          },
        ),
        { numRuns: PBT_DOM_RUNS },
      );
    } finally {
      Object.defineProperty(h.window.navigator, 'clipboard', { configurable: true, value: origClipboard });
    }
  });

  it('ContextGauge guards bad contextWindow, prioritizes projectedTokens & ComposerDockSlot renders all entries without excludeIds', async () => {
    const { statsRow, composerDockSlot, services } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.oneof(fc.constant(0), fc.constant(-100), fc.constant(NaN), fc.integer({ min: 100, max: 200000 })),
        fc.option(fc.integer({ min: 0, max: 250000 }), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 250000 }), { nil: undefined }),
        fc.array(fc.constantFrom('codinput', 'model', 'tokens', 'speed'), { minLength: 1, maxLength: 4 }),
        async (contextWindow, pressureTokens, projectedTokens, dockIds) => {
          const prevSlots = services.stash.slots;
          services.stash.slots = makeMockSlots({
            [composerDockSlot.COMPOSER_DOCK_SLOT]: dockIds.map((id, idx) => ({
              options: { id: `${id}-${idx}`, order: idx },
              component: ({ sessionId }) => React.createElement('span', { className: 'dock-item', 'data-id': `${id}-${idx}` }, sessionId),
            })),
          });
          const useProjection = (k) => (k === 'contextBreakdown' ? { systemTokens: 10, toolsTokens: 20, messageTokens: 30 } : undefined);
          const mounted = await h.renderReact(
            React.createElement(
              React.Fragment,
              null,
              React.createElement(statsRow.ContextGauge, {
                useProjection,
                pressure: { contextWindow, pressureTokens, projectedTokens },
                open: false,
                onToggle: () => {},
                onClose: () => {},
              }),
              React.createElement(composerDockSlot.ComposerDockSlot, { sessionId: 'sid-dock', standard: {} }),
            ),
          );
          try {
            const trigger = mounted.container.querySelector('.dci-gauge-trigger');
            const used = projectedTokens ?? pressureTokens;
            if (!Number.isFinite(contextWindow) || contextWindow <= 0 || used === undefined) {
              assert.ok(trigger === null, 'expected null render for invalid contextWindow or missing token count');
            } else {
              assert.ok(trigger);
              const expectedPct = Math.min(100, Math.max(0, Math.round((used / contextWindow) * 100)));
              assert.ok(trigger.textContent.includes(`${expectedPct}%`));
            }
            const renderedDock = mounted.container.querySelectorAll('.dock-item');
            assert.equal(renderedDock.length, dockIds.length);
          } finally {
            await mounted.unmount();
            services.stash.slots = prevSlots;
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('CodinputBall portals iff carried && collapsed and detects late-mounted <header> via polling', async () => {
    const { expandBall, sideinput } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 24, max: 80 }),
        async (visible, expanded, lateHeader, headerH) => {
          const fakeTimers = installFakeWindowTimers(h.window);
          const claim = sideinput.claimSidebarInput('sid-ball', { visible, expanded });
          let header = null;
          if (!lateHeader) {
            header = h.document.createElement('header');
            mockElementBox(header, { left: 0, top: 0, width: 1000, height: headerH });
            h.document.body.appendChild(header);
          }

          const mounted = await h.renderReact(React.createElement(expandBall.CodinputBall, { sessionId: 'sid-ball' }));
          try {
            const shouldShow = !visible && !expanded;
            if (!shouldShow) {
              assert.ok(h.document.body.querySelector('.dci-ball') === null, 'expected no .dci-ball when not collapsed');
            } else if (!lateHeader) {
              assert.ok(h.document.body.querySelector('.dci-ball'));
            } else {
              assert.ok(h.document.body.querySelector('.dci-ball') === null, 'expected no .dci-ball before late header');
              header = h.document.createElement('header');
              mockElementBox(header, { left: 0, top: 0, width: 1000, height: headerH });
              h.document.body.appendChild(header);
              await h.act(async () => {
                fakeTimers.advance(250);
              });
              assert.ok(h.document.body.querySelector('.dci-ball'));
            }
          } finally {
            await mounted.unmount();
            claim.release();
            sideinput.clearSidebarInput();
            header?.remove();
            fakeTimers.restore();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-36b: apply(ctx) full ctx.effect teardown', () => {
  it('tears down styles, services, console hook, font vars, slots, commands & listeners via ctx.effect disposers', async () => {
    const { index, services, prefs, diag } = h.modules;
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        async (enabled, userMarkdown, hasUiConv, hasOnEntryError, hasLocale) => {
          resetPrefs();
          prefs.savePrefs({ enabled, userMarkdown, fontFamily: 'JetBrains Mono, monospace', mode: 'normal' });

          const disposers = [];
          const slotRegistrations = [];
          const slotDisposals = [];
          const tabDisposals = [];
          const cmdDisposals = [];
          const ruleDisposals = [];
          let entryErrorDisposed = false;

          const commandUi = {
            candidates: () => Promise.resolve([{ name: 'goal', section: 'add' }, { name: 'file', section: 'add' }, { name: 'codinput', section: 'ext' }]),
            register: () => () => { cmdDisposals.push(1); },
          };
          const origCandidates = commandUi.candidates;
          const origConsoleError = h.window.console.error;

          const slotsService = {
            entries: () => [],
            subscribe: () => () => {},
            register(opts) {
              slotRegistrations.push(opts.name);
              return () => slotDisposals.push(opts.name);
            },
            ...(hasOnEntryError ? { onEntryError: () => () => { entryErrorDisposed = true; } } : {}),
          };

          const scopeServices = {
            slots: slotsService,
            conversation: { input: { for: () => ({ notify() {} }), shell: () => undefined } },
            sessions: { binding: () => undefined, scope: () => undefined },
            modelDirectories: { directoryFor: () => null },
            remote: {},
            'remote.session': {},
            sidebarRightTabs: { register: () => () => tabDisposals.push(1) },
            sidebarRight: {},
            commandUi,
            ...(hasUiConv ? { uiConversation: { userText: { register: () => () => ruleDisposals.push(1) } } } : {}),
            ...(hasLocale ? { locale: { t: () => '', subscribe: () => () => {} } } : {}),
          };

          const ctx = {
            slots: slotsService,
            effect(cb) {
              const off = cb();
              if (typeof off === 'function') disposers.push(off);
            },
            inject(deps, fn) {
              const bag = {};
              for (const d of deps) bag[d] = scopeServices[d];
              fn(bag);
            },
          };

          try {
            index.apply(ctx);

            // Verify active side-effects installed by apply(ctx)
            assert.ok(h.document.getElementById('dsh-codinput-styles'));
            assert.equal(services.stash.slots, slotsService);
            assert.equal(h.window.__dshCodinputCtx, ctx);
            assert.equal(h.window.__dshConsoleHooked, true);
            assert.notEqual(commandUi.candidates, origCandidates);
          } finally {
            for (let i = disposers.length - 1; i >= 0; i -= 1) {
              disposers[i]();
            }
            await h.cleanupAllRoots();
          }

          // Assert zero leaked state after all ctx.effect disposers ran
          assert.ok(h.document.getElementById('dsh-codinput-styles') === null, 'expected style tag removed');
          assert.equal(services.stash.slots, undefined);
          assert.equal(services.stash.conversation, undefined);
          assert.equal(services.stash.sessions, undefined);
          assert.equal(services.stash.modelDirectories, undefined);
          assert.equal(services.stash.sidebarRight, undefined);
          assert.equal(h.window.__dshCodinputCtx, undefined);
          assert.equal(h.window.__dshConsoleHooked, false);
          assert.equal(h.window.console.error, origConsoleError);
          assert.equal(commandUi.candidates, origCandidates);
          assert.equal(slotDisposals.length, slotRegistrations.length);
          assert.equal(tabDisposals.length, 1);
          assert.equal(cmdDisposals.length, 1);
          if (hasUiConv && userMarkdown) assert.equal(ruleDisposals.length, 1);
          if (hasOnEntryError) assert.equal(entryErrorDisposed, true);
          assert.equal(h.document.documentElement.style.getPropertyValue('--ds-font-family-code'), '');
          void diag;
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-37: ModelMenu reasoning effort fallback formula (current -> defaultEffort -> Default / retainedEffort)', () => {
  it('computes trigger effort label across catalog reasoning, defaultEffort, unmapped ids & retainedEffort', async () => {
    const { modelMenu, services } = h.modules;
    const { React } = h;

    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.option(fc.constantFrom('low', 'medium', 'high', 'unmapped-def'), { nil: undefined }),
        fc.option(fc.constantFrom('low', 'medium', 'high', 'unmapped-cur'), { nil: undefined }),
        fc.option(fc.stringMatching(/^[a-z]{2,8}$/), { nil: undefined }),
        async (hasFound, hasReasoning, defaultEffort, currentEffortId, retainedEffort) => {
          const efforts = [
            { id: 'low', name: 'Low Effort' },
            { id: 'medium', name: 'Medium Effort' },
            { id: 'high', name: 'High Effort' },
          ];
          const modelObj = {
            id: 'm1',
            name: 'Model One',
            ...(hasReasoning ? { reasoning: { defaultEffort, efforts } } : {}),
          };
          const snap = {
            current: hasFound ? { provider: 'p1', model: 'm1', ...(currentEffortId !== undefined ? { reasoningEffort: currentEffortId } : {}) } : { provider: 'missing', model: 'none' },
            routable: true,
            groups: [{ id: 'p1', name: 'Provider 1', models: [modelObj] }],
            failures: [],
            status: 'ready',
            error: null,
            retainedEffort,
          };
          const store = makeObservable(snap);
          const prevDirs = services.stash.modelDirectories;
          services.stash.modelDirectories = {
            directoryFor: () => ({ store, load: async () => {}, select: async () => {} }),
          };

          const mounted = await h.renderReact(React.createElement(modelMenu.ModelMenu, { sessionId: 'sid-37' }));
          try {
            const effortEl = mounted.container.querySelector('.dci-triggerEffort');
            let expected;
            if (!hasFound) {
              expected = undefined;
            } else if (!hasReasoning) {
              expected = retainedEffort;
            } else {
              const eff = currentEffortId ?? defaultEffort;
              expected = eff === undefined ? 'Default' : (efforts.find((e) => e.id === eff)?.name ?? eff);
            }
            if (expected === undefined) {
              assert.ok(effortEl === null, 'expected no .dci-triggerEffort');
            } else {
              assert.ok(effortEl, `expected .dci-triggerEffort=${expected}`);
              assert.equal(effortEl.textContent, expected);
            }
          } finally {
            await mounted.unmount();
            services.stash.modelDirectories = prevDirs;
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-39: FloatingShell viewport-clamped drag/8-way resize bounds & embedded non-floating guard', () => {
  it('enforces viewport clamps, min 360x140 & opposite-edge anchoring across 8 grip dirs and skips portal when embedded', async () => {
    const { floatingShell, prefs } = h.modules;
    const { React } = h;
    const GRIP_DIRS = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 420, max: 1440 }),
        fc.integer({ min: 320, max: 960 }),
        fc.integer({ min: 0, max: 1500 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 360, max: 1200 }),
        fc.option(fc.integer({ min: 140, max: 900 }), { nil: null }),
        fc.constantFrom('main', 'embedded'),
        fc.constantFrom(...GRIP_DIRS),
        fc.integer({ min: -300, max: 300 }),
        fc.integer({ min: -300, max: 300 }),
        async (vw, vh, fx, fy, fw, fh, occurrence, dir, dx, dy) => {
          resetPrefs();
          h.setViewport(vw, vh);
          prefs.savePrefs({ mode: 'float', floatX: fx, floatY: fy, floatW: fw, floatH: fh });

          const mounted = await h.renderReact(
            React.createElement(
              floatingShell.FloatingShell,
              { occurrence },
              React.createElement('div', { className: 'inner-child', 'data-occurrence': occurrence }, 'child'),
            ),
          );

          try {
            const portalFloat = h.document.body.querySelector('.dci-float');
            if (occurrence === 'embedded') {
              assert.ok(portalFloat === null, 'expected no .dci-float portal in embedded mode');
              assert.ok(mounted.container.querySelector('.inner-child'));
              return;
            }

            assert.ok(portalFloat, 'expected .dci-float portal in main mode');
            const initLeft = parseFloat(portalFloat.style.left);
            const initTop = parseFloat(portalFloat.style.top);
            const initW = parseFloat(portalFloat.style.width);
            const initH = portalFloat.style.height ? parseFloat(portalFloat.style.height) : null;

            assert.ok(initW <= Math.max(360, vw - 24) && initW >= 360);
            assert.ok(initH === null || (initH <= Math.max(140, vh - 24) && initH >= 140));
            assert.ok(initLeft >= 12 && initLeft <= Math.max(12, vw - initW - 12));
            assert.ok(initTop >= 12 && initTop <= Math.max(12, vh - 96));

            const boxH = initH ?? 200;
            mockElementBox(portalFloat, { left: initLeft, top: initTop, width: initW, height: boxH });

            const grip = portalFloat.querySelector(`.dci-float-grip[data-dir="${dir}"]`);
            assert.ok(grip);

            const pid = 42;
            const startRight = initLeft + initW;
            const startBottom = initTop + boxH;

            await h.act(async () => {
              grip.dispatchEvent(new h.window.PointerEvent('pointerdown', { button: 0, pointerId: pid, clientX: 500, clientY: 500, bubbles: true }));
              h.window.dispatchEvent(new h.window.PointerEvent('pointermove', { pointerId: pid, clientX: 500 + dx, clientY: 500 + dy }));
              h.window.dispatchEvent(new h.window.PointerEvent('pointerup', { pointerId: pid, clientX: 500 + dx, clientY: 500 + dy }));
            });

            const nextLeft = parseFloat(portalFloat.style.left);
            const nextTop = parseFloat(portalFloat.style.top);
            const nextW = parseFloat(portalFloat.style.width);
            const nextH = portalFloat.style.height ? parseFloat(portalFloat.style.height) : null;

            assert.ok(nextW >= 360, `width ${nextW} < 360`);
            assert.ok(nextLeft >= 12, `left ${nextLeft} < 12`);
            assert.ok(nextTop >= 12, `top ${nextTop} < 12`);
            if (dir.includes('n') || dir.includes('s')) {
              assert.ok(nextH !== null && nextH >= 140, `height ${nextH} < 140`);
            }
            if (dx !== 0 || dy !== 0) {
              const maxW = Math.max(360, vw - 24);
              const maxH = Math.max(140, vh - 24);
              const maxTop = Math.max(12, vh - 96);
              const maxLeft = Math.max(12, vw - nextW - 12);
              if (dir.includes('e') && !dir.includes('w')) assert.equal(nextLeft, initLeft);
              if (dir.includes('w') && !dir.includes('e') && nextW < maxW && nextLeft < maxLeft) assert.ok(Math.abs((nextLeft + nextW) - startRight) <= 1);
              if (dir.includes('s') && !dir.includes('n')) assert.equal(nextTop, initTop);
              if (dir.includes('n') && !dir.includes('s') && (nextH ?? boxH) < maxH && nextTop < maxTop) assert.ok(Math.abs((nextTop + (nextH ?? boxH)) - startBottom) <= 1);
            }
          } finally {
            await mounted.unmount();
            floatingShell.cancelFloatDrag();
            h.flushRaf();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('keeps floating shell below desktop titlebar clearance (--dsh-frame-top-clearance / windows / darwin) and resets in fullscreen', async () => {
    const { floatingShell, prefs } = h.modules;
    const { React } = h;
    const root = h.document.documentElement;
    const restoreRoot = () => {
      root.style.removeProperty('--dsh-frame-top-clearance');
      root.removeAttribute('data-fullscreen');
      root.removeAttribute('data-windows-titlebar');
      root.removeAttribute('data-platform');
    };

    try {
      restoreRoot();
      h.setViewport(1280, 720);
      assert.equal(floatingShell.readFloatMinTop(), 12);

      root.style.setProperty('--dsh-frame-top-clearance', '38px');
      assert.equal(floatingShell.readFloatMinTop(), 50);

      // Even if an old pref persisted floatY=12 inside the titlebar, render & north resize clamp to minTop (50)
      resetPrefs();
      prefs.savePrefs({ mode: 'float', floatX: 200, floatY: 12, floatW: 520, floatH: 200 });
      const mounted = await h.renderReact(
        React.createElement(
          floatingShell.FloatingShell,
          { occurrence: 'main' },
          React.createElement('div', { className: 'inner-child' }, 'child'),
        ),
      );
      try {
        const portalFloat = h.document.body.querySelector('.dci-float');
        assert.ok(portalFloat);
        assert.equal(parseFloat(portalFloat.style.top), 50);
        mockElementBox(portalFloat, { left: 200, top: 50, width: 520, height: 200 });

        const nGrip = portalFloat.querySelector('.dci-float-grip[data-dir="n"]');
        assert.ok(nGrip);
        await h.act(async () => {
          nGrip.dispatchEvent(new h.window.PointerEvent('pointerdown', { button: 0, pointerId: 77, clientX: 400, clientY: 50, bubbles: true }));
          h.window.dispatchEvent(new h.window.PointerEvent('pointermove', { pointerId: 77, clientX: 400, clientY: -40 }));
          h.window.dispatchEvent(new h.window.PointerEvent('pointerup', { pointerId: 77, clientX: 400, clientY: -40 }));
        });
        assert.equal(parseFloat(portalFloat.style.top), 50);
        assert.equal(parseFloat(portalFloat.style.height), 200);
      } finally {
        await mounted.unmount();
        floatingShell.cancelFloatDrag();
        h.flushRaf();
      }

      // Fullscreen drops clearance back to default margin
      root.setAttribute('data-fullscreen', '');
      assert.equal(floatingShell.readFloatMinTop(), 12);
      root.removeAttribute('data-fullscreen');

      // Fallback when --dsh-frame-top-clearance is absent on Windows / macOS desktop
      root.style.removeProperty('--dsh-frame-top-clearance');
      root.setAttribute('data-windows-titlebar', '');
      assert.equal(floatingShell.readFloatMinTop(), 52);
      root.removeAttribute('data-windows-titlebar');
      root.setAttribute('data-platform', 'darwin');
      assert.equal(floatingShell.readFloatMinTop(), 52);
    } finally {
      restoreRoot();
    }
  });
});
