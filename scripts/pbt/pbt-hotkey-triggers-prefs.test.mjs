/** Property-based tests for Group A: Hotkeys, Trigger Arbitration & Preferences (BUG-01..BUG-05). */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { compileClientModule, fc, installMockStorageWindow, PBT_RUNS } from './harness.mjs';

const { equal: eq, deepEqual: deq, ok } = assert;

const MODIFIER_NAMES = ['ctrl', 'alt', 'shift', 'meta'];
const CANONICAL_PRETTY = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Cmd',
  mod: 'Ctrl/Cmd',
  enter: 'Enter',
  tab: 'Tab',
  space: 'Space',
  escape: 'Esc',
  backspace: 'Backspace',
  delete: 'Delete',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  plus: '+',
};
const IGNORED_KEYS = [
  'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS', 'CapsLock', 'Dead', 'Process', 'Unidentified',
];

const singleCharKeyArb = fc.string({ minLength: 1, maxLength: 1 }).filter(
  (ch) => /[^\s+]/.test(ch) && ch !== '\r' && ch !== '\n',
);
const namedKeyArb = fc.oneof(
  fc.constantFrom(
    'enter', 'tab', 'space', 'escape', 'backspace', 'delete',
    'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'plus', 'f1', 'f12', 'pageup', 'home',
  ),
  fc.stringMatching(/^[a-z][a-z0-9]{1,31}$/).filter((k) => !MODIFIER_NAMES.includes(k) && k !== 'mod'),
);
const validKeyTokenArb = fc.oneof(singleCharKeyArb, namedKeyArb, fc.constant('plus'));

const modifierSubsetArb = fc.oneof(
  fc.subarray(MODIFIER_NAMES),
  fc.subarray(['alt', 'shift']).map((rest) => ['mod', ...rest]),
).chain((mods) => fc.shuffledSubarray(mods, { minLength: mods.length, maxLength: mods.length }));

function varyCaseArb(str) {
  return fc.array(fc.boolean(), { minLength: str.length, maxLength: str.length }).map((bits) =>
    [...str].map((ch, i) => (bits[i] ? ch.toUpperCase() : ch.toLowerCase())).join(''),
  );
}

const validComboSpecArb = fc.record({
  mods: modifierSubsetArb,
  key: validKeyTokenArb,
}).chain(({ mods, key }) =>
  fc.tuple(
    fc.tuple(...mods.map((m) => varyCaseArb(m))),
    varyCaseArb(key),
  ).map(([casedMods, casedKey]) => ({
    mods,
    key,
    combo: [...casedMods, casedKey].join('+'),
  })),
).filter(({ combo }) => combo.length <= 64);

const validComboArb = validComboSpecArb.map((s) => s.combo);

const hyphenLegacyComboArb = fc.record({
  mods: modifierSubsetArb.filter((m) => m.length >= 1),
  key: fc.oneof(
    fc.constantFrom('enter', 'tab', 'space', 'escape', 'k', 'x', 'arrowup', 'plus', 'f12'),
    fc.stringMatching(/^[a-z][a-z0-9]{0,12}$/).filter((k) => !MODIFIER_NAMES.includes(k) && k !== 'mod'),
  ),
  padLeft: fc.constantFrom('', ' ', '  '),
  padRight: fc.constantFrom('', ' ', '  '),
}).chain(({ mods, key, padLeft, padRight }) =>
  fc.tuple(
    fc.tuple(...mods.map((m) => varyCaseArb(m))),
    varyCaseArb(key),
  ).map(([casedMods, casedKey]) => ({
    hyphenated: `${padLeft}${[...casedMods, casedKey].join('-')}${padRight}`,
    plusForm: [...casedMods, casedKey].join('+'),
  })),
).filter(({ plusForm }) => plusForm.length <= 64);

