/** Property-based tests for Group B: Slot Mirroring, Session Binding Generation, Submission & Commands (BUG-06..BUG-15). */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createDomHarness, PBT_DOM_RUNS } from './dom-harness.mjs';
import { compileClientModule, fc, PBT_RUNS } from './harness.mjs';

const { equal: eq, deepEqual: deq, ok } = assert;

const BAR_OMIT_KEYS = [
  'variant', 'occurrence', 'blocked', 'disabled', 'placeholder',
  'workspacePickerOpen', 'onRequestWorkspace', 'accessory', 'hero', 'retry', 'registerFileIntake',
];

describe('Group B: Slot Mirroring, Session Binding Generation, Submission & Commands (BUG-06..BUG-15)', () => {
  let domHarness;
  let pureBundle;

  before(async () => {
    domHarness = await createDomHarness({
      slotEntry: 'components/slotEntry.tsx',
      services: 'services.ts',
    });
    pureBundle = await compileClientModule({
      submission: 'submission.ts',
      userMsgMd: 'components/UserMessageMarkdown.tsx',
      sideinput: 'sideinput.ts',
      barinject: 'barinject.ts',
      command: 'command.ts',
      services: 'services.ts',
      prefs: 'prefs.ts',
      i18n: 'i18n.ts',
      diag: 'diag.ts',
    });
  });

  after(async () => {
    pureBundle?.prefs?.installPrefsSync?.()();
    await domHarness?.dispose();
  });

  it('BUG-06: isRenderableComponent whitelists functions & memo/forwardRef/lazy only', () => {
    const { isRenderableComponent } = domHarness.modules.slotEntry;
    const { React } = domHarness;

    const ALLOWED_SYMS = new Set([
      Symbol.for('react.memo'),
      Symbol.for('react.forward_ref'),
      Symbol.for('react.lazy'),
    ]);

    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(() => null),
          fc.constant(function NamedComp() { return null; }),
          fc.constant(class ClassComp {}),
          fc.constant(React.memo(() => null)),
          fc.constant(React.forwardRef((_p, _r) => null)),
          fc.constant(React.lazy(async () => ({ default: () => null }))),
          fc.constantFrom(...ALLOWED_SYMS).map((sym) => ({ $$typeof: sym })),
          fc.constantFrom(
            Symbol.for('react.element'),
            Symbol.for('react.transitional.element'),
            Symbol.for('react.context'),
            Symbol.for('react.provider'),
            Symbol.for('react.fragment'),
            Symbol.for('react.portal'),
            Symbol('react.memo'),
          ).map((sym) => ({ $$typeof: sym })),
          fc.string().map((s) => ({ $$typeof: Symbol.for(s) })),
          fc.anything(),
        ),
        (candidate) => {
          const expected =
            typeof candidate === 'function' ||
            (candidate !== null &&
              typeof candidate === 'object' &&
              typeof candidate.$$typeof === 'symbol' &&
              ALLOWED_SYMS.has(candidate.$$typeof));
          eq(isRenderableComponent(candidate), expected);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-07: listRows preserves id-less entries, dedupes ids & sorts; useStableKit ignores omitted prop churn', async () => {
    const { listRows, useStableKit } = domHarness.modules.slotEntry;
    const { React, renderReact } = domHarness;

    // Part 1: listRows invariants
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            renderable: fc.boolean(),
            id: fc.option(fc.constantFrom('a', 'b', 'c', 'd', 'e'), { nil: undefined }),
            order: fc.option(fc.integer({ min: -50, max: 50 }), { nil: undefined }),
            hasOptions: fc.boolean(),
          }),
          { minLength: 0, maxLength: 30 },
        ),
        (specs) => {
          const entries = specs.map((s, idx) => {
            const component = s.renderable
              ? Object.assign(() => null, { _idx: idx })
              : { $$typeof: Symbol.for('react.element'), _idx: idx };
            if (!s.hasOptions) return { component };
            const options = {};
            if (s.id !== undefined) options.id = s.id;
            if (s.order !== undefined) options.order = s.order;
            return { component, options };
          });

          const rows = listRows(entries);

          // Expected retention: all renderable id-less entries + first renderable entry per defined id
          const seenIds = new Set();
          const expected = [];
          for (const e of entries) {
            const renderable = typeof e.component === 'function';
            if (!renderable) continue;
            const id = e.options?.id;
            if (id !== undefined) {
              if (seenIds.has(id)) continue;
              seenIds.add(id);
            }
            expected.push(e);
          }

          eq(rows.length, expected.length);
          eq(
            rows.filter((r) => r.options?.id === undefined).length,
            expected.filter((r) => r.options?.id === undefined).length,
          );
          for (const id of seenIds) {
            const matched = rows.filter((r) => r.options?.id === id);
            eq(matched.length, 1);
            eq(matched[0], expected.find((r) => r.options?.id === id));
          }
          for (let i = 1; i < rows.length; i += 1) {
            const prevOrd = rows[i - 1].options?.order ?? 0;
            const currOrd = rows[i].options?.order ?? 0;
            ok(prevOrd <= currOrd);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Part 2: useStableKit referential stability with real React 18
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          sessionId: fc.string({ minLength: 1, maxLength: 8 }),
          extraProp: fc.integer({ min: 0, max: 100 }),
          extraOmitKey: fc.constantFrom('useTabInfo', 'customSkip'),
        }),
        fc.array(
          fc.record({
            mutateNonOmitted: fc.boolean(),
            newPlaceholder: fc.string({ minLength: 0, maxLength: 12 }),
            newBlocked: fc.boolean(),
            newDisabled: fc.boolean(),
            newSessionId: fc.string({ minLength: 1, maxLength: 8 }),
            omitKey: fc.constantFrom(...BAR_OMIT_KEYS),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        async (init, updates) => {
          const observedKits = [];
          const Harness = ({ barProps, extraOmit }) => {
            const kit = useStableKit(barProps, extraOmit);
            observedKits.push(kit);
            return React.createElement('div', { 'data-sid': String(kit.sessionId ?? '') });
          };

          const stableExtraFn = () => 'tab';
          let currentBarProps = {
            sessionId: init.sessionId,
            extraProp: init.extraProp,
            [init.extraOmitKey]: stableExtraFn,
            placeholder: 'init',
            blocked: false,
            disabled: false,
            retry: () => {},
          };
          const extraOmit = [init.extraOmitKey];

          const mounted = await renderReact(
            React.createElement(Harness, { barProps: currentBarProps, extraOmit }),
          );
          try {
            for (const step of updates) {
              const prevKit = observedKits.at(-1);
              if (step.mutateNonOmitted) {
                const nextSession = `${step.newSessionId}!${observedKits.length}`;
                currentBarProps = {
                  ...currentBarProps,
                  sessionId: nextSession,
                };
                await mounted.rerender(
                  React.createElement(Harness, { barProps: currentBarProps, extraOmit }),
                );
                const nextKit = observedKits.at(-1);
                ok(nextKit !== prevKit);
                eq(nextKit.sessionId, nextSession);
              } else {
                currentBarProps = {
                  ...currentBarProps,
                  placeholder: step.newPlaceholder,
                  blocked: step.newBlocked,
                  disabled: step.newDisabled,
                  retry: () => {},
                  [step.omitKey]: Math.random(),
                  [init.extraOmitKey]: () => 'churned',
                };
                await mounted.rerender(
                  React.createElement(Harness, { barProps: currentBarProps, extraOmit }),
                );
                const nextKit = observedKits.at(-1);
                eq(nextKit, prevKit);
                for (const k of [...BAR_OMIT_KEYS, init.extraOmitKey]) {
                  eq(k in nextKit, false);
                }
              }
            }
          } finally {
            await mounted.unmount();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('BUG-08: entryInjectCache invalidates on sessionGeneration, bypasses null tokens & bounds LRU<=16', () => {
    const { entryInjectProps, entryInjectFailed, resolveSlotInject } = domHarness.modules.slotEntry;
    const { stash } = domHarness.modules.services;

    const SESSION_POOL = Array.from({ length: 24 }, (_, i) => `s${i}`);

    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            sessionId: fc.constantFrom(...SESSION_POOL),
            tokenAction: fc.constantFrom('keep', 'bump', 'nullify'),
            shouldFail: fc.boolean(),
            method: fc.constantFrom('props', 'failed', 'resolve'),
          }),
          { minLength: 1, maxLength: 60 },
        ),
        (ops) => {
          const prevSessions = stash.sessions;
          const tokens = new Map();
          const lru = new Map(); // shadow LRU (max 16)
          let genSeq = 1;
          let injectCalls = 0;
          let nextShouldFail = false;

          stash.sessions = {
            binding: (sid) => tokens.get(sid),
            scope: () => undefined,
          };

          const entry = {
            inject: (sid) => {
              injectCalls += 1;
              if (nextShouldFail) throw new Error(`fail-${sid}`);
              return { sid, gen: tokens.get(sid)?.gen ?? null };
            },
          };

          try {
            for (const op of ops) {
              if (op.tokenAction === 'bump') {
                tokens.set(op.sessionId, { gen: ++genSeq });
              } else if (op.tokenAction === 'nullify') {
                tokens.set(op.sessionId, undefined);
              } else if (!tokens.has(op.sessionId)) {
                tokens.set(op.sessionId, { gen: ++genSeq });
              }
              nextShouldFail = op.shouldFail;

              const currentTok = tokens.get(op.sessionId) ?? null;
              const cached = lru.get(op.sessionId);
              let expectedCalls = injectCalls;
              let expectedProps;
              let expectedFailed;

              if (currentTok !== null && cached && cached.token === currentTok) {
                // Cache hit: moves to MRU without calling inject
                lru.delete(op.sessionId);
                lru.set(op.sessionId, cached);
                expectedProps = cached.props;
                expectedFailed = cached.failed;
              } else {
                expectedCalls += 1;
                if (op.shouldFail) {
                  expectedProps = null;
                  expectedFailed = true;
                } else {
                  expectedProps = { sid: op.sessionId, gen: currentTok?.gen ?? null };
                  expectedFailed = false;
                }
                if (currentTok !== null) {
                  lru.delete(op.sessionId);
                  lru.set(op.sessionId, { props: expectedProps, failed: expectedFailed, token: currentTok });
                  while (lru.size > 16) {
                    const oldest = lru.keys().next().value;
                    lru.delete(oldest);
                  }
                } else {
                  lru.delete(op.sessionId);
                }
              }

              if (op.method === 'props') {
                deq(entryInjectProps(entry, op.sessionId), expectedProps);
              } else if (op.method === 'failed') {
                eq(entryInjectFailed(entry, op.sessionId), expectedFailed);
              } else {
                const res = resolveSlotInject(entry, op.sessionId);
                deq(res?.props ?? null, expectedProps);
                eq(res?.failed ?? false, expectedFailed);
              }
              eq(injectCalls, expectedCalls);
              ok(lru.size <= 16);
            }
          } finally {
            stash.sessions = prevSessions;
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-09: entryInjectProps folds all hooks.* to use<Name> with stable memoized snapshotHookFor', async () => {
    const { entryInjectProps, snapshotHookFor, standardHookPropName } = domHarness.modules.slotEntry;
    const { stash } = domHarness.modules.services;
    const { React, act, renderReact } = domHarness;

    // Part 1: arbitrary hooks.* map folding & snapshotHookFor caching
    fc.assert(
      fc.property(
        fc.dictionary(
          fc.constantFrom('microphoneDevice', 'pluginNavigation', 'tabInfo', 'session', 'busyEnter', 'x'),
          fc.record({ valid: fc.boolean(), initial: fc.integer({ min: 0, max: 100 }) }),
          { minKeys: 1, maxKeys: 6 },
        ),
        (hookSpecs) => {
          const prevSessions = stash.sessions;
          stash.sessions = { binding: () => ({ gen: 1 }), scope: () => undefined };
          try {
            const hooks = {};
            for (const [k, spec] of Object.entries(hookSpecs)) {
              hooks[k] = spec.valid
                ? { getSnapshot: () => spec.initial, subscribe: () => () => {} }
                : { notAnObservable: true };
            }
            const entry = { inject: () => ({ hooks, extraFlag: true }) };
            const props = entryInjectProps(entry, 's1');
            ok(props !== null);
            eq(props.extraFlag, true);

            for (const [k, spec] of Object.entries(hookSpecs)) {
              const propName = standardHookPropName(k);
              eq(propName, `use${k[0].toUpperCase()}${k.slice(1)}`);
              if (spec.valid) {
                eq(typeof props[propName], 'function');
                eq(props[propName], snapshotHookFor(hooks[k]));
                eq(snapshotHookFor(hooks[k]), snapshotHookFor(hooks[k]));
              } else {
                eq(snapshotHookFor(hooks[k]), null);
                eq(propName in props, false);
              }
            }
          } finally {
            stash.sessions = prevSessions;
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Part 2: Real React 18 useSyncExternalStore memoization under eq(prev, next)
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({ a: fc.integer({ min: 0, max: 5 }), b: fc.integer({ min: 0, max: 100 }) }),
          { minLength: 1, maxLength: 10 },
        ),
        async (snapshots) => {
          let current = snapshots[0];
          const listeners = new Set();
          const source = {
            getSnapshot: () => current,
            subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
          };
          const hook = snapshotHookFor(source);
          const sel = (s) => ({ a: s.a });
          const eqFn = (x, y) => x.a === y.a;

          const seen = [];
          const Viewer = () => {
            const val = hook(sel, eqFn);
            seen.push(val);
            return React.createElement('span', null, String(val.a));
          };

          const mounted = await renderReact(React.createElement(Viewer));
          try {
            for (let i = 1; i < snapshots.length; i += 1) {
              const prevVal = seen.at(-1);
              const nextSnap = snapshots[i];
              const shouldKeepRef = prevVal.a === nextSnap.a;
              current = nextSnap;
              await act(async () => {
                for (const fn of [...listeners]) fn();
              });
              // Force a parent re-render so Viewer executes hook again even if store skipped render
              await mounted.rerender(React.createElement(Viewer));
              const latestVal = seen.at(-1);
              if (shouldKeepRef) {
                eq(latestVal, prevVal);
              } else {
                ok(latestVal !== prevVal);
                eq(latestVal.a, nextSnap.a);
              }
            }
          } finally {
            await mounted.unmount();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('BUG-10: EntryBoundary resets failed state on resetKey or entry change', async () => {
    const { EntryBoundary } = domHarness.modules.slotEntry;
    const { React, renderReact } = domHarness;

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            resetKey: fc.constantFrom('s1', 's2', 's3'),
            entryIdx: fc.constantFrom(0, 1, 2),
            shouldThrow: fc.boolean(),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        async (steps) => {
          const entryObjs = [{ id: 0 }, { id: 1 }, { id: 2 }];
          let caughtErrors = 0;

          const Child = ({ shouldThrow, tag }) => {
            if (shouldThrow) throw new Error(`boom-${tag}`);
            return React.createElement('span', { 'data-testid': 'ok' }, tag);
          };

          const makeTree = (step, idx) =>
            React.createElement(
              EntryBoundary,
              {
                resetKey: step.resetKey,
                entry: entryObjs[step.entryIdx],
                fallback: React.createElement('span', { 'data-testid': 'fallback' }, 'fallback'),
                onError: () => { caughtErrors += 1; },
              },
              React.createElement(Child, { shouldThrow: step.shouldThrow, tag: `${step.resetKey}:${step.entryIdx}:${idx}` }),
            );

          let failedModel = false;
          let lastResetKey = steps[0].resetKey;
          let lastEntry = entryObjs[steps[0].entryIdx];
          let mounted = null;
          const origConsoleError = console.error;
          const silentRender = async (fn) => {
            console.error = () => {};
            try { return await fn(); }
            finally { console.error = origConsoleError; }
          };

          try {
            for (let i = 0; i < steps.length; i += 1) {
              const step = steps[i];
              const entry = entryObjs[step.entryIdx];

              if (i > 0 && (!Object.is(step.resetKey, lastResetKey) || !Object.is(entry, lastEntry))) {
                failedModel = false;
                lastResetKey = step.resetKey;
                lastEntry = entry;
              }
              const expectError = !failedModel && step.shouldThrow;
              if (expectError) failedModel = true;

              const prevCaught = caughtErrors;
              if (i === 0) {
                mounted = await silentRender(() => renderReact(makeTree(step, i)));
              } else {
                await silentRender(() => mounted.rerender(makeTree(step, i)));
              }

              if (expectError) eq(caughtErrors, prevCaught + 1);
              else eq(caughtErrors, prevCaught);

              const hasFallback = Boolean(mounted.container.querySelector('[data-testid="fallback"]'));
              const hasOk = Boolean(mounted.container.querySelector('[data-testid="ok"]'));
              eq(hasFallback, failedModel);
              eq(hasOk, !failedModel);
            }
          } finally {
            await mounted?.unmount();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('BUG-11: submission finds non-self busyEnter source & resolves steer vs queue mode', () => {
    const { normalizeBusyEnter, resolveSubmitMode, findBusyEnterSource } = pureBundle.submission;

    // Property 1: normalizeBusyEnter & resolveSubmitMode truth table
    fc.assert(
      fc.property(
        fc.oneof(fc.constantFrom('steer', 'queue', '', 'STEER'), fc.anything()),
        fc.boolean(),
        fc.boolean(),
        (rawPref, running, steeringAvailable) => {
          const norm = normalizeBusyEnter(rawPref);
          eq(norm, rawPref === 'steer' ? 'steer' : 'queue');
          const mode = resolveSubmitMode(norm, running, steeringAvailable);
          eq(mode, running && steeringAvailable && norm === 'steer' ? 'steer' : 'queue');
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: findBusyEnterSource ignores PLUGIN_ID/throwing entries, prefers priority>=0 bar over <0, falls back to composer-enter settings
    const barEntrySpecArb = fc.record({
      kind: fc.constantFrom('null', 'self-top', 'self-opt', 'throw', 'no-hook', 'valid'),
      priority: fc.option(fc.integer({ min: -10, max: 10 }), { nil: undefined }),
    });
    const settingsEntrySpecArb = fc.record({
      id: fc.constantFrom('other', 'composer-enter'),
      valid: fc.boolean(),
      throws: fc.boolean(),
    });

    fc.assert(
      fc.property(
        fc.array(barEntrySpecArb, { minLength: 0, maxLength: 10 }),
        fc.array(settingsEntrySpecArb, { minLength: 0, maxLength: 6 }),
        (barSpecs, setSpecs) => {
          let expectedHigh = null;
          let expectedLow = null;

          const barEntries = barSpecs.map((spec, idx) => {
            if (spec.kind === 'null') return null;
            const obs = { id: `bar-${idx}`, getSnapshot: () => 'steer', subscribe: () => () => {} };
            const entry = {
              ...(spec.kind === 'self-top' ? { registrant: 'dsh-codinput' } : {}),
              options: {
                ...(spec.priority !== undefined ? { priority: spec.priority } : {}),
                ...(spec.kind === 'self-opt' ? { registrant: 'dsh-codinput' } : {}),
              },
              inject: () => {
                if (spec.kind === 'throw') throw new Error('session required');
                if (spec.kind === 'no-hook') return {};
                return { hooks: { busyEnter: obs } };
              },
            };
            if (spec.kind === 'valid') {
              if ((spec.priority ?? 0) >= 0) expectedHigh ??= obs;
              else expectedLow ??= obs;
            }
            return entry;
          });

          let expectedSettings = null;
          const settingsEntries = setSpecs.map((spec, idx) => {
            const obs = { id: `set-${idx}`, getSnapshot: () => 'queue', subscribe: () => () => {} };
            if (spec.id === 'composer-enter' && spec.valid && !spec.throws) {
              expectedSettings ??= obs;
            }
            return {
              options: { id: spec.id },
              inject: () => {
                if (spec.throws) throw new Error('settings inject error');
                return spec.valid ? { hooks: { busyEnter: obs } } : {};
              },
            };
          });

          const expected = expectedHigh ?? expectedLow ?? expectedSettings;
          eq(findBusyEnterSource(barEntries, settingsEntries), expected);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-12: userTextMarkdownRule matches user text & skips QueueDock/Goal inputs', () => {
    const { USER_TEXT_MARKDOWN_ID, userTextMarkdownRule } = pureBundle.userMsgMd;
    const rule = userTextMarkdownRule();
    eq(rule.id, USER_TEXT_MARKDOWN_ID);
    ok(rule.order < 0);

    const dirtyListArb = fc.array(
      fc.oneof(fc.string({ maxLength: 10 }), fc.constant(''), fc.constant(null), fc.constant(undefined), fc.integer()),
      { maxLength: 8 },
    );

    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 50 }),
        fc.integer({ min: 0, max: 5 }),
        fc.record({
          collapseWhitespace: fc.oneof(fc.boolean(), fc.constant(undefined)),
          trimWhitespace: fc.oneof(fc.boolean(), fc.constant(undefined)),
          commands: fc.oneof(fc.constant(undefined), fc.constant([]), fc.constant([{ name: 'goal' }])),
          sessionLabels: fc.oneof(fc.constant(undefined), dirtyListArb),
          skillNames: fc.oneof(fc.constant(undefined), dirtyListArb),
        }),
        (text, from, facts) => {
          const ctx = { read: (k) => facts[k] };
          const res = rule.match(text, from, ctx);
          const shouldSkip =
            from > 0 ||
            text.length === 0 ||
            Boolean(facts.collapseWhitespace) ||
            Boolean(facts.trimWhitespace) ||
            facts.commands !== undefined;

          if (shouldSkip) {
            eq(res, undefined);
          } else {
            ok(res !== undefined);
            eq(res.id, USER_TEXT_MARKDOWN_ID);
            eq(res.start, 0);
            eq(res.end, text.length);

            const expLabels = Array.isArray(facts.sessionLabels)
              ? facts.sessionLabels.filter((x) => typeof x === 'string' && x !== '')
              : [];
            const expSkills = Array.isArray(facts.skillNames)
              ? facts.skillNames.filter((x) => typeof x === 'string' && x !== '')
              : [];

            deq(res.data, {
              ...(expLabels.length ? { sessionLabels: expLabels } : {}),
              ...(expSkills.length ? { skillNames: expSkills } : {}),
            });
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-13: sideinput owner election & barinject identity-guarded cleanup', () => {
    const sideinput = pureBundle.sideinput;
    const barinject = pureBundle.barinject;
    const SIDS = ['s1', 's2', 's3'];

    const expectModelInvariants = (model) => {
      for (const sid of SIDS) {
        const active = model.claims.filter((c) => !c.released && c.sessionId === sid);
        if (active.length === 0) {
          eq(sideinput.isSidebarInputCarried(sid), false);
          eq(sideinput.sidebarCarryState(sid), undefined);
        } else {
          eq(sideinput.isSidebarInputCarried(sid), true);
          const firstVisible = active.find((c) => c.visible);
          const expectedOwner = (firstVisible ?? active[0]).token;
          const expectedVisible = Boolean(firstVisible);
          const expectedExpanded = active.some((c) => c.expanded);
          deq(sideinput.sidebarCarryState(sid), {
            visible: expectedVisible,
            expanded: expectedExpanded,
            owner: expectedOwner,
          });
          // Strictly at most 1 owner among all created tokens for sid
          const owners = model.claims.filter(
            (c) => c.sessionId === sid && sideinput.isSidebarCarryOwner(sid, c.token),
          );
          eq(owners.length, 1);
          eq(owners[0].token, expectedOwner);
        }
      }
      for (const sid of [...SIDS, undefined]) {
        eq(barinject.getBarInjected(sid), model.barFaces.get(sid));
      }
    };

    const cmdArb = fc.commands(
      [
        // ClaimCmd
        fc.record({
          sid: fc.constantFrom(...SIDS),
          visible: fc.boolean(),
          expanded: fc.boolean(),
        }).map((spec) => ({
          check: () => true,
          run(model) {
            const handle = sideinput.claimSidebarInput(spec.sid, {
              visible: spec.visible,
              expanded: spec.expanded,
            });
            model.claims.push({
              handle,
              token: handle.token,
              sessionId: spec.sid,
              visible: spec.visible,
              expanded: spec.expanded,
              released: false,
            });
            expectModelInvariants(model);
          },
          toString: () => `Claim(${spec.sid},${spec.visible},${spec.expanded})`,
        })),
        // SetClaimCmd
        fc.record({
          idx: fc.nat(20),
          visible: fc.boolean(),
          expanded: fc.boolean(),
        }).map((spec) => ({
          check: (model) => model.claims.length > 0,
          run(model) {
            const target = model.claims[spec.idx % model.claims.length];
            target.handle.set({ visible: spec.visible, expanded: spec.expanded });
            if (!target.released) {
              target.visible = spec.visible;
              target.expanded = spec.expanded;
            }
            expectModelInvariants(model);
          },
          toString: () => `SetClaim(${spec.idx},${spec.visible},${spec.expanded})`,
        })),
        // ReleaseClaimCmd (including double-release idempotency)
        fc.record({
          idx: fc.nat(20),
          doubleRelease: fc.boolean(),
        }).map((spec) => ({
          check: (model) => model.claims.length > 0,
          run(model) {
            const target = model.claims[spec.idx % model.claims.length];
            target.handle.release();
            if (spec.doubleRelease) target.handle.release();
            target.released = true;
            expectModelInvariants(model);
          },
          toString: () => `ReleaseClaim(${spec.idx},double=${spec.doubleRelease})`,
        })),
        // SetBarInjectedCmd
        fc.record({
          sid: fc.constantFrom(...SIDS, undefined),
          occurrence: fc.constantFrom('main', 'embedded'),
          disabled: fc.boolean(),
        }).map((spec) => ({
          check: () => true,
          run(model) {
            const face = { occurrence: spec.occurrence, disabled: spec.disabled };
            barinject.setBarInjected(spec.sid, face);
            model.barFaces.set(spec.sid, face);
            model.faceHistory.push({ sid: spec.sid, face });
            expectModelInvariants(model);
          },
          toString: () => `SetBar(${String(spec.sid)},${spec.occurrence})`,
        })),
        // ClearBarInjectedCmd (identity-guarded, including stale faces)
        fc.record({
          idx: fc.nat(20),
          sidOverride: fc.constantFrom(...SIDS, undefined),
          useOverrideSid: fc.boolean(),
        }).map((spec) => ({
          check: (model) => model.faceHistory.length > 0,
          run(model) {
            const picked = model.faceHistory[spec.idx % model.faceHistory.length];
            const sid = spec.useOverrideSid ? spec.sidOverride : picked.sid;
            barinject.clearBarInjected(sid, picked.face);
            if (model.barFaces.get(sid) === picked.face) {
              model.barFaces.delete(sid);
            }
            expectModelInvariants(model);
          },
          toString: () => `ClearBar(${spec.idx})`,
        })),
      ],
      { maxCommands: 35 },
    );

    fc.assert(
      fc.property(cmdArb, (cmds) => {
        sideinput.clearSidebarInput();
        barinject.clearBarInjectedAll();
        try {
          const model = { claims: [], barFaces: new Map(), faceHistory: [] };
          fc.modelRun(() => ({ model, real: {} }), cmds);
        } finally {
          sideinput.clearSidebarInput();
          barinject.clearBarInjectedAll();
        }
      }),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-14: /codinput command strips leading token preserving draft, orders empty-query candidates & restores patch', async () => {
    const { command, services, prefs, sideinput, diag } = pureBundle;

    const makeCasedTokenArb = fc.array(fc.boolean(), { minLength: 9, maxLength: 9 }).map((bits) =>
      [...'/codinput'].map((ch, i) => (bits[i] ? ch.toUpperCase() : ch)).join(''),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.record({
          prefixWs: fc.constantFrom('', ' ', '  \t '),
          token: makeCasedTokenArb,
          sepWs: fc.constantFrom('', ' ', '  \n '),
          rest: fc.string({ minLength: 0, maxLength: 30 }),
          nonMatchingKind: fc.constantFrom('suffix', 'mid', 'plain'),
          candidates: fc.shuffledSubarray(
            [
              { name: 'goal', section: 'add' },
              { name: 'plan', section: 'add' },
              { name: 'file', section: 'other' },
              { name: 'alpha', section: 'plugin' },
              { name: 'codinput', section: 'plugin' },
              { name: 'zeta', section: 'plugin' },
            ],
            { minLength: 6, maxLength: 6 },
          ).map((list) => {
            // Host keeps plugin items sorted alphabetically relative to each other before patch
            const pluginSorted = ['alpha', 'zeta'];
            let pi = 0;
            return list.map((item) =>
              item.section === 'plugin' && item.name !== 'codinput'
                ? { name: pluginSorted[pi++], section: 'plugin' }
                : item,
            );
          }),
          hadOwnCandidates: fc.boolean(),
          initialEnabled: fc.boolean(),
        }),
        async (spec) => {
          domHarness.window.localStorage.clear();
          prefs.resetPrefsCache();
          prefs.savePrefs({ enabled: spec.initialEnabled });
          sideinput.clearSidebarInput();

          const prevSessions = services.stash.sessions;
          const prevConv = services.stash.conversation;
          const prevSessId = diag.diagWindow().__dshCodinputSessionId;

          let registeredContrib = null;
          let unregisterCalls = 0;
          const effects = [];
          const drafts = new Map();
          const setDraftCalls = [];

          const addDraftSession = (sid, initialDraft) => {
            drafts.set(sid, initialDraft);
          };

          services.stash.sessions = { scope: (sid) => ({ sid }) };
          services.stash.conversation = {
            input: {
              for: (actx) => ({
                state: { getSnapshot: () => ({ draft: drafts.get(actx.sid) ?? '' }) },
                setDraft: (next) => {
                  setDraftCalls.push([actx.sid, next]);
                  drafts.set(actx.sid, next);
                },
              }),
            },
          };

          const baseProto = {
            candidates: async (_s, _req) => spec.candidates.map((x) => ({ ...x })),
          };
          const commandUi = spec.hadOwnCandidates
            ? {
                register: (contrib) => { registeredContrib = contrib; return () => { unregisterCalls += 1; }; },
                candidates: baseProto.candidates,
              }
            : Object.assign(Object.create(baseProto), {
                register: (contrib) => { registeredContrib = contrib; return () => { unregisterCalls += 1; }; },
              });
          const originalCandidates = baseProto.candidates;

          const mockCtx = {
            inject: (deps, fn) => {
              if (deps.includes('commandUi')) fn({ commandUi });
            },
            effect: (fn) => {
              const disposer = fn();
              if (typeof disposer === 'function') effects.push(disposer);
            },
          };

          try {
            command.registerCodinputCommand(mockCtx);
            ok(registeredContrib !== null);
            eq(registeredContrib.name, 'codinput');
            ok(commandUi.candidates !== originalCandidates);

            // Empty-query ordering: 'file' moved to start of 'add' section, 'codinput' alphabetically in 'plugin' section
            const emptyRows = await commandUi.candidates(null, { query: '' });
            const firstAddIdx = emptyRows.findIndex((r) => r.section === 'add' || r.name === 'file');
            eq(emptyRows[firstAddIdx].name, 'file');
            const pluginNames = emptyRows.filter((r) => r.section === 'plugin').map((r) => r.name);
            deq(pluginNames, ['alpha', 'codinput', 'zeta']);

            // Non-empty query leaves candidates untouched
            const filteredRows = await commandUi.candidates(null, { query: 'co' });
            deq(filteredRows, spec.candidates);

            // Execute /codinput on matching draft vs non-matching draft
            const matchingDraft = `${spec.prefixWs}${spec.token}${spec.sepWs}${spec.rest}`;
            const expectedAfterStrip =
              spec.sepWs === '' && spec.rest !== '' && !/^\s/.test(spec.rest)
                ? matchingDraft // e.g. /codinputX -> untouched
                : spec.rest.replace(/^\s+/, '');

            addDraftSession('s-match', matchingDraft);
            registeredContrib.ui.run({ sessionId: 's-match' });
            eq(drafts.get('s-match'), expectedAfterStrip);
            eq(prefs.loadPrefs().enabled, !spec.initialEnabled);

            const nonMatchDraft =
              spec.nonMatchingKind === 'suffix'
                ? `${spec.prefixWs}${spec.token}2 ${spec.rest}`
                : spec.nonMatchingKind === 'mid'
                  ? `prefix ${spec.token} ${spec.rest}`
                  : `plain ${spec.rest}`;
            addDraftSession('s-nomatch', nonMatchDraft);
            const prevCount = setDraftCalls.length;
            registeredContrib.ui.run({ sessionId: 's-nomatch' });
            eq(setDraftCalls.length, prevCount);
            eq(drafts.get('s-nomatch'), nonMatchDraft);

            // Disposing effects restores commandUi.candidates and unregisters contribution
            for (const off of effects) off();
            eq(unregisterCalls, 1);
            eq(commandUi.candidates, originalCandidates);
            eq(Object.prototype.hasOwnProperty.call(commandUi, 'candidates'), spec.hadOwnCandidates);
          } finally {
            for (const off of effects) {
              try { off(); } catch { /* ignore */ }
            }
            services.stash.sessions = prevSessions;
            services.stash.conversation = prevConv;
            diag.diagWindow().__dshCodinputSessionId = prevSessId;
            sideinput.clearSidebarInput();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-15: i18n ZH/EN parity, interpolation, bindForeign non-null caching & installI18n cleanup', () => {
    const { ZH, EN, installI18n, subscribeI18n, bindForeign, t } = pureBundle.i18n;

    // 1. ZH/EN key parity & non-empty strings
    const zhKeys = Object.keys(ZH);
    const enKeys = Object.keys(EN);
    deq(zhKeys, enKeys);
    ok(zhKeys.length > 0);
    for (const k of zhKeys) {
      ok(typeof ZH[k] === 'string' && ZH[k].length > 0);
      ok(typeof EN[k] === 'string' && EN[k].length > 0);
    }

    // 2. Parameter interpolation with arbitrary values (including 0, '')
    fc.assert(
      fc.property(
        fc.constantFrom(...zhKeys),
        fc.dictionary(
          fc.constantFrom('name', 'percent', 'reason', 'labels', 'm', 'd', 'y'),
          fc.oneof(fc.string({ maxLength: 20 }), fc.integer({ min: 0, max: 999 })),
        ),
        (key, params) => {
          const out = t(key, params);
          eq(typeof out, 'string');
          ok(out.length > 0);
          for (const [pk, pv] of Object.entries(params)) {
            if (ZH[key].includes(`{${pk}}`) && EN[key].includes(`{${pk}}`)) {
              ok(out.includes(String(pv)));
            }
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // 3. bindForeign non-null caching + installI18n locale updates & out-of-order cleanup
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            activeLocale: fc.constantFrom('zh', 'en', 'zh-CN', 'en-US'),
            foreignReady: fc.boolean(),
            outOfOrderCleanup: fc.boolean(),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        (steps) => {
          let emits = 0;
          const unsub = subscribeI18n(() => { emits += 1; });
          const cleanups = [];
          try {
            for (const step of steps) {
              let locale = step.activeLocale;
              let subFn = null;
              let unsubCalls = 0;
              let regDisposes = 0;
              let ready = step.foreignReady;
              let bindCalls = 0;

              const host = {
                register: () => () => { regDisposes += 1; },
                bind: (ns) => {
                  if (ns === 'dsh-codinput') return (k) => k;
                  bindCalls += 1;
                  return ready ? (k) => `${ns}:${k}` : null;
                },
                getSnapshot: () => ({ active: locale }),
                subscribe: (fn) => { subFn = fn; return () => { unsubCalls += 1; }; },
              };

              const prevClean = cleanups.at(-1);
              const off = installI18n(host);
              ok(typeof off === 'function');
              cleanups.push({ off, getRegDisposes: () => regDisposes, getUnsubCalls: () => unsubCalls });

              // Calling stale previous cleanup must NOT tear down the newly installed host
              if (step.outOfOrderCleanup && prevClean) {
                prevClean.off();
              }

              // Same-locale notification must NOT emit
              const emitsBeforeSame = emits;
              subFn?.();
              eq(emits, emitsBeforeSame);

              // Changed-locale notification MUST emit
              const nextLoc = locale.startsWith('zh') ? 'en' : 'zh';
              locale = nextLoc;
              subFn?.();
              eq(emits, emitsBeforeSame + 1);

              // bindForeign retries when previously null, and caches once non-null
              const firstBind = bindForeign('late-ns');
              if (!step.foreignReady) {
                eq(firstBind, null);
                ready = true;
                const secondBind = bindForeign('late-ns');
                eq(typeof secondBind, 'function');
                const callsAfterSecond = bindCalls;
                eq(bindForeign('late-ns'), secondBind);
                eq(bindCalls, callsAfterSecond);
              } else {
                eq(typeof firstBind, 'function');
                const callsAfterFirst = bindCalls;
                eq(bindForeign('late-ns'), firstBind);
                eq(bindCalls, callsAfterFirst);
              }
            }

            const last = cleanups.at(-1);
            last?.off();
            if (last) {
              eq(last.getRegDisposes(), 2);
              eq(last.getUnsubCalls(), 1);
            }
            // After cleanup, hostFace is reset so bindForeign returns null
            eq(bindForeign('late-ns'), null);
          } finally {
            for (const c of cleanups) {
              try { c.off(); } catch { /* ignore */ }
            }
            unsub();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });
});
