/** Property-based tests for Group D & Group E (pure): Fonts, 3D Float, Dock, FLIP & Overlay Geometry (BUG-23..BUG-28). */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { compileClientModule, fc, PBT_RUNS } from './harness.mjs';

const { equal: eq, deepEqual: deq, ok } = assert;

function mul4(A, B) {
  return Array.from({ length: 16 }, (_, i) => {
    const r = i % 4;
    const c = (i - r) / 4;
    return A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3];
  });
}

function installFontBrowserMocks() {
  const prevFontFace = Object.getOwnPropertyDescriptor(globalThis, 'FontFace');
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevIndexedDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  const docFonts = new Set();
  const createdFaces = [];
  const storeRecords = new Map();
  let openDbCount = 0;
  let closedDbCount = 0;
  let nextLoadBehavior = async () => {};
  let onPutStarted = null;
  let onGetAllStarted = null;

  class MockFontFace {
    constructor(family, source) {
      this.family = family;
      this.source = source;
      createdFaces.push(this);
    }
    async load() {
      await nextLoadBehavior(this);
      return this;
    }
  }

  const documentMock = {
    fonts: {
      add: (face) => { docFonts.add(face); },
      delete: (face) => docFonts.delete(face),
      has: (face) => docFonts.has(face),
      get size() { return docFonts.size; },
    },
    documentElement: { style: { setProperty() {}, removeProperty() {} } },
  };

  const indexedDBMock = {
    open: () => {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null, error: null };
      openDbCount += 1;
      const db = {
        closed: false,
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        close: () => {
          if (!db.closed) {
            db.closed = true;
            closedDbCount += 1;
          }
        },
        transaction: () => {
          const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
          const scheduleComplete = () => {
            queueMicrotask(() => { tx.oncomplete?.(); });
          };
          tx.objectStore = () => ({
            getAll: () => {
              const gReq = { onsuccess: null, result: null };
              Promise.resolve().then(() => onGetAllStarted?.()).then(() => {
                gReq.result = [...storeRecords.values()];
                gReq.onsuccess?.();
                scheduleComplete();
              });
              return gReq;
            },
            put: (rec) => {
              Promise.resolve().then(() => onPutStarted?.(rec)).then(() => {
                storeRecords.set(rec.name, rec);
                scheduleComplete();
              });
            },
            delete: (name) => {
              storeRecords.delete(name);
            },
          });
          return tx;
        },
      };
      queueMicrotask(() => {
        req.result = db;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  Object.defineProperty(globalThis, 'FontFace', { value: MockFontFace, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: documentMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: indexedDBMock, configurable: true, writable: true });

  return {
    docFonts,
    createdFaces,
    storeRecords,
    getOpenDbCount: () => openDbCount,
    getClosedDbCount: () => closedDbCount,
    setLoadBehavior(fn) { nextLoadBehavior = fn; },
    setOnPutStarted(fn) { onPutStarted = fn; },
    setOnGetAllStarted(fn) { onGetAllStarted = fn; },
    reset() {
      docFonts.clear();
      createdFaces.length = 0;
      storeRecords.clear();
      openDbCount = 0;
      closedDbCount = 0;
      nextLoadBehavior = async () => {};
      onPutStarted = null;
      onGetAllStarted = null;
    },
    restore() {
      const restoreProp = (name, desc) => {
        if (desc) Object.defineProperty(globalThis, name, desc);
        else delete globalThis[name];
      };
      restoreProp('FontFace', prevFontFace);
      restoreProp('document', prevDocument);
      restoreProp('indexedDB', prevIndexedDB);
    },
  };
}

describe('Group D & E (pure): Fonts, 3D Float, Dock, FLIP & Overlay Geometry (BUG-23..BUG-28)', () => {
  let fontMocks;
  let mod;

  before(async () => {
    fontMocks = installFontBrowserMocks();
    mod = await compileClientModule({
      fonts: 'fonts.ts',
      float3d: 'float3d.ts',
      floatDock: 'float-dock.ts',
      floatFlip: 'float-flip.ts',
      overlayHost: 'components/overlay-host.ts',
    });
  });

  after(() => {
    mod?.fonts?.disposeCustomFonts?.();
    fontMocks?.restore();
  });

  it('BUG-23: font stack CSS sanitization, numeric quoting, generic fallback under 256-char cap & file name derivation', () => {
    const f = mod.fonts;

    // Property 1: sanitizeFontInput strips injection chars and enforces <= 256
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 340 }), (raw) => {
        const cleaned = f.sanitizeFontInput(raw);
        eq(/[;{}<>\r\n\0]/.test(cleaned), false);
        ok(cleaned.length <= f.FONT_FAMILY_MAX);
        eq(cleaned, cleaned.trim());
      }),
      { numRuns: PBT_RUNS },
    );

    // Property 2: formatFontFamilyName quotes numeric-leading & spaced names, lowercases generics
    fc.assert(
      fc.property(
        fc.oneof(
          fc.stringMatching(/^[0-9][a-zA-Z0-9 _-]{1,20}$/),
          fc.stringMatching(/^[a-zA-Z_-][a-zA-Z0-9_-]{0,20}$/),
          fc.constantFrom(...f.CSS_GENERIC_FAMILIES).map((g) => g.toUpperCase()),
          fc.string({ minLength: 1, maxLength: 25 }).filter((s) => s.trim().length > 0),
        ),
        (name) => {
          const formatted = f.formatFontFamilyName(name);
          const plain = f.unquoteFontName(name).replace(/\s+/g, ' ').trim();
          const low = plain.toLowerCase();
          if (!plain) {
            eq(formatted, '');
          } else if (f.CSS_GENERIC_FAMILIES.has(low)) {
            eq(formatted, low);
          } else if (/^(?:[a-zA-Z_]|-[a-zA-Z_-])[a-zA-Z0-9_-]*$/.test(plain) && !f.CSS_RESERVED_KEYWORDS.has(low)) {
            eq(formatted, plain);
          } else {
            ok(formatted.startsWith("'") && formatted.endsWith("'"));
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 3: buildFontStack length <= 256, case-insensitive deduplication, generic fallback on multi-font / >256 truncation
    const fontTokenArb = fc.oneof(
      fc.stringMatching(/^[0-9][a-zA-Z0-9]{2,14}$/),
      fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9]{2,20}$/),
      fc.constantFrom('Fira Code', 'JetBrains Mono', '0xProto', 'monospace', 'MONOSPACE', 'ui-monospace'),
      fc.string({ minLength: 1, maxLength: 40 }),
    );
    fc.assert(
      fc.property(
        fc.array(fontTokenArb, { minLength: 0, maxLength: 20 }),
        (tokens) => {
          const input = tokens.join(', ');
          const stack = f.buildFontStack(input);
          ok(stack.length >= 1 && stack.length <= f.FONT_FAMILY_MAX);
          eq(/[;{}<>\r\n\0]/.test(stack), false);

          const parts = f.splitFontStack(stack).map((p) => f.unquoteFontName(p).toLowerCase());
          eq(new Set(parts).size, parts.length, 'must deduplicate case-insensitively');
          if (stack.length <= 245) {
            ok(parts.some((p) => f.CSS_GENERIC_FAMILIES.has(p)), `missing generic family in: ${stack}`);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 4: explicit >256 truncation (cleaned <= 256, quoted base > 256) preserves generic fallback under 256 chars
    fc.assert(
      fc.property(
        fc.array(fc.stringMatching(/^[0-9][a-zA-Z0-9]{7,9}$/), { minLength: 22, maxLength: 25 }),
        (shortQuotedFonts) => {
          // Deduplicate case-insensitively first so quoted expansion actually exceeds 256
          const uniq = [];
          const seen = new Set();
          for (const tok of shortQuotedFonts) {
            if (!seen.has(tok.toLowerCase())) {
              seen.add(tok.toLowerCase());
              uniq.push(tok);
            }
          }
          // Fit raw input into [235, 256] so cleaned <= 256 while +2 quotes/token pushes formatted > 256
          let bounded = '';
          for (const tok of uniq) {
            const next = bounded ? `${bounded}, ${tok}` : tok;
            if (next.length > f.FONT_FAMILY_MAX) break;
            bounded = next;
          }
          const stack = f.buildFontStack(bounded);
          ok(stack.length >= 1 && stack.length <= f.FONT_FAMILY_MAX);
          const parts = f.splitFontStack(stack).map((p) => f.unquoteFontName(p).toLowerCase());
          if (stack.length <= 245 || parts.length * 2 + bounded.length > f.FONT_FAMILY_MAX) {
            ok(parts.some((p) => f.CSS_GENERIC_FAMILIES.has(p)), `missing generic in: ${stack}`);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 5: deriveFontNameFromFile never returns empty & extractPrimaryFont skips generics
    fc.assert(
      fc.property(
        fc.constantFrom('', 'C:\\fonts\\', '/usr/share/fonts/'),
        fc.string({ minLength: 0, maxLength: 100 }),
        fc.constantFrom('.woff2', '.ttf', '.otf', ''),
        (dir, base, ext) => {
          const derived = f.deriveFontNameFromFile(`${dir}${base}${ext}`);
          ok(derived.length >= 1 && derived.length <= 80);
          eq(/[;{}<>\r\n\0]/.test(derived), false);
          const formatted = f.formatFontFamilyName(derived);
          const unquoted = f.unquoteFontName(formatted);
          if (unquoted && !f.CSS_GENERIC_FAMILIES.has(unquoted.toLowerCase())) {
            eq(f.extractPrimaryFont(f.buildFontStack(formatted)), unquoted);
          }
          eq(f.extractPrimaryFont(f.DEFAULT_FONT_FALLBACK), '');
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-24: custom font import/hydrate epoch race, FontFace quoting, IDB close cleanup & case-variant delete', async () => {
    const f = mod.fonts;

    const validExtArb = fc.constantFrom('.woff2', '.ttf', '.otf', '.WOFF2');
    const numericOrSpacedStemArb = fc.oneof(
      fc.stringMatching(/^[0-9][a-zA-Z0-9]{1,10}$/),
      fc.tuple(
        fc.stringMatching(/^[a-zA-Z0-9]{2,8}$/),
        fc.stringMatching(/^[a-zA-Z0-9]{2,8}$/),
      ).map(([a, b]) => `${a}_${b}`),
      fc.tuple(
        fc.stringMatching(/^[a-zA-Z0-9]{2,8}$/),
        fc.stringMatching(/^[a-zA-Z0-9]{2,8}$/),
      ).map(([a, b]) => `${a}-${b}`),
    );

    // Property 1: disposal barrier interleavings + numeric-leading FontFace quoting + IDB db.close()
    await fc.assert(
      fc.asyncProperty(
        numericOrSpacedStemArb,
        validExtArb,
        fc.constantFrom('none', 'during-arrayBuffer', 'during-faceLoad', 'during-idbPut'),
        async (stem, ext, disposeAt) => {
          fontMocks.reset();
          f.disposeCustomFonts();

          const buf = new ArrayBuffer(16);
          const fileName = `${stem}${ext}`;
          const file = {
            name: fileName,
            size: 16,
            arrayBuffer: async () => {
              if (disposeAt === 'during-arrayBuffer') {
                f.disposeCustomFonts();
              }
              return buf;
            },
          };

          if (disposeAt === 'during-faceLoad') {
            fontMocks.setLoadBehavior(async () => {
              f.disposeCustomFonts();
            });
          } else if (disposeAt === 'during-idbPut') {
            fontMocks.setOnPutStarted(() => {
              f.disposeCustomFonts();
            });
          }

          try {
            if (disposeAt === 'during-arrayBuffer' || disposeAt === 'during-faceLoad') {
              await assert.rejects(
                () => f.importCustomFontFile(file),
                (err) => err instanceof f.FontImportError && err.code === 'disposed',
              );
              eq(fontMocks.docFonts.size, 0);
              eq(f.getCustomFonts().length, 0);
            } else if (disposeAt === 'during-idbPut') {
              const meta = await f.importCustomFontFile(file);
              eq(meta.fileName, fileName);
              // Disposed during IDB put: resolves with meta WITHOUT calling registerFace
              eq(fontMocks.docFonts.size, 0);
              eq(f.getCustomFonts().length, 0);
              eq(f.isCustomFontLoaded(meta.name), false);
            } else {
              const meta = await f.importCustomFontFile(file);
              eq(fontMocks.createdFaces.length, 1);
              // #23: FontFace 构造器必须接收未加引号的字体族名，避免与 CSS font-family 失配
              eq(fontMocks.createdFaces[0].family, meta.name);
              eq(fontMocks.docFonts.size, 1);
              eq(f.getCustomFonts().length, 1);
              eq(f.isCustomFontLoaded(meta.name), true);
            }
            eq(fontMocks.getClosedDbCount(), fontMocks.getOpenDbCount());
          } finally {
            f.disposeCustomFonts();
            fontMocks.reset();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: case-variant re-import deletes old casing key & replaces document.fonts face
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z]{3,10}$/),
        validExtArb,
        async (baseLower, ext) => {
          fontMocks.reset();
          f.disposeCustomFonts();

          const upperName = `${baseLower.toUpperCase()}${ext}`;
          const lowerName = `${baseLower.toLowerCase()}${ext}`;
          const mkFile = (name) => ({ name, size: 32, arrayBuffer: async () => new ArrayBuffer(32) });

          try {
            const m1 = await f.importCustomFontFile(mkFile(upperName));
            const m2 = await f.importCustomFontFile(mkFile(lowerName));
            eq(m1.name, baseLower.toUpperCase());
            eq(m2.name, baseLower.toLowerCase());
            eq(fontMocks.storeRecords.has(m1.name), false);
            eq(fontMocks.storeRecords.has(m2.name), true);
            eq(fontMocks.docFonts.size, 1);
            eq(f.getCustomFonts().length, 1);
            eq(f.getCustomFonts()[0].name, m2.name);
            eq(fontMocks.getClosedDbCount(), fontMocks.getOpenDbCount());
          } finally {
            f.disposeCustomFonts();
            fontMocks.reset();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 3: hydrateCustomFonts aborts cleanly if disposed mid-getAll or mid-loadFace
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('during-getAll', 'during-loadFace'),
        fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9]{2,8}$/),
        async (where, fontName) => {
          fontMocks.reset();
          f.disposeCustomFonts();

          fontMocks.storeRecords.set(fontName, {
            name: fontName,
            fileName: `${fontName}.woff2`,
            size: 16,
            addedAt: Date.now(),
            data: new ArrayBuffer(16),
          });
          if (where === 'during-getAll') {
            fontMocks.setOnGetAllStarted(() => { f.disposeCustomFonts(); });
          } else {
            fontMocks.setLoadBehavior(async () => { f.disposeCustomFonts(); });
          }

          try {
            await f.hydrateCustomFonts();
            eq(fontMocks.docFonts.size, 0);
            eq(f.getCustomFonts().length, 0);
            eq(fontMocks.getClosedDbCount(), fontMocks.getOpenDbCount());
          } finally {
            f.disposeCustomFonts();
            fontMocks.reset();
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 4: invalid extension or size always rejects with typed FontImportError
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.record({ name: fc.constantFrom('font.exe', 'font.txt', 'noext'), size: fc.integer({ min: 1, max: 1024 }), code: fc.constant('unsupported-format') }),
          fc.record({ name: fc.constantFrom('a.woff2', 'b.ttf'), size: fc.oneof(fc.constant(0), fc.constant(-5), fc.constant(f.CUSTOM_FONT_MAX_BYTES + 1)), code: fc.constant('invalid-size') }),
        ),
        async ({ name, size, code }) => {
          await assert.rejects(
            () => f.importCustomFontFile({ name, size, arrayBuffer: async () => new ArrayBuffer(0) }),
            (err) => err instanceof f.FontImportError && err.code === code,
          );
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-25a: projective 3D homography unprojection & singular/behind-camera rejection', () => {
    const { parseCssTransformPlane, parseTransformOrigin, unprojectFloat3dPoint } = mod.float3d;

    // Property 1: 3D perspective matrix projection -> unprojectFloat3dPoint roundtrips to < 1e-5 px
    fc.assert(
      fc.property(
        fc.double({ min: 400, max: 3000, noNaN: true }),
        fc.double({ min: -25, max: 25, noNaN: true }),
        fc.double({ min: -25, max: 25, noNaN: true }),
        fc.double({ min: -50, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: 100, max: 1000, noNaN: true }),
        fc.double({ min: 100, max: 800, noNaN: true }),
        fc.double({ min: -400, max: 400, noNaN: true }),
        fc.double({ min: -300, max: 300, noNaN: true }),
        (p, rxDeg, ryDeg, tz, tx, ty, ox, oy, u, v) => {
          const rx = (rxDeg * Math.PI) / 180;
          const ry = (ryDeg * Math.PI) / 180;
          const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / p, 0, 0, 0, 1];
          const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1];
          const Rx = [1, 0, 0, 0, 0, Math.cos(rx), Math.sin(rx), 0, 0, -Math.sin(rx), Math.cos(rx), 0, 0, 0, 0, 1];
          const Ry = [Math.cos(ry), 0, -Math.sin(ry), 0, 0, 1, 0, 0, Math.sin(ry), 0, Math.cos(ry), 0, 0, 0, 0, 1];
          const M = mul4(mul4(P, T), mul4(Rx, Ry));

          const plane = parseCssTransformPlane(`matrix3d(${M.map((n) => n.toExponential(14)).join(', ')})`);
          if (plane === null) {
            // Only null when every projected homography entry is within the identity epsilon
            ok(
              Math.abs(M[0] - 1) < 1e-6 &&
                Math.abs(M[5] - 1) < 1e-6 &&
                Math.abs(M[15] - 1) < 1e-6 &&
                Math.abs(M[1]) < 1e-6 &&
                Math.abs(M[4]) < 1e-6 &&
                Math.abs(M[3]) < 1e-9 &&
                Math.abs(M[7]) < 1e-9 &&
                Math.abs(M[12]) < 1e-6 &&
                Math.abs(M[13]) < 1e-6,
            );
            return;
          }
          const wp = M[3] * u + M[7] * v + M[15];
          if (wp <= 1e-6) return;
          const sx = ox + (M[0] * u + M[4] * v + M[12]) / wp;
          const sy = oy + (M[1] * u + M[5] * v + M[13]) / wp;
          const back = unprojectFloat3dPoint(sx, sy, ox, oy, plane);
          ok(back !== null);
          ok(Math.abs(back.x - (ox + u)) < 1e-5, `dx=${Math.abs(back.x - (ox + u))}`);
          ok(Math.abs(back.y - (oy + v)) < 1e-5, `dy=${Math.abs(back.y - (oy + v))}`);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: identity, singular, behind-camera, and parseTransformOrigin
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: 100, max: 1200, noNaN: true }),
        fc.double({ min: 80, max: 800, noNaN: true }),
        fc.constantFrom('left', 'center', 'right', '25%', '120px'),
        fc.constantFrom('top', 'center', 'bottom', '75%', '40px'),
        (sx, sy, w, h, oxTok, oyTok) => {
          eq(parseCssTransformPlane('matrix(1, 0, 0, 1, 0, 0)'), null);
          eq(parseCssTransformPlane('matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)'), null);
          // Singular (zero linear part)
          eq(unprojectFloat3dPoint(sx, sy, 0, 0, { m11: 0, m12: 0, m14: 0, m21: 0, m22: 0, m24: 0, m41: 0, m42: 0, m44: 1 }), null);
          // Behind camera (m44 < 0, m14=m24=0 => w < 0)
          eq(unprojectFloat3dPoint(sx, sy, 0, 0, { m11: 1, m12: 0, m14: 0, m21: 0, m22: 1, m24: 0, m41: 0, m42: 0, m44: -1 }), null);

          const parsedOrigin = parseTransformOrigin(`${oxTok} ${oyTok}`, w, h);
          ok(Number.isFinite(parsedOrigin.x) && Number.isFinite(parsedOrigin.y));
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-26: float3d spherical symmetry, bounded inertia, spring settle & reduced-motion snap', () => {
    const f = mod.float3d;

    // Property 1: computeSphericalTarget finite for arbitrary/NaN inputs, zero at center, odd-symmetric, bounded
    fc.assert(
      fc.property(
        fc.record({
          x: fc.oneof(fc.double({ min: -2000, max: 4000 }), fc.constant(Number.NaN)),
          y: fc.oneof(fc.double({ min: -2000, max: 4000 }), fc.constant(Number.POSITIVE_INFINITY)),
          w: fc.oneof(fc.double({ min: 0, max: 1500 }), fc.constant(Number.NaN)),
          h: fc.oneof(fc.double({ min: 0, max: 1000 }), fc.constant(0)),
        }),
        fc.record({
          vw: fc.oneof(fc.double({ min: 0, max: 3000 }), fc.constant(0), fc.constant(Number.NaN)),
          vh: fc.oneof(fc.double({ min: 0, max: 2000 }), fc.constant(-100), fc.constant(Number.NaN)),
        }),
        (box, vp) => {
          const t = f.computeSphericalTarget(box, vp);
          ok(Number.isFinite(t.rotX) && Number.isFinite(t.rotY) && Number.isFinite(t.z));
          ok(Math.abs(t.rotX) <= f.MAX_SPHERE_ROT_X);
          ok(Math.abs(t.rotY) <= f.MAX_SPHERE_ROT_Y);
          ok(t.z >= 0 && t.z <= f.MAX_SPHERE_Z);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: exact center = 0 and odd symmetry around center
    fc.assert(
      fc.property(
        fc.double({ min: 400, max: 2560, noNaN: true }),
        fc.double({ min: 300, max: 1600, noNaN: true }),
        fc.double({ min: 100, max: 800, noNaN: true }),
        fc.double({ min: 80, max: 400, noNaN: true }),
        fc.double({ min: -1200, max: 1200, noNaN: true }),
        fc.double({ min: -800, max: 800, noNaN: true }),
        (vw, vh, w, h, dx, dy) => {
          const vp = { vw, vh };
          const center = f.computeSphericalTarget({ x: vw / 2 - w / 2, y: vh / 2 - h / 2, w, h }, vp);
          ok(Math.abs(center.rotX) < 1e-12);
          ok(Math.abs(center.rotY) < 1e-12);
          ok(Math.abs(center.z) < 1e-12);

          const pos = f.computeSphericalTarget({ x: vw / 2 - w / 2 + dx, y: vh / 2 - h / 2 + dy, w, h }, vp);
          const neg = f.computeSphericalTarget({ x: vw / 2 - w / 2 - dx, y: vh / 2 - h / 2 - dy, w, h }, vp);
          ok(Math.abs(pos.rotX + neg.rotX) < 1e-9);
          ok(Math.abs(pos.rotY + neg.rotY) < 1e-9);
          ok(Math.abs(pos.z - neg.z) < 1e-9);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 3: computeDragInertia bounds, 1-step reduced-motion snap, finite-step spring convergence & pose bounds
    fc.assert(
      fc.property(
        fc.double({ min: -1e5, max: 1e5, noNaN: true }),
        fc.double({ min: -1e5, max: 1e5, noNaN: true }),
        fc.record({
          x: fc.double({ min: 0, max: 1000, noNaN: true }),
          y: fc.double({ min: 0, max: 700, noNaN: true }),
          w: fc.double({ min: 360, max: 800, noNaN: true }),
          h: fc.double({ min: 140, max: 400, noNaN: true }),
        }),
        fc.record({
          rotX: fc.double({ min: -30, max: 30, noNaN: true }),
          rotY: fc.double({ min: -30, max: 30, noNaN: true }),
          z: fc.double({ min: -20, max: 50, noNaN: true }),
          lift: fc.double({ min: 0, max: 1.15, noNaN: true }),
          velX: fc.double({ min: -3000, max: 3000, noNaN: true }),
          velY: fc.double({ min: -3000, max: 3000, noNaN: true }),
        }),
        (vx, vy, box, init) => {
          const vp = { vw: 1440, vh: 900 };
          const inertia = f.computeDragInertia(vx, vy);
          ok(Math.abs(inertia.rotX) <= f.MAX_INERTIA_ROT_X);
          ok(Math.abs(inertia.rotY) <= f.MAX_INERTIA_ROT_Y);

          const resting = f.computeSphericalTarget(box, vp);

          // Reduced motion snaps in 1 step
          const rmState = { ...init, vRotX: 50, vRotY: -50, vZ: 20, vLift: 2, dragging: true };
          eq(f.stepFloat3dSpring(rmState, box, vp, 1 / 60, true), true);
          eq(rmState.rotX, resting.rotX);
          eq(rmState.rotY, resting.rotY);
          eq(rmState.z, resting.z);
          eq(rmState.lift, 0);

          // Full spring converges within finite steps & produces bounded finite pose
          const state = { ...init, vRotX: 0, vRotY: 0, vZ: 0, vLift: 0, dragging: false };
          let settled = false;
          for (let step = 0; step < 600 && !settled; step += 1) {
            settled = f.stepFloat3dSpring(state, box, vp, 1 / 60, false);
            const pose = f.poseFromState(state, box, vp);
            ok(Number.isFinite(pose.shadowX) && Number.isFinite(pose.shadowY) && Number.isFinite(pose.shadowBlur));
            ok(pose.shadowAlpha >= 0.2 && pose.shadowAlpha <= 0.38);
            ok(pose.glareX >= 8 && pose.glareX <= 92);
            ok(pose.glareY >= 6 && pose.glareY <= 92);
            ok(pose.glareOpacity >= 0.3 && pose.glareOpacity <= 1);
            ok(pose.rimX >= -1.3 && pose.rimX <= 1.3);
            ok(pose.rimY >= -1.1 && pose.rimY <= 1.35);
          }
          eq(settled, true);
          ok(Math.abs(state.rotX - resting.rotX) < 1e-6);
          ok(Math.abs(state.rotY - resting.rotY) < 1e-6);
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-27: float-dock & float-flip guard 0x0/NaN/Infinity & enforce clamp/delta invariants', () => {
    const dock = mod.floatDock;
    const flip = mod.floatFlip;

    const numOrDirtyArb = fc.oneof(
      fc.double({ min: -500, max: 3000 }),
      fc.constantFrom(0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    const dockRectArb = fc.option(
      fc.record({ left: numOrDirtyArb, right: numOrDirtyArb, top: numOrDirtyArb, bottom: numOrDirtyArb }),
      { nil: null },
    );

    // Property 1: float-dock zone & visual box invariants under arbitrary/0x0/NaN inputs
    fc.assert(
      fc.property(
        dockRectArb,
        numOrDirtyArb,
        numOrDirtyArb,
        fc.option(numOrDirtyArb, { nil: null }),
        (seat, vw, vh, statsTop) => {
          const zone = dock.computeDockZone(seat, vw, vh);
          ok([zone.left, zone.right, zone.top, zone.bottom].every(Number.isFinite));
          ok(zone.top >= 0);
          if (seat === null || !Number.isFinite(seat.bottom) || seat.bottom >= -120) {
            ok(zone.top <= zone.bottom);
          }

          const visual = dock.computeDockVisualBox(seat, zone, vw, vh, statsTop);
          ok([visual.left, visual.top, visual.width, visual.height].every(Number.isFinite));
          ok(visual.width >= 1 && visual.height >= 1);
          const safeW = Number.isFinite(vw) ? Math.max(1, vw) : 1;
          const safeH = Number.isFinite(vh) ? Math.max(1, vh) : 1;
          ok(visual.left >= 12);
          ok(visual.left + visual.width <= Math.max(13, safeW - 12));
          ok(visual.top >= 12);
          if (
            typeof statsTop === 'number' &&
            Number.isFinite(statsTop) &&
            statsTop - 2 - visual.height >= 12 &&
            statsTop - 2 <= safeH - 12
          ) {
            ok(visual.top + visual.height <= statsTop - 2);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // Property 2: float-flip delta, duration, seat enter scale & dock card magnetic delta
    fc.assert(
      fc.property(
        numOrDirtyArb,
        numOrDirtyArb,
        fc.integer({ min: 100, max: 1000 }),
        fc.record({ left: numOrDirtyArb, top: numOrDirtyArb, width: numOrDirtyArb, height: numOrDirtyArb }),
        fc.record({ left: numOrDirtyArb, top: numOrDirtyArb, width: numOrDirtyArb, height: numOrDirtyArb }),
        (beforeTop, afterTop, maxAbs, beforeBox, afterBox) => {
          const delta = flip.computeFlipDelta(beforeTop, afterTop, maxAbs);
          if (!Number.isFinite(beforeTop) || !Number.isFinite(afterTop) || Math.abs(beforeTop - afterTop) < 2 || Math.abs(beforeTop - afterTop) > maxAbs) {
            eq(delta, 0);
          } else {
            eq(delta, beforeTop - afterTop);
          }

          const dur = flip.computeFlipDuration(beforeTop);
          ok(Number.isFinite(dur) && dur >= 240 && dur <= 380);
          if (!Number.isFinite(beforeTop) || beforeTop <= 0) eq(dur, 260);

          const scale = flip.computeSeatEnterScale(beforeTop, afterTop);
          ok(Number.isFinite(scale) && scale >= 0.02 && scale <= 1);

          const cd = flip.computeDockCardDelta(beforeBox, afterBox);
          if (cd !== null) {
            ok(cd.dx >= -320 && cd.dx <= 320);
            ok(cd.dy >= -280 && cd.dy <= 0);
            ok(cd.scale >= 0.92 && cd.scale <= 1);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-28: overlay-host 4-direction placement stays within viewport & avoids 0-height squashing', () => {
    const { buildCandidates, choosePlacement, VIEWPORT_MARGIN, CARD_GAP } = mod.overlayHost;

    fc.assert(
      fc.property(
        fc.record({
          vw: fc.integer({ min: 400, max: 2560 }),
          vh: fc.integer({ min: 300, max: 1600 }),
          leftRatio: fc.double({ min: 0, max: 0.9, noNaN: true }),
          topRatio: fc.double({ min: 0, max: 0.9, noNaN: true }),
          wRatio: fc.double({ min: 0.1, max: 0.8, noNaN: true }),
          hRatio: fc.double({ min: 0.05, max: 0.85, noNaN: true }),
          wide: fc.integer({ min: 120, max: 400 }),
          side: fc.integer({ min: 120, max: 400 }),
          cap: fc.constantFrom(320, 400),
        }),
        ({ vw, vh, leftRatio, topRatio, wRatio, hRatio, wide, side, cap }) => {
          const left = Math.round(leftRatio * (vw - 60));
          const top = Math.round(topRatio * (vh - 60));
          const width = Math.max(40, Math.min(vw - left, Math.round(wRatio * vw)));
          const height = Math.max(30, Math.min(vh - top, Math.round(hRatio * vh)));
          const card = { left, top, right: left + width, bottom: top + height, width, height };
          const natural = { wide, side, wideWidth: width, sideWidth: Math.min(width, 360), cap };
          const vp = { vw, vh };

          const cands = buildCandidates(card, natural, vp);
          eq(cands.length, 4);

          const placed = choosePlacement(card, natural, vp);
          const menuTop = placed.top - placed.maxHeight - CARD_GAP;

          ok(placed.maxHeight >= 1);
          ok(placed.width >= 1);
          ok(placed.left >= VIEWPORT_MARGIN);
          ok(placed.left + placed.width <= vw - VIEWPORT_MARGIN);
          ok(menuTop >= VIEWPORT_MARGIN);
          ok(menuTop + placed.maxHeight <= vh - VIEWPORT_MARGIN);

          const fitting = cands.filter((c) => c.fits);
          if (fitting.length > 0) {
            const chosen = cands.find((c) => c.side === placed.side);
            eq(chosen.fits, true);
            const maxSpace = Math.max(...fitting.map((c) => c.space));
            eq(chosen.space, maxSpace);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });
});