describe('Group A: Hotkeys, Trigger Arbitration & Preferences (BUG-01..BUG-05)', () => {
  let storageEnv;
  let hotkey;
  let prefs;
  let triggers;
  let fonts;

  before(async () => {
    storageEnv = installMockStorageWindow();
    const bundle = await compileClientModule({
      hotkey: 'hotkey.ts',
      prefs: 'prefs.ts',
      triggers: 'triggers.ts',
      fonts: 'fonts.ts',
    });
    hotkey = bundle.hotkey;
    prefs = bundle.prefs;
    triggers = bundle.triggers;
    fonts = bundle.fonts;
  });

  after(() => {
    prefs?.installPrefsSync?.()();
    storageEnv?.restore();
  });

  beforeEach(() => {
    storageEnv.storage.clear();
    storageEnv.setThrowOnSet(false);
    prefs.resetPrefsCache();
  });

  it('BUG-01: hotkey normalization, legacy hyphen repair & case-insensitive formatting', () => {
    // Property 1: valid combos normalize idempotently to canonical lowercase +-order & case-insensitive formatCombo
    fc.assert(
      fc.property(validComboSpecArb, ({ combo, key }) => {
        eq(hotkey.isValidHotkey(combo), true);
        const norm = hotkey.normalizeHotkey(combo);
        eq(hotkey.isValidHotkey(norm), true);
        eq(hotkey.normalizeHotkey(norm), norm);
        eq(norm, norm.toLowerCase());

        // Modifier canonical order check
        const tokens = norm.split('+');
        const modOrder = ['ctrl', 'alt', 'shift', 'meta', 'mod'];
        const modPositions = tokens.slice(0, -1).map((t) => modOrder.indexOf(t));
        ok(modPositions.every((idx) => idx !== -1));
        for (let i = 1; i < modPositions.length; i += 1) {
          ok(modPositions[i - 1] < modPositions[i]);
        }
        eq(tokens.at(-1), key.toLowerCase());

        // formatCombo is case-insensitive and maps special tokens accurately
        const upperFmt = hotkey.formatCombo(combo.toUpperCase());
        const lowerFmt = hotkey.formatCombo(combo.toLowerCase());
        eq(hotkey.formatCombo(combo), lowerFmt);
        eq(upperFmt, lowerFmt);

        const expectedPretty = combo.split('+').filter(Boolean).map((raw) => {
          const tok = raw.toLowerCase();
          return CANONICAL_PRETTY[tok] ?? (tok.length === 1 ? tok.toUpperCase() : tok[0].toUpperCase() + tok.slice(1));
        }).join(' + ');
        eq(lowerFmt, expectedPretty);
      }),
      { numRuns: PBT_RUNS },
    );

    // Property 2: literal '+' is rejected by isValidHotkey, whereas 'plus' is accepted & formats as '+'
    fc.assert(
      fc.property(modifierSubsetArb, (mods) => {
        const literal = [...mods, '+'].join('+');
        eq(hotkey.isValidHotkey(literal), false);
        const canonical = [...mods, 'plus'].join('+');
        eq(hotkey.isValidHotkey(canonical), true);
        ok(hotkey.formatCombo(canonical).endsWith('+'));
      }),
      { numRuns: PBT_RUNS },
    );

    // Property 3: legacy hyphenated combos repair cleanly inside normalizePrefs
    fc.assert(
      fc.property(hyphenLegacyComboArb, ({ hyphenated, plusForm }) => {
        const expected = hotkey.normalizeHotkey(plusForm);
        const safeLineBreak = hotkey.hotkeysConflict(expected, 'f12') ? 'f11' : 'f12';
        const out = prefs.normalizePrefs({ sendHotkey: hyphenated, lineBreakHotkey: safeLineBreak });
        eq(out.sendHotkey, expected);
        eq(out.lineBreakHotkey, safeLineBreak);
      }),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-02: one-time v2->v3 prefs migration strips legacy keys & preserves user hotkeys', () => {
    const V3_KEY = 'dsh-codinput.prefs.v3';
    const V2_KEY = 'dsh-codinput.prefs.v2';
    const LEGACY_FIELDS = ['sendKey', 'lineBreakKey', 'floating'];

    const nonConflictingHotkeysArb = fc.tuple(validComboArb, validComboArb).filter(
      ([a, b]) => !hotkey.hotkeysConflict(a, b),
    );

    // Property 1: v2 migration strips legacy keys, removes LEGACY_KEY, and preserves valid user hotkeys/mode
    fc.assert(
      fc.property(
        fc.record({
          sendKey: fc.option(fc.constantFrom('enter', 'mod-enter', 'mod+enter', 'ctrl-enter', 'ctrl+enter', 'custom'), { nil: undefined }),
          lineBreakKey: fc.option(fc.constantFrom('enter', 'shift-enter', 'mod+enter'), { nil: undefined }),
          floating: fc.option(fc.boolean(), { nil: undefined }),
          hasValidHotkeys: fc.boolean(),
          hotkeys: nonConflictingHotkeysArb,
          mode: fc.option(fc.constantFrom('normal', 'float', 'side', 'bogus'), { nil: undefined }),
          junk: fc.dictionary(fc.constantFrom('fontLigatures', 'unknownJunk', 'legacyExtra'), fc.jsonValue()),
        }),
        fc.constantFrom('v2-only', 'v3-with-legacy'),
        (spec, scenario) => {
          storageEnv.storage.clear();
          prefs.resetPrefsCache();

          const payload = { ...spec.junk };
          if (spec.sendKey !== undefined) payload.sendKey = spec.sendKey;
          if (spec.lineBreakKey !== undefined) payload.lineBreakKey = spec.lineBreakKey;
          if (spec.floating !== undefined) payload.floating = spec.floating;
          if (spec.mode !== undefined) payload.mode = spec.mode;

          let expectedSend;
          let expectedBreak;
          if (spec.hasValidHotkeys) {
            payload.sendHotkey = spec.hotkeys[0];
            payload.lineBreakHotkey = spec.hotkeys[1];
            expectedSend = hotkey.normalizeHotkey(spec.hotkeys[0]);
            expectedBreak = hotkey.normalizeHotkey(spec.hotkeys[1]);
          } else {
            payload.sendHotkey = 'bad+';
            payload.lineBreakHotkey = 'shift+enter';
            const legacySend = typeof spec.sendKey === 'string' ? spec.sendKey.trim().toLowerCase() : '';
            if (legacySend === 'enter') {
              expectedSend = 'enter';
              expectedBreak = 'shift+enter';
            } else if (['mod-enter', 'mod+enter', 'ctrl-enter', 'ctrl+enter'].includes(legacySend)) {
              expectedSend = 'mod+enter';
              expectedBreak = 'enter';
            } else {
              expectedSend = prefs.DEFAULT_PREFS.sendHotkey;
              expectedBreak = 'shift+enter';
              if (hotkey.hotkeysConflict(expectedSend, expectedBreak)) {
                expectedSend = prefs.DEFAULT_PREFS.sendHotkey;
                expectedBreak = prefs.DEFAULT_PREFS.lineBreakHotkey;
              }
            }
          }

          const hasLegacyProp = LEGACY_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(payload, k));
          let expectedMode = spec.mode === 'float' || spec.mode === 'normal' ? spec.mode : 'normal';
          if (hasLegacyProp && spec.mode !== 'float' && spec.mode !== 'normal' && spec.floating === true) {
            expectedMode = 'float';
          }

          storageEnv.storage.set(scenario === 'v2-only' ? V2_KEY : V3_KEY, JSON.stringify(payload));
          prefs.resetPrefsCache();

          const loaded1 = prefs.loadPrefs();
          eq(loaded1.sendHotkey, expectedSend);
          eq(loaded1.lineBreakHotkey, expectedBreak);
          eq(loaded1.mode, expectedMode);

          if (scenario === 'v2-only') {
            eq(storageEnv.storage.has(V2_KEY), false);
          }
          const persisted = JSON.parse(storageEnv.storage.get(V3_KEY));
          for (const dead of [...LEGACY_FIELDS, 'fontLigatures', 'unknownJunk', 'legacyExtra']) {
            eq(Object.prototype.hasOwnProperty.call(persisted, dead), false);
          }

          // Repeated loadPrefs / resetPrefsCache cycles never re-apply legacy values or drift
          prefs.resetPrefsCache();
          const loaded2 = prefs.loadPrefs();
          deq(loaded2, loaded1);
          eq(prefs.loadPrefs(), loaded2);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-03: normalizePrefs & savePrefs survive arbitrary/corrupt inputs, clamp bounds (BODY_HEIGHT_MIN=30) & QuotaExceededError', () => {
    eq(prefs.BODY_HEIGHT_MIN, 30);

    // Property 1: arbitrary unknown input never throws and always satisfies all invariants
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const p = prefs.normalizePrefs(raw);
        eq(typeof p.enabled, 'boolean');
        eq(typeof p.userMarkdown, 'boolean');
        eq(typeof p.lineNumbers, 'boolean');
        eq(typeof p.previewMono, 'boolean');
        eq(typeof p.userMessageMono, 'boolean');
        eq(typeof p.ligatures, 'boolean');
        eq(typeof p.float3d, 'boolean');
        eq(typeof p.defaultEdit, 'boolean');
        eq(typeof p.defaultPreview, 'boolean');
        ok(p.defaultEdit || p.defaultPreview, 'at least one of defaultEdit/defaultPreview must be true');
        ok(p.mode === 'normal' || p.mode === 'float');
        ok(hotkey.isValidHotkey(p.sendHotkey));
        ok(hotkey.isValidHotkey(p.lineBreakHotkey));
        eq(hotkey.hotkeysConflict(p.sendHotkey, p.lineBreakHotkey), false);
        ok(Number.isInteger(p.fontSize) && p.fontSize >= prefs.FONT_SIZE_MIN && p.fontSize <= prefs.FONT_SIZE_MAX);
        ok(p.fontFamily.length >= 1 && p.fontFamily.length <= fonts.FONT_FAMILY_MAX);
        eq(/[;{}<>\r\n\0]/.test(p.fontFamily), false);
        if (p.composerBodyHeight !== null) {
          ok(Number.isInteger(p.composerBodyHeight) && p.composerBodyHeight >= 30 && p.composerBodyHeight <= 4000);
        }
        if (p.floatX !== null) ok(Number.isInteger(p.floatX) && p.floatX >= 0 && p.floatX <= 100000);
        if (p.floatY !== null) ok(Number.isInteger(p.floatY) && p.floatY >= 0 && p.floatY <= 100000);
        if (p.floatW !== null) ok(Number.isInteger(p.floatW) && p.floatW >= 360 && p.floatW <= 10000);
        if (p.floatH !== null) ok(Number.isInteger(p.floatH) && p.floatH >= 140 && p.floatH <= 10000);
      }),
      { numRuns: PBT_RUNS },
    );

    // Property 2: targeted boundary clamping & injection sanitization
    fc.assert(
      fc.property(
        fc.record({
          composerBodyHeight: fc.oneof(fc.double(), fc.integer({ min: -50, max: 5000 }), fc.constant(null)),
          fontSize: fc.oneof(fc.double(), fc.integer({ min: -10, max: 100 })),
          fontFamily: fc.string({ minLength: 0, maxLength: 320 }),
          defaultEdit: fc.boolean(),
          defaultPreview: fc.boolean(),
          mode: fc.oneof(fc.constantFrom('normal', 'float', 'side'), fc.string()),
          float3d: fc.oneof(fc.boolean(), fc.string(), fc.integer()),
        }),
        (input) => {
          const out = prefs.normalizePrefs(input);
          if (typeof input.composerBodyHeight === 'number' && Number.isFinite(input.composerBodyHeight)) {
            const rounded = Math.round(input.composerBodyHeight);
            if (rounded <= 0) eq(out.composerBodyHeight, null);
            else eq(out.composerBodyHeight, Math.min(4000, Math.max(30, rounded)));
          } else {
            eq(out.composerBodyHeight, null);
          }

          if (typeof input.fontSize === 'number' && Number.isFinite(input.fontSize)) {
            eq(out.fontSize, Math.min(24, Math.max(11, Math.round(input.fontSize))));
          } else {
            eq(out.fontSize, prefs.DEFAULT_PREFS.fontSize);
          }

          if (!input.defaultEdit && !input.defaultPreview) {
            eq(out.defaultEdit, prefs.DEFAULT_PREFS.defaultEdit);
            eq(out.defaultPreview, prefs.DEFAULT_PREFS.defaultPreview);
          } else {
            eq(out.defaultEdit, input.defaultEdit);
            eq(out.defaultPreview, input.defaultPreview);
          }

          eq(out.mode, input.mode === 'float' ? 'float' : 'normal');
          eq(out.float3d, typeof input.float3d === 'boolean' ? input.float3d : false);
          eq(/[;{}<>\r\n\0]/.test(out.fontFamily), false);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 3: savePrefs survives QuotaExceededError, keeps loadPrefs() reference stable & reacts to storage events
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            throwOnSet: fc.boolean(),
            lineNumbers: fc.boolean(),
            float3d: fc.boolean(),
            fontSize: fc.integer({ min: 5, max: 35 }),
            externalStorageMode: fc.option(fc.constantFrom('normal', 'float'), { nil: null }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        (steps) => {
          storageEnv.storage.clear();
          storageEnv.setThrowOnSet(false);
          prefs.resetPrefsCache();
          let listenerCalls = 0;
          const unsub = prefs.subscribePrefs(() => { listenerCalls += 1; });

          try {
            for (const step of steps) {
              storageEnv.setThrowOnSet(step.throwOnSet);
              const beforeCalls = listenerCalls;
              const saved = prefs.savePrefs({
                lineNumbers: step.lineNumbers,
                float3d: step.float3d,
                fontSize: step.fontSize,
              });
              eq(saved.lineNumbers, step.lineNumbers);
              eq(saved.float3d, step.float3d);
              eq(saved.fontSize, Math.min(24, Math.max(11, step.fontSize)));
              eq(listenerCalls, beforeCalls + 1);
              eq(prefs.loadPrefs(), saved);
              eq(prefs.loadPrefs() === prefs.loadPrefs(), true);

              if (step.externalStorageMode !== null) {
                storageEnv.setThrowOnSet(false);
                const nextJson = JSON.stringify({ ...saved, mode: step.externalStorageMode });
                storageEnv.storage.set('dsh-codinput.prefs.v3', nextJson);
                storageEnv.dispatchStorageEvent('dsh-codinput.prefs.v3', nextJson);
                eq(prefs.loadPrefs().mode, step.externalStorageMode);
              }
            }
          } finally {
            unsub();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-04: hotkeysConflict mod/ctrl/meta symmetry, Ctrl++ & ignored IME/dead keys', () => {
    const parseForWitness = (combo) => {
      const toks = new Set(combo.toLowerCase().split('+').filter(Boolean));
      const mods = new Set([...MODIFIER_NAMES, 'mod']);
      return {
        ctrl: toks.has('ctrl'),
        alt: toks.has('alt'),
        shift: toks.has('shift'),
        meta: toks.has('meta'),
        mod: toks.has('mod'),
        key: [...toks].filter((t) => !mods.has(t)).join('+'),
      };
    };
    const keyNameToEventKey = (k) => (k === 'space' ? ' ' : k === 'plus' ? '+' : k);

    // Property 1: bidirectional iff equivalence & symmetry on correlated shared-key pairs (including mod vs ctrl/meta)
    const buildWitness = (pa, pb) => {
      if (pa.key !== pb.key || pa.alt !== pb.alt || pa.shift !== pb.shift) return null;
      let ctrlKey = false;
      let metaKey = false;
      if (pa.mod && pb.mod) {
        ctrlKey = true;
      } else if (pa.mod) {
        if (!pb.ctrl && !pb.meta) return null;
        ctrlKey = pb.ctrl;
        metaKey = pb.meta;
      } else if (pb.mod) {
        if (!pa.ctrl && !pa.meta) return null;
        ctrlKey = pa.ctrl;
        metaKey = pa.meta;
      } else {
        if (pa.ctrl !== pb.ctrl || pa.meta !== pb.meta) return null;
        ctrlKey = pa.ctrl;
        metaKey = pa.meta;
      }
      return {
        key: keyNameToEventKey(pa.key),
        ctrlKey,
        altKey: pa.alt,
        shiftKey: pa.shift,
        metaKey,
      };
    };

    fc.assert(
      fc.property(
        validKeyTokenArb,
        modifierSubsetArb,
        modifierSubsetArb,
        (sharedKey, modsA, modsB) => {
          const a = [...modsA, sharedKey].join('+');
          const b = [...modsB, sharedKey].join('+');
          if (!hotkey.isValidHotkey(a) || !hotkey.isValidHotkey(b)) return;
          const pa = parseForWitness(a);
          const pb = parseForWitness(b);
          const witness = buildWitness(pa, pb);
          const expected = witness !== null;
          eq(hotkey.hotkeysConflict(a, b), expected);
          eq(hotkey.hotkeysConflict(b, a), expected);
          if (witness) {
            eq(hotkey.matchEvent(a, witness), true);
            eq(hotkey.matchEvent(b, witness), true);
          } else {
            for (const c of [false, true]) {
              for (const m of [false, true]) {
                const probe = { key: keyNameToEventKey(pa.key), ctrlKey: c, altKey: pa.alt, shiftKey: pa.shift, metaKey: m };
                eq(hotkey.matchEvent(a, probe) && hotkey.matchEvent(b, probe), false);
              }
            }
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 1b: targeted mod vs ctrl/meta/ctrl+meta correlated conflict check
    fc.assert(
      fc.property(
        validKeyTokenArb,
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom('ctrl', 'meta', 'ctrl+meta', 'none'),
        fc.boolean(),
        (key, alt, shift, side, swap) => {
          const sharedMods = [...(alt ? ['alt'] : []), ...(shift ? ['shift'] : [])];
          const modCombo = ['mod', ...sharedMods, key].join('+');
          const otherMods = side === 'none' ? [] : side.split('+');
          const otherCombo = [...otherMods, ...sharedMods, key].join('+');
          if (!hotkey.isValidHotkey(modCombo) || !hotkey.isValidHotkey(otherCombo)) return;
          const [a, b] = swap ? [otherCombo, modCombo] : [modCombo, otherCombo];
          const shouldConflict = side !== 'none';
          eq(hotkey.hotkeysConflict(a, b), shouldConflict);
          eq(hotkey.hotkeysConflict(b, a), shouldConflict);
          if (shouldConflict) {
            const ev = {
              key: keyNameToEventKey(key.toLowerCase()),
              ctrlKey: side.includes('ctrl'),
              altKey: alt,
              shiftKey: shift,
              metaKey: side.includes('meta'),
            };
            eq(hotkey.matchEvent(a, ev), true);
            eq(hotkey.matchEvent(b, ev), true);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: arbitrary pairs + event consistency
    fc.assert(
      fc.property(
        validComboArb,
        validComboArb,
        fc.record({
          ctrlKey: fc.boolean(),
          altKey: fc.boolean(),
          shiftKey: fc.boolean(),
          metaKey: fc.boolean(),
          key: fc.oneof(fc.constantFrom('+', ' ', 'Enter', 'k', 'K', 'ArrowUp'), namedKeyArb),
        }),
        (a, b, ev) => {
          const ab = hotkey.hotkeysConflict(a, b);
          eq(ab, hotkey.hotkeysConflict(b, a));
          if (hotkey.matchEvent(a, ev) && hotkey.matchEvent(b, ev)) {
            eq(ab, true);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 3: '+' event produces '...+plus', IGNORED_KEYS produce null, 32-char named keys accepted & 33-char rejected
    fc.assert(
      fc.property(
        fc.record({ ctrlKey: fc.boolean(), altKey: fc.boolean(), shiftKey: fc.boolean(), metaKey: fc.boolean() }),
        fc.constantFrom(...IGNORED_KEYS, ''),
        fc.stringMatching(/^[a-z][a-z0-9]{1,31}$/).filter((k) => !MODIFIER_NAMES.includes(k) && k !== 'mod'),
        fc.stringMatching(/^[a-z][a-z0-9]{32}$/),
        (flags, ignoredKey, valid32OrLess, invalid33) => {
          eq(hotkey.comboFromEvent({ ...flags, key: ignoredKey }), null);

          const plusCombo = hotkey.comboFromEvent({ ...flags, key: '+' });
          ok(plusCombo !== null && plusCombo.endsWith('plus'));
          eq(hotkey.isValidHotkey(plusCombo), true);
          eq(hotkey.matchEvent(plusCombo, { ...flags, key: '+' }), true);

          eq(hotkey.isValidHotkey(valid32OrLess), true);
          eq(hotkey.isValidHotkey(invalid33), false);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-05: arbitrateForMenu passes Ctrl/Meta/Alt combos & openCommandMenu clamps caret', () => {
    const MENU_KEYS = ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'];
    const KEY_MAP = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'enter', Escape: 'escape', Tab: 'tab' };

    // Property 1: arbitrateForMenu bypasses triggers completely when ctrl/meta/alt is held
    fc.assert(
      fc.property(
        fc.record({
          ctrlKey: fc.boolean(),
          metaKey: fc.boolean(),
          altKey: fc.boolean(),
          shiftKey: fc.boolean(),
          key: fc.oneof(fc.constantFrom(...MENU_KEYS), fc.constantFrom('a', ' ', 'Backspace', 'F1')),
        }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom('consumed', 'pick-highlighted', 'pass'),
        (event, menuOpen, composing, arbResult) => {
          let snapCalls = 0;
          let arbCalls = [];
          const trig = {
            menu: { getSnapshot: () => { snapCalls += 1; return { open: menuOpen }; } },
            arbitrate: (k, comp) => { arbCalls.push([k, comp]); return arbResult; },
          };

          const result = triggers.arbitrateForMenu(trig, event, composing);
          if (event.ctrlKey || event.metaKey || event.altKey) {
            eq(result, false);
            eq(snapCalls, 0);
            eq(arbCalls.length, 0);
          } else if (!MENU_KEYS.includes(event.key)) {
            eq(result, false);
            eq(arbCalls.length, 0);
          } else if (!menuOpen) {
            eq(result, false);
            eq(snapCalls, 1);
            eq(arbCalls.length, 0);
          } else {
            eq(snapCalls, 1);
            deq(arbCalls, [[KEY_MAP[event.key], composing]]);
            eq(result, arbResult !== 'pass');
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: openCommandMenu clamps arbitrary caret to [0, draft.length] and preserves draftRev
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 60 }),
        fc.integer({ min: 0, max: 10000 }),
        fc.oneof(
          fc.double(),
          fc.integer({ min: -100, max: 200 }),
          fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 1.9, -1.9),
        ),
        (draft, draftRev, caret) => {
          let dismissed = 0;
          const toggled = [];
          const trig = { toggleSource: (src, hit) => toggled.push([src, hit]) };
          const keyboard = {
            snapshot: { draft, draftRev },
            dismissPopup: () => { dismissed += 1; },
          };

          triggers.openCommandMenu(trig, keyboard, caret);
          eq(dismissed, 1);
          eq(toggled.length, 1);
          const [src, hit] = toggled[0];
          eq(src, 'command');
          eq(hit.trigger, '/');
          eq(hit.query, '');
          eq(hit.quoted, false);
          eq(hit.span.start, hit.span.end);
          ok(Number.isInteger(hit.span.start) && hit.span.start >= 0 && hit.span.start <= draft.length);
          const expectedPos = Math.min(draft.length, Math.max(0, Number.isFinite(caret) ? Math.trunc(caret) : 0));
          eq(hit.span.start, expectedPos);
          eq(hit.span.draftRev, draftRev);
          eq(hit.position, draft.slice(0, expectedPos).trim() === '' ? 'leading' : 'inline');
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });
});
