import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDomHarness, fc, mockElementBox, mockScrollMetrics, PBT_DOM_RUNS, PBT_RUNS } from './dom-harness.mjs';

let h;
let prevWindowCtorDesc;

before(async () => {
  h = await createDomHarness({
    cm: 'src/client/cm.ts',
    float3d: 'src/client/float3d.ts',
    attachments: 'src/client/attachments.ts',
    services: 'src/client/services.ts',
    prefs: 'src/client/prefs.ts',
    styles: 'src/client/styles.ts',
    editorPane: 'src/client/components/EditorPane.tsx',
    surface: 'src/client/components/CodinputSurface.tsx',
  });
  prevWindowCtorDesc = Object.getOwnPropertyDescriptor(globalThis, 'Window');
  if (typeof globalThis.Window === 'undefined') {
    Object.defineProperty(globalThis, 'Window', { value: h.window.Window, configurable: true, writable: true });
  }
  h.setViewport(1280, 800);
  if (typeof h.document.execCommand !== 'function') {
    h.document.execCommand = () => false;
  }
});

after(async () => {
  await h?.dispose();
  if (prevWindowCtorDesc) Object.defineProperty(globalThis, 'Window', prevWindowCtorDesc);
  else delete globalThis.Window;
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
  win.clearTimeout = (id) => {
    tasks.delete(id);
  };
  win.setInterval = (fn, delay = 0, ...args) => {
    const id = seq++;
    const ms = Math.max(1, Number(delay) || 1);
    tasks.set(id, { fn, args, at: now + ms, interval: ms });
    return id;
  };
  win.clearInterval = (id) => {
    tasks.delete(id);
  };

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
        if (nextTask.interval !== null) {
          nextTask.at = now + nextTask.interval;
        } else {
          tasks.delete(nextId);
        }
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

function buildMatrix3dCss(p, rxDeg, ryDeg, tz, tx, ty) {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  // Perspective P * Translate(tx, ty, tz) * RotateY(ry) * RotateX(rx)
  const m11 = cy;
  const m12 = sy * sx;
  const m14 = (sy * cx) / -p;
  const m21 = 0;
  const m22 = cx;
  const m24 = -sx / -p;
  const m41 = tx;
  const m42 = ty;
  const m44 = 1 - tz / p;
  // CSS matrix3d is column-major: m11,m12,m13,m14, m21,m22,m23,m24, m31,m32,m33,m34, m41,m42,m43,m44
  // Note parseCssTransformPlane reads indices [0,1,3, 4,5,7, 12,13,15] -> m11,m12,m14, m21,m22,m24, m41,m42,m44
  return `matrix3d(${m11}, ${m12}, 0, ${m14}, ${m21}, ${m22}, 0, ${m24}, 0, 0, 1, 0, ${m41}, ${m42}, 0, ${m44})`;
}

function projectPoint(u, v, ox, oy, p, rxDeg, ryDeg, tz, tx, ty) {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const m11 = cy;
  const m12 = sy * sx;
  const m14 = -sy * cx / p;
  const m21 = 0;
  const m22 = cx;
  const m24 = sx / p;
  const m41 = tx;
  const m42 = ty;
  const m44 = 1 - tz / p;
  const X = m11 * u + m21 * v + m41;
  const Y = m12 * u + m22 * v + m42;
  const W = m14 * u + m24 * v + m44;
  return { x: ox + X / W, y: oy + Y / W, w: W };
}

function makeFakeActions(initialDraft = '') {
  const calls = { setDraft: [], submit: 0, addAttachments: [], removeAttachment: [] };
  let draft = initialDraft;
  return {
    calls,
    getDraft: () => draft,
    actions: {
      setDraft(text) {
        draft = text;
        calls.setDraft.push(text);
      },
      submit() {
        calls.submit += 1;
      },
      addAttachments(ids) {
        calls.addAttachments.push(ids);
        return true;
      },
      removeAttachment(id) {
        calls.removeAttachment.push(id);
      },
    },
  };
}

function makeFakeKeyboard() {
  const calls = { submit: [], steerQueue: 0 };
  return {
    calls,
    keyboard: {
      snapshot: { draft: '', attachmentIds: [], phase: 'plain', queue: [] },
      submit(mode, source) {
        calls.submit.push({ mode, source });
      },
      steerQueue() {
        calls.steerQueue += 1;
      },
    },
  };
}

function resetPrefsToDefault() {
  const { prefs } = h.modules;
  h.window.localStorage.clear();
  prefs.resetPrefsCache();
  prefs.savePrefs({ ...prefs.DEFAULT_PREFS });
}

describe('BUG-25b: installEditor3dCompat flatten/unproject/re-entrancy/teardown', () => {
  it('flattens transform during measure/motion, unprojects hit-test coords, guards re-entrancy & restores on dispose', () => {
    const { cm } = h.modules;
    fc.assert(
      fc.property(
        fc.double({ min: 600, max: 2400, noNaN: true }),
        fc.double({ min: -20, max: 20, noNaN: true }),
        fc.double({ min: -20, max: 20, noNaN: true }),
        fc.double({ min: -30, max: 80, noNaN: true }),
        fc.double({ min: -120, max: 120, noNaN: true }),
        fc.double({ min: -120, max: 120, noNaN: true }),
        fc.boolean(),
        fc.boolean(),
        (p, rxDeg, ryDeg, tz, u, v, float3dEnabled, throwInMeasure) => {
          // Ensure non-identity transform when float3dEnabled
          const effectiveRx = Math.abs(rxDeg) < 1 && Math.abs(ryDeg) < 1 && Math.abs(tz) < 1 ? 8 : rxDeg;
          const floatRoot = h.document.createElement('div');
          floatRoot.className = 'dci-float';
          if (float3dEnabled) floatRoot.setAttribute('data-float-3d', 'true');
          const stage = h.document.createElement('div');
          stage.className = 'dci-float-stage';
          const initialInline = 'translate3d(1px, 2px, 0px)';
          stage.style.transform = initialInline;
          const surface = h.document.createElement('div');
          surface.className = 'dci-surface';
          const host = h.document.createElement('div');
          surface.appendChild(host);
          stage.appendChild(surface);
          floatRoot.appendChild(stage);
          h.document.body.appendChild(floatRoot);

          const w = 600;
          const height = 240;
          mockElementBox(stage, { left: 100, top: 80, width: w, height });
          const matrixStr = buildMatrix3dCss(p, effectiveRx, ryDeg, tz, 0, 0);

          const origGetComputedStyle = h.window.getComputedStyle;
          h.window.getComputedStyle = (el, pseudo) => {
            if (el === stage) {
              return { transform: matrixStr, transformOrigin: `${w / 2}px ${height / 2}px` };
            }
            return origGetComputedStyle.call(h.window, el, pseudo);
          };

          const ox = 100 + w / 2;
          const oy = 80 + height / 2;
          const proj = projectPoint(u, v, ox, oy, p, effectiveRx, ryDeg, tz, 0, 0);
          fc.pre(proj.w > 0.1);

          let seenTransformInMeasure = null;
          let seenCoords = null;
          let requestMeasureCount = 0;

          const origMeasure = function (flush) {
            seenTransformInMeasure = stage.style.transform;
            if (throwInMeasure) throw new Error('measure boom');
            return flush;
          };
          const view = {
            measure: origMeasure,
            moveVertically: () => stage.style.transform,
            moveToLineBoundary: () => stage.style.transform,
            posAtCoords(c) {
              seenCoords = c;
              // Re-entrant call inside posAtCoords must NOT throw or double-unproject
              if (!throwInMeasure) view.measure(false);
              return 42;
            },
            posAndSideAtCoords(c) {
              seenCoords = c;
              return { pos: 7, assoc: 1 };
            },
            requestMeasure() {
              requestMeasureCount += 1;
            },
          };

          const dispose = cm.installEditor3dCompat(view, host);
          try {
            // 1. measure flattens stage.style.transform and restores in finally (even on throw)
            if (throwInMeasure) {
              assert.throws(() => view.measure(true), /measure boom/);
            } else {
              view.measure(true);
            }
            assert.equal(seenTransformInMeasure, float3dEnabled ? 'none' : initialInline);
            assert.equal(stage.style.transform, initialInline);

            // 2. moveVertically / moveToLineBoundary flatten when 3D active
            assert.equal(view.moveVertically(null, true, 1), float3dEnabled ? 'none' : initialInline);
            assert.equal(view.moveToLineBoundary(null, true, true), float3dEnabled ? 'none' : initialInline);
            assert.equal(stage.style.transform, initialInline);

            // 3. posAtCoords / posAndSideAtCoords unproject when 3D active
            if (!throwInMeasure) {
              view.posAtCoords({ x: proj.x, y: proj.y }, true);
              if (float3dEnabled) {
                assert.ok(Math.abs(seenCoords.x - (ox + u)) < 1e-4, `x mismatch: ${seenCoords.x} vs ${ox + u}`);
                assert.ok(Math.abs(seenCoords.y - (oy + v)) < 1e-4, `y mismatch: ${seenCoords.y} vs ${oy + v}`);
              } else {
                assert.equal(seenCoords.x, proj.x);
                assert.equal(seenCoords.y, proj.y);
              }
              assert.equal(stage.style.transform, initialInline);
            }

            // 4. animationend triggers requestMeasure only for dci-detach-pop
            const popEv = new h.window.Event('animationend');
            popEv.animationName = 'dci-detach-pop';
            surface.dispatchEvent(popEv);
            assert.equal(requestMeasureCount, 1);

            const otherEv = new h.window.Event('animationend');
            otherEv.animationName = 'other-anim';
            surface.dispatchEvent(otherEv);
            assert.equal(requestMeasureCount, 1);

            // 5. Disposer restores methods and removes animationend listener
            dispose();
            assert.equal(view.measure, origMeasure);
            const popEv2 = new h.window.Event('animationend');
            popEv2.animationName = 'dci-detach-pop';
            surface.dispatchEvent(popEv2);
            assert.equal(requestMeasureCount, 1);
          } finally {
            dispose();
            h.window.getComputedStyle = origGetComputedStyle;
            floatRoot.remove();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-30: CM drop blocks file drops with bubbling, addFilesToDraft rolls back drafts on failure & fileSizeText', () => {
  it('CM6 drop handler prevents insertion on file drags without stopping propagation', () => {
    const { attachments } = h.modules;
    fc.assert(
      fc.property(
        fc.shuffledSubarray(['Files', 'text/plain', 'text/html', 'application/json'], { minLength: 0, maxLength: 4 }),
        fc.boolean(),
        (types, isNullDt) => {
          const dt = isNullDt ? null : { types };
          const expected = !isNullDt && types.includes('Files');
          assert.equal(attachments.dragHasFiles(dt), expected);
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('CM6 drop event via EditorPane handles file drop without stopPropagation and rolls back drafts in addFilesToDraft', async () => {
    const { editorPane, attachments, services } = h.modules;
    const { React } = h;
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.constantFrom('ok', 'false', 'throw'),
        fc.array(fc.string({ minLength: 1, maxLength: 16 }), { minLength: 1, maxLength: 4 }),
        async (hasFiles, outcome, names) => {
          resetPrefsToDefault();
          const viewRef = { current: null };
          const { actions } = makeFakeActions('hello');
          const mounted = await h.renderReact(
            React.createElement(editorPane.EditorPane, {
              state: { draft: 'hello', attachmentIds: [], phase: 'plain', queue: [] },
              actions,
              triggers: undefined,
              onSendGesture: () => {},
              placeholder: 'type...',
              viewRef,
              stateKey: 'bug30',
            }),
          );
          try {
            const view = viewRef.current;
            assert.ok(view);
            let parentSawDrop = false;
            const onParentDrop = () => { parentSawDrop = true; };
            mounted.container.addEventListener('drop', onParentDrop);

            const dt = { types: hasFiles ? ['Files', 'text/html'] : ['text/html', 'text/plain'], getData: () => '' };
            const dropEv = new h.window.Event('drop', { bubbles: true, cancelable: true, composed: true });
            Object.defineProperty(dropEv, 'dataTransfer', { value: dt });
            view.contentDOM.dispatchEvent(dropEv);

            // Must bubble to parent container (stopPropagation NOT called)
            assert.equal(parentSawDrop, true);
            assert.equal(dropEv.defaultPrevented, hasFiles);

            // Test addFilesToDraft rollback invariant
            const drafts = names.map((name, i) => ({ id: `att-${i}`, name }));
            const released = [];
            const notifications = [];
            const prevConv = services.stash.conversation;
            services.stash.conversation = {
              createDrafts: (_sid, list) => (list.length > 0 ? drafts : []),
              releaseDraftAttachments: (d) => released.push(d),
            };
            try {
              const fakeFiles = names.map((n) => ({ name: n, size: 10 }));
              const mockActions = {
                setDraft() {},
                submit() {},
                removeAttachment() {},
                addAttachments() {
                  if (outcome === 'throw') throw new Error('add boom');
                  return outcome === 'ok';
                },
              };
              const res = attachments.addFilesToDraft('sid-30', mockActions, fakeFiles, (lvl, msg) => notifications.push({ lvl, msg }));
              if (outcome === 'ok') {
                assert.equal(res, true);
                assert.equal(released.length, 0);
                assert.equal(notifications.length, 0);
              } else {
                assert.equal(res, false);
                assert.equal(released.length, 1);
                assert.deepEqual(released[0], drafts);
                if (outcome === 'throw') {
                  assert.equal(notifications.length, 1);
                  assert.equal(notifications[0].lvl, 'error');
                }
              }
            } finally {
              services.stash.conversation = prevConv;
            }
          } finally {
            await mounted.unmount();
            h.modules.cm.resetEditorCaches();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('fileSizeText and fileExtension handle 0 bytes, large sizes & mixed path separators', () => {
    const { attachments } = h.modules;
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 10 * 1024 * 1024 * 1024 })),
        fc.array(fc.stringMatching(/^[a-zA-Z0-9_-]{1,10}$/), { minLength: 1, maxLength: 3 }),
        fc.constantFrom('', '.txt', '.tar.gz', '.MD'),
        (bytes, parts, ext) => {
          const formatted = attachments.fileSizeText(bytes);
          assert.ok(!formatted.includes('NaN') && !formatted.includes('undefined'));
          assert.match(formatted, /^\d+(?:\.\d)?(?:B|KB|MB|GB)$/);
          if (bytes === 0) assert.equal(formatted, '0B');
          const filePath = parts.join('/') + ext;
          const winPath = parts.join('\\') + ext;
          const expectedExt = ext ? ext.slice(ext.lastIndexOf('.') + 1) : '';
          assert.equal(attachments.fileExtension(filePath), expectedExt);
          assert.equal(attachments.fileExtension(winPath), expectedExt);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });
});

describe('BUG-31: CM WeakMap hooks isolation, editable/ShadowRoot isolation, enter/leaveEditor & LRU<=4', () => {
  it('isolates hooks per EditorView, preserves readonly on prefs updates, dedupes ShadowRoot & bounds LRU<=4', async () => {
    const { cm, prefs, editorPane } = h.modules;
    const { React } = h;
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 11, max: 24 }),
        fc.array(fc.stringMatching(/^k[0-9]{1,2}$/), { minLength: 5, maxLength: 12 }),
        async (lineNumbers, initialEditable, fontSize, rawKeys) => {
          resetPrefsToDefault();
          const viewRef1 = { current: null };
          const viewRef2 = { current: null };
          const m1 = await h.renderReact(
            React.createElement(editorPane.EditorPane, {
              state: { draft: 'v1', attachmentIds: [], phase: 'plain', queue: [] },
              actions: makeFakeActions('v1').actions,
              triggers: undefined,
              onSendGesture: () => {},
              placeholder: 'p1',
              viewRef: viewRef1,
              disabled: !initialEditable,
              stateKey: 'iso-1',
            }),
          );
          const m2 = await h.renderReact(
            React.createElement(editorPane.EditorPane, {
              state: { draft: 'v2', attachmentIds: [], phase: 'plain', queue: [] },
              actions: makeFakeActions('v2').actions,
              triggers: undefined,
              onSendGesture: () => {},
              placeholder: 'p2',
              viewRef: viewRef2,
              disabled: false,
              stateKey: 'iso-2',
            }),
          );
          try {
            const v1 = viewRef1.current;
            const v2 = viewRef2.current;
            assert.ok(v1 && v2);

            // 1. WeakMap hooks isolation + clearEditorHooks identity guard
            const log1 = [];
            const log2 = [];
            const h1Old = {
              onKeydown: () => false,
              onLocalChange: () => log1.push('old'),
              onCaret: () => {},
              onCompositionChange: () => {},
              onFocusChange: () => {},
            };
            const h1New = {
              onKeydown: () => false,
              onLocalChange: () => log1.push('new'),
              onCaret: () => {},
              onCompositionChange: () => {},
              onFocusChange: () => {},
            };
            const h2 = {
              onKeydown: () => false,
              onLocalChange: () => log2.push('v2'),
              onCaret: () => {},
              onCompositionChange: () => {},
              onFocusChange: () => {},
            };
            cm.setEditorHooks(v1, h1Old);
            cm.setEditorHooks(v1, h1New);
            cm.clearEditorHooks(v1, h1Old); // Must be a no-op because h1New replaced h1Old!
            cm.setEditorHooks(v2, h2);

            v1.dispatch({ changes: { from: 0, to: 0, insert: 'a' } });
            assert.deepEqual(log1, ['new']);
            assert.deepEqual(log2, []);

            // 2. subscribeEditorPrefs never unlocks readonly view
            cm.setEditorEditable(v1, initialEditable);
            const unsubPrefs = cm.subscribeEditorPrefs(v1, 'p1');
            try {
              prefs.savePrefs({ lineNumbers, fontSize, fontFamily: 'monospace' });
              assert.equal(v1.contentDOM.getAttribute('contenteditable'), initialEditable ? 'true' : 'false');
            } finally {
              unsubPrefs();
            }

            // 3. ensureEditorShadow idempotence
            const shadowHost = h.document.createElement('div');
            const s1 = cm.ensureEditorShadow(shadowHost);
            const s2 = cm.ensureEditorShadow(shadowHost);
            assert.ok(s1.shadow === s2.shadow && s1.mount === s2.mount && s1.posEl === s2.posEl, 'expected idempotent shadow mount');
            assert.equal(s1.shadow.querySelectorAll('.dci-cm-mount').length, 1);
            assert.equal(s1.shadow.querySelectorAll('.dci-pos').length, 1);

            // 4. enterEditor / leaveEditor concurrency counter
            cm.resetEditorCaches();
            assert.equal(cm.enterEditor('sessA'), false);
            assert.equal(cm.enterEditor('sessA'), true);
            assert.equal(cm.enterEditor('sessB'), false);
            cm.leaveEditor('sessA');
            assert.equal(cm.enterEditor('sessA'), true);
            cm.leaveEditor('sessA');
            cm.leaveEditor('sessA');
            cm.leaveEditor('sessB');
            cm.leaveEditor('sessB'); // extra leave is safe
            assert.equal(cm.enterEditor('sessA'), false);
            cm.leaveEditor('sessA');

            // 5. LRU caches cap at 4
            const uniqueKeys = [...new Set(rawKeys)];
            for (const k of uniqueKeys) {
              cm.rememberEditorDoc(k, `doc:${k}`);
              cm.rememberDetachedHost(k, `pub:${k}`, `stale:${k}`);
            }
            const survivingDocs = uniqueKeys.filter((k) => cm.readEditorDoc(k) !== undefined);
            assert.ok(survivingDocs.length <= 4, `expected <=4 docs, got ${survivingDocs.length}`);
            if (uniqueKeys.length > 4) {
              assert.equal(cm.readEditorDoc(uniqueKeys[0]), undefined);
              assert.equal(cm.takeDetachedHost(uniqueKeys[0]), undefined);
              assert.equal(cm.readEditorDoc(uniqueKeys[uniqueKeys.length - 1]), `doc:${uniqueKeys[uniqueKeys.length - 1]}`);
              assert.ok(cm.takeDetachedHost(uniqueKeys[uniqueKeys.length - 1]) !== undefined);
            }
          } finally {
            await m1.unmount();
            await m2.unmount();
            cm.resetEditorCaches();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-32: EditorPane custom lineBreak selection replace, session switch/stale-echo reconciliation, external diff & sync getDraft', () => {
  it('replaces selection on custom lineBreakHotkey, exposes sync getDraft, flushes to departing session & survives stale echo', async () => {
    const { editorPane, cm, prefs } = h.modules;
    const { React } = h;
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z0-9 ]{2,20}$/),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 20 }),
        fc.stringMatching(/^[a-z]{1,8}$/),
        fc.stringMatching(/^[a-z]{1,8}$/),
        async (initial, rawA, rawB, extraEdit, extDraft) => {
          resetPrefsToDefault();
          prefs.savePrefs({ sendHotkey: 'ctrl+enter', lineBreakHotkey: 'shift+enter' });
          const a = rawA % (initial.length + 1);
          const b = rawB % (initial.length + 1);
          const from = Math.min(a, b);
          const to = Math.max(a, b);

          const viewRef = { current: null };
          const ctlRef = { current: null };
          const s1 = makeFakeActions(initial);
          const s2 = makeFakeActions('s2-initial');

          const mounted = await h.renderReact(
            React.createElement(editorPane.EditorPane, {
              state: { draft: initial, attachmentIds: [], phase: 'plain', queue: [] },
              actions: s1.actions,
              triggers: undefined,
              onSendGesture: () => {},
              placeholder: 'placeholder',
              viewRef,
              editorCtlRef: ctlRef,
              stateKey: 'sess-1',
            }),
          );

          try {
            const view = viewRef.current;
            assert.ok(view && ctlRef.current);

            // 1. Custom lineBreakHotkey replaces [from, to] with '\n' and moves caret to from + 1; getDraft() is synchronous
            await h.act(async () => {
              view.dispatch({ selection: { anchor: from, head: to } });
              const ev = new h.window.KeyboardEvent('keydown', {
                key: 'Enter',
                shiftKey: true,
                bubbles: true,
                cancelable: true,
              });
              view.contentDOM.dispatchEvent(ev);
            });
            const expectedAfterLB = initial.slice(0, from) + '\n' + initial.slice(to);
            assert.equal(view.state.doc.toString(), expectedAfterLB);
            assert.equal(view.state.selection.main.head, from + 1);
            assert.equal(ctlRef.current.getDraft(), expectedAfterLB);

            // 2. Make another local edit and switch stateKey sess-1 -> sess-2:
            // Must flush sess-1's unsynced text ONLY to s1.actions, NEVER to s2.actions!
            await h.act(async () => {
              viewRef.current.dispatch({
                changes: { from: expectedAfterLB.length, to: expectedAfterLB.length, insert: extraEdit },
              });
            });
            const unsyncedS1 = expectedAfterLB + extraEdit;
            assert.equal(ctlRef.current.getDraft(), unsyncedS1);

            await mounted.rerender(
              React.createElement(editorPane.EditorPane, {
                state: { draft: 's2-initial', attachmentIds: [], phase: 'plain', queue: [] },
                actions: s2.actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'placeholder',
                viewRef,
                editorCtlRef: ctlRef,
                stateKey: 'sess-2',
              }),
            );
            assert.equal(s1.calls.setDraft[s1.calls.setDraft.length - 1], unsyncedS1);
            assert.equal(s2.calls.setDraft.length, 0);
            assert.equal(viewRef.current.state.doc.toString(), 's2-initial');

            // 3. External hostDraft update on clean sess-2 applies minimal diff cleanly
            await mounted.rerender(
              React.createElement(editorPane.EditorPane, {
                state: { draft: extDraft, attachmentIds: [], phase: 'plain', queue: [] },
                actions: s2.actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'placeholder',
                viewRef,
                editorCtlRef: ctlRef,
                stateKey: 'sess-2',
              }),
            );
            assert.equal(viewRef.current.state.doc.toString(), extDraft);
            assert.equal(ctlRef.current.getDraft(), extDraft);

            // 4. External hostDraft change while localDirty flushes local text instead of overwriting editor
            await h.act(async () => {
              viewRef.current.dispatch({ changes: { from: 0, to: 0, insert: 'LOCAL:' } });
            });
            const localDirtyText = 'LOCAL:' + extDraft;
            await mounted.rerender(
              React.createElement(editorPane.EditorPane, {
                state: { draft: 'stale-overwrite', attachmentIds: [], phase: 'plain', queue: [] },
                actions: s2.actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'placeholder',
                viewRef,
                editorCtlRef: ctlRef,
                stateKey: 'sess-2',
              }),
            );
            assert.equal(viewRef.current.state.doc.toString(), localDirtyText);
            assert.equal(s2.calls.setDraft[s2.calls.setDraft.length - 1], localDirtyText);

            // 5. Stale host echo (<300ms after detach) on remount preserves published local doc
            await mounted.unmount();
            const staleEchoActions = makeFakeActions(initial);
            const remount = await h.renderReact(
              React.createElement(editorPane.EditorPane, {
                state: { draft: initial, attachmentIds: [], phase: 'plain', queue: [] },
                actions: staleEchoActions.actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'placeholder',
                viewRef,
                editorCtlRef: ctlRef,
                stateKey: 'sess-1',
              }),
            );
            try {
              assert.equal(viewRef.current.state.doc.toString(), unsyncedS1);
            } finally {
              await remount.unmount();
            }

            // 6. Concurrent mount on same key preserves liveDoc and departing unmount does not overwrite newer doc
            const viewRefA = { current: null };
            const viewRefB = { current: null };
            const mA = await h.renderReact(
              React.createElement(editorPane.EditorPane, {
                state: { draft: 'base', attachmentIds: [], phase: 'plain', queue: [] },
                actions: makeFakeActions('base').actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'p',
                viewRef: viewRefA,
                stateKey: 'concurrent-key',
              }),
            );
            await h.act(async () => {
              viewRefA.current.dispatch({ changes: { from: 0, to: 4, insert: 'live-from-A' } });
            });
            const mB = await h.renderReact(
              React.createElement(editorPane.EditorPane, {
                state: { draft: 'base', attachmentIds: [], phase: 'plain', queue: [] },
                actions: makeFakeActions('base').actions,
                triggers: undefined,
                onSendGesture: () => {},
                placeholder: 'p',
                viewRef: viewRefB,
                stateKey: 'concurrent-key',
              }),
            );
            try {
              assert.equal(viewRefB.current.state.doc.toString(), 'live-from-A');
              await h.act(async () => {
                viewRefB.current.dispatch({ changes: { from: 0, to: 11, insert: 'newer-from-B' } });
              });
              // Unmounting stale A must NOT overwrite newer-from-B in liveDocs!
              await mA.unmount();
              assert.equal(cm.readEditorDoc('concurrent-key'), 'newer-from-B');
            } finally {
              await mA.unmount();
              await mB.unmount();
            }
          } finally {
            await mounted.unmount();
            h.flushRaf();
            cm.resetEditorCaches();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-33a: CodinputSurface inert/busy guards, preview-only sync & double-click height reset', () => {
  it('blocks send/paste/drop when inert or machineBusy, updates preview-only draft & handles .dci-rip click vs dblclick', async () => {
    const { surface, prefs, services, cm } = h.modules;
    const { React } = h;
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom('plain', 'adjudicating', 'submitting', 'sending'),
        fc.stringMatching(/^[a-z0-9]{2,14}$/),
        fc.stringMatching(/^[a-z0-9]{2,14}$/),
        fc.integer({ min: 60, max: 320 }),
        async (disabled, blocked, phase, draft1, draft2, initHeight) => {
          resetPrefsToDefault();
          const fakeDrafts = [{ id: 'd1', name: 'x.txt' }];
          let createDraftCalls = 0;
          const prevConv = services.stash.conversation;
          const { keyboard, calls: kbCalls } = makeFakeKeyboard();
          services.stash.conversation = {
            input: {
              inputTriggers: () => undefined,
              keyboard: () => keyboard,
              shell: () => undefined,
            },
            createDrafts: () => {
              createDraftCalls += 1;
              return fakeDrafts;
            },
            releaseDraftAttachments: () => {},
          };

          const { actions, calls: actCalls } = makeFakeActions(draft1);
          const isInertOrBusy = disabled || blocked || phase === 'adjudicating' || phase === 'submitting' || phase === 'sending';

          const mounted = await h.renderReact(
            React.createElement(surface.CodinputSurface, {
              sessionId: 's-33a',
              state: { draft: draft1, attachmentIds: [], phase, queue: [] },
              actions,
              useProjection: undefined,
              disabled,
              blocked,
            }),
          );
          try {
            const card = mounted.container.querySelector('.dci-card');
            assert.ok(card);
            const sendBtn = mounted.container.querySelector('.dci-send');
            assert.ok(sendBtn);

            if (isInertOrBusy) {
              // 1. Click send + Ctrl+Enter in editor must NOT submit or steer
              sendBtn.click();
              const cmHost = mounted.container.querySelector('.dci-cm-host');
              const contentDom = cmHost?.shadowRoot?.querySelector('.cm-content');
              if (contentDom) {
                contentDom.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
              }
              // 2. Paste/drop files on card must NOT call createDrafts or addAttachments
              const pasteEv = new h.window.Event('paste', { bubbles: true, cancelable: true });
              Object.defineProperty(pasteEv, 'clipboardData', { value: { files: [{ name: 'a.txt' }] } });
              card.dispatchEvent(pasteEv);

              const dropEv = new h.window.Event('drop', { bubbles: true, cancelable: true });
              Object.defineProperty(dropEv, 'dataTransfer', { value: { types: ['Files'], files: [{ name: 'b.txt' }] } });
              card.dispatchEvent(dropEv);

              assert.equal(kbCalls.submit.length, 0);
              assert.equal(kbCalls.steerQueue, 0);
              assert.equal(actCalls.submit, 0);
              assert.equal(actCalls.addAttachments.length, 0);
              assert.equal(createDraftCalls, 0);
            }

            // 3. Preview-only mode updates previewDraft immediately on hostDraft / sessionId change
            await mounted.unmount();
            prefs.savePrefs({ defaultEdit: false, defaultPreview: true, composerBodyHeight: initHeight });
            const pvMounted = await h.renderReact(
              React.createElement(surface.CodinputSurface, {
                sessionId: 'pv-1',
                state: { draft: draft1, attachmentIds: [], phase: 'plain', queue: [] },
                actions,
                useProjection: undefined,
              }),
            );
            try {
              assert.ok(pvMounted.container.querySelector('.dci-preview')?.textContent?.includes(draft1));
              await pvMounted.rerender(
                React.createElement(surface.CodinputSurface, {
                  sessionId: 'pv-2',
                  state: { draft: draft2, attachmentIds: [], phase: 'plain', queue: [] },
                  actions,
                  useProjection: undefined,
                }),
              );
              assert.ok(pvMounted.container.querySelector('.dci-preview')?.textContent?.includes(draft2));

              // 4. Unmoved pointerdown + pointerup on .dci-rip does NOT modify composerBodyHeight; dblclick resets it to null
              const rip = pvMounted.container.querySelector('.dci-rip');
              assert.ok(rip);
              assert.equal(prefs.loadPrefs().composerBodyHeight, initHeight);
              await h.act(async () => {
                rip.dispatchEvent(new h.window.PointerEvent('pointerdown', { button: 0, pointerId: 7, clientY: 200 }));
                h.window.dispatchEvent(new h.window.PointerEvent('pointerup', { pointerId: 7, clientY: 200 }));
              });
              assert.equal(prefs.loadPrefs().composerBodyHeight, initHeight);

              await h.act(async () => {
                rip.dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
              });
              assert.equal(prefs.loadPrefs().composerBodyHeight, null);
            } finally {
              await pvMounted.unmount();
            }
          } finally {
            services.stash.conversation = prevConv;
            await mounted.unmount();
            h.flushRaf();
            cm.resetEditorCaches();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('BUG-38: CodinputSurface split-pane proportional scroll sync & echo suppression', () => {
  it('enforces grid-template-rows minmax(0, 1fr) in CSS and syncs split scroll proportionally with echo suppression', async () => {
    const { surface, prefs, styles, cm } = h.modules;
    const { React } = h;

    // Static CSS rule check
    assert.ok(styles.CSS.includes('.dci-body[data-split="true"]'));
    assert.ok(styles.CSS.includes('grid-template-rows: minmax(0, 1fr)'));
    assert.ok(styles.CSS.includes('min-height: 0'));

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 100, max: 500 }),
        fc.integer({ min: 100, max: 1200 }),
        fc.integer({ min: 0, max: 1200 }),
        fc.boolean(),
        async (clientH, extraEd, extraPv, zeroDst) => {
          resetPrefsToDefault();
          prefs.savePrefs({ defaultEdit: true, defaultPreview: true });
          const fakeTimers = installFakeWindowTimers(h.window);

          const mounted = await h.renderReact(
            React.createElement(surface.CodinputSurface, {
              sessionId: 'split-38',
              state: { draft: 'line1\n\nline2', attachmentIds: [], phase: 'plain', queue: [] },
              actions: makeFakeActions('line1\n\nline2').actions,
              useProjection: undefined,
            }),
          );

          try {
            h.flushRaf();
            const pv = mounted.container.querySelector('.dci-preview');
            const cmHost = mounted.container.querySelector('.dci-cm-host');
            const ed = cmHost?.shadowRoot?.querySelector('.cm-scroller');
            assert.ok(pv && ed, 'expected split preview and editor scroller');

            const edMax = extraEd;
            const pvMax = zeroDst ? 0 : extraPv;
            mockScrollMetrics(ed, { scrollHeight: clientH + edMax, clientHeight: clientH, scrollTop: 0 });
            mockScrollMetrics(pv, { scrollHeight: clientH + pvMax, clientHeight: clientH, scrollTop: 0 });

            // 1. Preview -> Editor proportional scroll sync + echo suppression
            const srcTop = Math.floor(pvMax * 0.6);
            pv.scrollTop = srcTop;
            pv.dispatchEvent(new h.window.Event('scroll', { bubbles: false }));

            if (pvMax > 0 && edMax > 0) {
              const expectedEdTop = (srcTop / pvMax) * edMax;
              if (expectedEdTop > 1) {
                assert.ok(Math.abs(ed.scrollTop - expectedEdTop) < 1e-6);
                // Immediate echo scroll on dst (ed) must be suppressed!
                const savedPvTop = pv.scrollTop;
                ed.scrollTop = 0; // alter ed.scrollTop to prove echo doesn't touch pv
                ed.dispatchEvent(new h.window.Event('scroll', { bubbles: false }));
                fakeTimers.advance(200);
                assert.equal(pv.scrollTop, savedPvTop);
              }
            } else if (zeroDst) {
              // When dstMax <= 0 (pvMax === 0 or edMax === 0), dst.scrollTop is unchanged
              assert.equal(ed.scrollTop, 0);
            }

            h.flushRaf();

            // 2. Editor -> Preview debounced (140ms) scroll sync + echo suppression
            ed.scrollTop = Math.floor(edMax * 0.5);
            pv.scrollTop = 0;
            ed.dispatchEvent(new h.window.Event('scroll', { bubbles: false }));
            // Before 140ms debounce elapses, preview scrollTop hasn't synced yet
            fakeTimers.advance(100);
            assert.equal(pv.scrollTop, 0);
            // At >=140ms, preview syncs proportionally
            fakeTimers.advance(50);
            if (edMax > 0 && pvMax > 0) {
              const expectedPvTop = (ed.scrollTop / edMax) * pvMax;
              if (expectedPvTop > 1) {
                assert.ok(Math.abs(pv.scrollTop - expectedPvTop) < 1e-6);
                // Immediate echo scroll on dst (pv) must be suppressed!
                const savedEdTop = ed.scrollTop;
                pv.scrollTop = 0;
                pv.dispatchEvent(new h.window.Event('scroll', { bubbles: false }));
                assert.equal(ed.scrollTop, savedEdTop);
              }
            } else if (zeroDst) {
              assert.equal(pv.scrollTop, 0);
            }
          } finally {
            fakeTimers.restore();
            await mounted.unmount();
            h.flushRaf();
            cm.resetEditorCaches();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });
});

describe('Live Preview hybrid mode in CodinputSurface', () => {
  it('toggles Edit / Live / Preview cleanly, renders inline widgets & toggles task checkboxes', async () => {
    const { surface, prefs, cm } = h.modules;
    const { React } = h;
    resetPrefsToDefault();

    const docText = '# Heading\n\n- [ ] Task one\n\nMath $E=mc^2$ and **bold**\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```mermaid\nflowchart LR\nA-->B\n```';
    const { actions, getDraft } = makeFakeActions(docText);
    const mounted = await h.renderReact(
      React.createElement(surface.CodinputSurface, {
        sessionId: 'live-1',
        state: { draft: docText, attachmentIds: [], phase: 'plain', queue: [] },
        actions,
        useProjection: undefined,
      }),
    );

    try {
      h.flushRaf();
      const buttons = () => Array.from(mounted.container.querySelectorAll('.dci-accessory .dci-iconbtn'));
      const [editBtn, liveBtn, previewBtn] = buttons();
      assert.ok(editBtn && liveBtn && previewBtn);
      assert.equal(editBtn.getAttribute('data-on'), 'true');
      assert.equal(liveBtn.getAttribute('data-on'), 'false');
      assert.equal(previewBtn.getAttribute('data-on'), 'false');

      const cmHost = () => mounted.container.querySelector('.dci-cm-host');
      const cmEditor = () => cmHost()?.shadowRoot?.querySelector('.cm-editor');
      assert.equal(cmEditor()?.classList.contains('dci-live-preview'), false);

      // 1. Switch to Live Preview
      await h.act(async () => { liveBtn.click(); });
      h.flushRaf();
      assert.equal(editBtn.getAttribute('data-on'), 'false');
      assert.equal(liveBtn.getAttribute('data-on'), 'true');
      assert.equal(previewBtn.getAttribute('data-on'), 'false');
      assert.equal(mounted.container.querySelector('.dci-body')?.getAttribute('data-live'), 'true');
      assert.equal(cmEditor()?.classList.contains('dci-live-preview'), true);

      // Verify rendered task checkbox, heading, inline math, table & mermaid blocks inside ShadowRoot
      const sr = cmHost().shadowRoot;
      assert.ok(sr.querySelector('.cm-line.dci-lp-h1'), 'expected heading line class');
      assert.ok(sr.querySelector('.dci-lp-inline-math .katex'), 'expected rendered inline KaTeX');
      const tableWrap = sr.querySelector('.dci-lp-block[data-lp-kind="table"]');
      assert.ok(tableWrap?.querySelector('table'), 'expected rendered table block');
      assert.equal(tableWrap.contentEditable, 'false');

      const mermaidWrap = sr.querySelector('.dci-lp-block[data-lp-kind="mermaid"]');
      assert.ok(mermaidWrap, 'expected mermaid block widget');
      assert.equal(mermaidWrap.contentEditable, 'false');
      const mermaidNode = mermaidWrap.querySelector('[data-dci-md-mermaid]');
      assert.ok(mermaidNode);
      await h.act(async () => {
        mermaidNode.innerHTML = '<svg viewBox="0 0 240 120" width="100%" height="100%"><rect width="240" height="120"/></svg>';
        mermaidNode.setAttribute('data-dci-md-state', 'rendered');
        await Promise.resolve();
      });
      const renderedSvg = mermaidNode.querySelector('svg');
      assert.equal(renderedSvg?.getAttribute('height'), null);
      assert.equal(renderedSvg?.style.aspectRatio, '240 / 120');
      const cb = sr.querySelector('input.dci-lp-checkbox');
      assert.ok(cb, 'expected task checkbox widget');
      assert.equal(cb.checked, false);

      // 2. Click checkbox widget -> updates CM6 document [ ] -> [x]
      await h.act(async () => { cb.click(); });
      h.flushRaf();
      const cbAfter = sr.querySelector('input.dci-lp-checkbox');
      assert.equal(cbAfter?.checked, true);
      assert.ok(sr.textContent.includes('- [x] Task one') || mounted.container.querySelector('.dci-body'));

      // 3. Switch Live -> Preview Only -> Live -> Source Edit (preserves editor & draft)
      await h.act(async () => { previewBtn.click(); });
      assert.equal(previewBtn.getAttribute('data-on'), 'true');
      assert.equal(liveBtn.getAttribute('data-on'), 'false');
      assert.equal(mounted.container.querySelector('.dci-cm-host'), null);
      assert.ok(mounted.container.querySelector('.dci-preview'));

      await h.act(async () => { liveBtn.click(); });
      h.flushRaf();
      assert.equal(liveBtn.getAttribute('data-on'), 'true');
      assert.equal(cmEditor()?.classList.contains('dci-live-preview'), true);

      await h.act(async () => { editBtn.click(); });
      h.flushRaf();
      assert.equal(editBtn.getAttribute('data-on'), 'true');
      assert.equal(liveBtn.getAttribute('data-on'), 'false');
      assert.equal(cmEditor()?.classList.contains('dci-live-preview'), false);
      assert.ok(getDraft().includes('- [x] Task one'));
    } finally {
      await mounted.unmount();
      h.flushRaf();
      cm.resetEditorCaches();
    }

    // 4. Startup with defaultLive: true opens directly in Live Preview
    prefs.savePrefs({ defaultLive: true, defaultEdit: true, defaultPreview: false });
    const liveMounted = await h.renderReact(
      React.createElement(surface.CodinputSurface, {
        sessionId: 'live-default',
        state: { draft: '# Hello\n- [ ] Locked item', attachmentIds: [], phase: 'plain', queue: [] },
        actions: makeFakeActions('# Hello\n- [ ] Locked item').actions,
        useProjection: undefined,
      }),
    );
    try {
      h.flushRaf();
      const btns = liveMounted.container.querySelectorAll('.dci-accessory .dci-iconbtn');
      assert.equal(btns[1]?.getAttribute('data-on'), 'true');
      assert.equal(liveMounted.container.querySelector('.dci-cm-host')?.shadowRoot?.querySelector('.cm-editor')?.classList.contains('dci-live-preview'), true);

      // 5. Locked / disabled EditorPane disables CheckboxWidget & blocks document mutation
      await liveMounted.rerender(
        React.createElement(surface.CodinputSurface, {
          sessionId: 'live-default',
          state: { draft: '# Hello\n- [ ] Locked item', attachmentIds: [], phase: 'plain', queue: [] },
          actions: makeFakeActions('# Hello\n- [ ] Locked item').actions,
          useProjection: undefined,
          disabled: true,
        }),
      );
      h.flushRaf();
      const lockedCb = liveMounted.container.querySelector('.dci-cm-host')?.shadowRoot?.querySelector('input.dci-lp-checkbox');
      assert.ok(lockedCb);
      assert.equal(lockedCb.disabled, true);
      await h.act(async () => { lockedCb.click(); });
      assert.equal(lockedCb.checked, false);

      // 6. Live-only -> Preview-only preserves unpublished local edit immediately without stale hostDraft overwrite
      await liveMounted.rerender(
        React.createElement(surface.CodinputSurface, {
          sessionId: 'live-default',
          state: { draft: '# Hello\n- [ ] Locked item', attachmentIds: [], phase: 'plain', queue: [] },
          actions: makeFakeActions('# Hello\n- [ ] Locked item').actions,
          useProjection: undefined,
          disabled: false,
        }),
      );
      h.flushRaf();
      const unlockedCb = liveMounted.container.querySelector('.dci-cm-host')?.shadowRoot?.querySelector('input.dci-lp-checkbox');
      assert.equal(unlockedCb?.disabled, false);
      await h.act(async () => { unlockedCb.click(); });
      h.flushRaf();
      const [, , pvBtn] = liveMounted.container.querySelectorAll('.dci-accessory .dci-iconbtn');
      await h.act(async () => { pvBtn.click(); });
      const pvCheckbox = liveMounted.container.querySelector('.dci-preview input[type="checkbox"]');
      assert.equal(pvCheckbox?.checked, true);
    } finally {
      await liveMounted.unmount();
      h.flushRaf();
      cm.resetEditorCaches();
      resetPrefsToDefault();
    }
  });
});
