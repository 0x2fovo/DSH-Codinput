/** Property-based tests for BUG-36a: injectStyles live update/teardown & scripts/build.mjs plugin invariants. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { build, transform } from 'esbuild';
import { createCssMinifyPlugin, createKatexCssPlugin, createMermaidTrimPlugin } from '../build.mjs';
import { createDomHarness, fc, PBT_DOM_RUNS, PBT_RUNS } from './dom-harness.mjs';
import { rootDir } from './harness.mjs';

const { equal: eq, ok } = assert;

const h = await createDomHarness('styles.ts');

after(async () => {
  await h.dispose();
});

const safeIdent = (minLength = 2, maxLength = 10) =>
  fc.stringMatching(new RegExp(`^[a-z][a-z0-9-]{${minLength - 1},${maxLength - 1}}$`));

describe('build & styles PBTs (BUG-36a)', () => {
  it('BUG-36a: injectStyles live update/teardown & build.mjs plugin invariants', async () => {
    const { CSS, injectStyles } = h.mod;
    const STYLE_ID = 'dsh-codinput-styles';

    // 1. injectStyles: pre-existing stale #dsh-codinput-styles live update, idempotence & owned-node guarded teardown
    const actionArb = fc.oneof(
      fc.record({ type: fc.constant('inject') }),
      fc.record({ type: fc.constant('preseed'), css: fc.string({ maxLength: 80 }) }),
      fc.record({ type: fc.constant('replace') }),
      fc.record({ type: fc.constant('dispose'), idx: fc.nat({ max: 20 }) }),
    );

    fc.assert(
      fc.property(fc.array(actionArb, { minLength: 1, maxLength: 25 }), (actions) => {
        const doc = h.document;
        const handles = [];
        try {
          for (const act of actions) {
            if (act.type === 'preseed') {
              let existing = doc.getElementById(STYLE_ID);
              if (!existing) {
                existing = doc.createElement('style');
                existing.id = STYLE_ID;
                doc.head.appendChild(existing);
              }
              existing.textContent = act.css;
            } else if (act.type === 'inject') {
              const before = doc.getElementById(STYLE_ID);
              const dispose = injectStyles();
              const afterTag = doc.getElementById(STYLE_ID);
              ok(afterTag !== null);
              eq(doc.querySelectorAll(`#${STYLE_ID}`).length, 1);
              eq(afterTag.textContent, CSS);
              if (before) eq(afterTag, before);
              handles.push({ dispose, owned: afterTag });
            } else if (act.type === 'replace') {
              doc.getElementById(STYLE_ID)?.remove();
              const replacement = doc.createElement('style');
              replacement.id = STYLE_ID;
              replacement.textContent = '/* foreign */';
              doc.head.appendChild(replacement);
            } else if (act.type === 'dispose' && handles.length > 0) {
              const target = handles[act.idx % handles.length];
              const current = doc.getElementById(STYLE_ID);
              const shouldRemove = Boolean(current && current === target.owned && target.owned.isConnected);
              target.dispose();
              const afterDispose = doc.getElementById(STYLE_ID);
              if (shouldRemove) {
                eq(afterDispose, null);
              } else {
                eq(afterDispose, current);
              }
            }
          }
        } finally {
          for (const handle of handles) handle.dispose();
          doc.getElementById(STYLE_ID)?.remove();
        }
      }),
      { numRuns: PBT_DOM_RUNS },
    );

    // 2. createCssMinifyPlugin: compresses generated CSS templates when minify=true, leaves intact when minify=false, rejects interpolation
    const targetSpecs = [
      ['src/client/styles.ts', 'export const CSS = '],
      ['src/client/markdown/styles.ts', 'export const markdownStyles = '],
      ['src/client/markdown/heavy.ts', 'export const heavyMarkdownStyles = '],
    ];

    const cssRuleArb = fc.record({
      cls: safeIdent(2, 10),
      prop: fc.constantFrom('color', 'background-color', 'margin', 'padding', 'border-radius'),
      val: fc.constantFrom('red', '0px 4px', '12px', 'transparent', '1rem'),
      comment: safeIdent(3, 12),
    });

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...targetSpecs),
        fc.array(cssRuleArb, { minLength: 1, maxLength: 5 }),
        fc.boolean(),
        async ([relPath, binding], rules, minifyOn) => {
          const sandbox = join(tmpdir(), `dsh-pbt-css-${process.pid}-${randomUUID().slice(0, 8)}`);
          const filePath = join(sandbox, relPath);
          mkdirSync(join(filePath, '..'), { recursive: true });
          const rawCss = rules
            .map((r) => `/* cmt:${r.comment} */\n  .${r.cls} {\n    ${r.prop}:   ${r.val} ;\n  }\n`)
            .join('\n');
          const escapedTpl = rawCss.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$');
          writeFileSync(filePath, `${binding}\`${escapedTpl}\`;\n`, 'utf8');
          try {
            const built = await build({
              entryPoints: [filePath],
              write: false,
              bundle: true,
              format: 'esm',
              plugins: [createCssMinifyPlugin({ minify: minifyOn })],
            });
            const outText = built.outputFiles[0].text;
            const modUrl = `data:text/javascript;base64,${Buffer.from(outText).toString('base64')}`;
            const imported = await import(modUrl);
            const exportedCss = Object.values(imported)[0];
            eq(typeof exportedCss, 'string');
            if (minifyOn) {
              ok(exportedCss.length <= rawCss.length);
              eq(exportedCss.includes('/*'), false);
              for (const r of rules) {
                eq(exportedCss.includes(`cmt:${r.comment}`), false);
                ok(exportedCss.includes(`.${r.cls}`));
              }
            } else {
              eq(exportedCss, rawCss);
            }
          } finally {
            rmSync(sandbox, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 15 },
    );

    // Interpolation rejection & real repo styles.ts minification check
    await fc.assert(
      fc.asyncProperty(safeIdent(2, 8), safeIdent(2, 8), async (cls, expr) => {
        const sandbox = join(tmpdir(), `dsh-pbt-css-err-${process.pid}-${randomUUID().slice(0, 8)}`);
        const filePath = join(sandbox, 'src/client/styles.ts');
        mkdirSync(join(filePath, '..'), { recursive: true });
        writeFileSync(filePath, `export const CSS = \`.${cls} { width: \${${expr}}; }\`;\n`, 'utf8');
        try {
          await assert.rejects(
            () => build({ entryPoints: [filePath], write: false, bundle: true, format: 'esm', plugins: [createCssMinifyPlugin({ minify: true })] }),
            /css-template-minify/,
          );
        } finally {
          rmSync(sandbox, { recursive: true, force: true });
        }
      }),
      { numRuns: 10 },
    );

    const repoStylesPath = resolve(rootDir, 'src/client/styles.ts');
    const [repoStylesMinOut, repoStylesRawOut] = await Promise.all([
      build({
        entryPoints: [repoStylesPath],
        write: false,
        bundle: true,
        format: 'esm',
        external: ['mermaid'],
        plugins: [createKatexCssPlugin(), createCssMinifyPlugin({ minify: true })],
      }),
      build({
        entryPoints: [repoStylesPath],
        write: false,
        bundle: true,
        format: 'esm',
        external: ['mermaid'],
        plugins: [createKatexCssPlugin(), createCssMinifyPlugin({ minify: false })],
      }),
    ]);
    const repoStylesMin = repoStylesMinOut.outputFiles[0].text;
    const repoStylesRaw = repoStylesRawOut.outputFiles[0].text;
    ok(repoStylesMin.length < repoStylesRaw.length);
    ok(repoStylesMin.includes('grid-template-rows:minmax(0,1fr)'));
    ok(repoStylesMin.includes('.dci-preview'));
    ok(repoStylesMin.includes('.dci-md-codeblock'));

    // 3. createKatexCssPlugin: inlines all woff2 fonts as valid base64 & leaves 0 relative fonts/ URLs
    const katexOut = await build({
      stdin: { contents: `import css from 'virtual:katex-css'; export default css;`, resolveDir: rootDir, loader: 'js' },
      write: false,
      bundle: true,
      format: 'esm',
      plugins: [createKatexCssPlugin()],
    });
    const katexCssMod = await import(`data:text/javascript;base64,${Buffer.from(katexOut.outputFiles[0].text).toString('base64')}`);
    const inlinedKatexCss = katexCssMod.default;
    ok(inlinedKatexCss.includes('.katex'));
    eq(/url\(["']?fonts\//.test(inlinedKatexCss), false);
    const woff2Matches = [...inlinedKatexCss.matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)];
    ok(woff2Matches.length >= 10);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: woff2Matches.length - 1 }), (idx) => {
        const raw = Buffer.from(woff2Matches[idx][1], 'base64');
        // wOFF2 magic header: 'wOF2'
        eq(raw.subarray(0, 4).toString('ascii'), 'wOF2');
      }),
      { numRuns: Math.min(PBT_RUNS, 40) },
    );

    // 4. createMermaidTrimPlugin: verifies kept vs stubbed diagram chunks & single ELK layout switch patch
    const mermaidKeep = new Set([
      'flowchart-v2', 'flowchart-elk', 'sequence', 'classDiagram', 'stateDiagram', 'er',
      'gantt', 'pie', 'journey', 'gitGraph', 'info', 'mindmap', 'timeline',
    ]);
    const mermaidCorePath = resolve(rootDir, 'node_modules', 'mermaid', 'dist', 'mermaid.core.mjs');
    const mermaidChunksDir = resolve(rootDir, 'node_modules', 'mermaid', 'dist', 'chunks', 'mermaid.core');
    const coreLines = readFileSync(mermaidCorePath, 'utf8').split('\n');
    const chunkIds = new Map();
    for (let i = 0; i < coreLines.length; i += 1) {
      const imp = /await import\("\.\/chunks\/mermaid\.core\/([^"]+)\.mjs"\)/.exec(coreLines[i]);
      if (!imp) continue;
      let diagramId = null;
      for (let b = i; b >= Math.max(0, i - 25) && !diagramId; b -= 1) {
        diagramId = /^var id\d* = "([^"]+)"/.exec(coreLines[b])?.[1] ?? null;
      }
      if (diagramId) {
        const file = `${imp[1]}.mjs`;
        if (!chunkIds.has(file)) chunkIds.set(file, new Set());
        chunkIds.get(file).add(diagramId);
      }
    }
    const allDiagramChunks = [...chunkIds.entries()];
    ok(allDiagramChunks.length > mermaidKeep.size);

    const trimPlugin = createMermaidTrimPlugin();
    const resolveHandlers = [];
    const loadHandlers = [];
    trimPlugin.setup({
      onResolve(opts, cb) { resolveHandlers.push({ ...opts, cb }); },
      onLoad(opts, cb) { loadHandlers.push({ ...opts, cb }); },
    });

    const chunkResolver = resolveHandlers.find((hnd) => hnd.filter.test('chunks/mermaid.core/test.mjs'));
    ok(chunkResolver !== undefined);
    const stubLoader = loadHandlers.find((hnd) => hnd.namespace === 'mermaid-trim-stub');
    ok(stubLoader !== undefined);

    fc.assert(
      fc.property(fc.integer({ min: 0, max: allDiagramChunks.length - 1 }), (idx) => {
        const [file, ids] = allDiagramChunks[idx];
        const fullPath = join(mermaidChunksDir, file);
        const res = chunkResolver.cb({ path: fullPath });
        const isKept = [...ids].some((id) => mermaidKeep.has(id));
        if (isKept) {
          eq(res, undefined);
        } else {
          ok(res !== undefined && res.namespace === 'mermaid-trim-stub');
          const loaded = stubLoader.cb({ path: res.path });
          eq(loaded.contents, 'export const diagram = undefined;');
        }
      }),
      { numRuns: PBT_RUNS },
    );

    // Find layout chunk & verify single `...true ? [` -> `...false ? [` replacement and real mermaid bundle trim
    const layoutChunks = readdirSync(mermaidChunksDir)
      .filter((f) => f.endsWith('.mjs'))
      .filter((f) => readFileSync(join(mermaidChunksDir, f), 'utf8').includes('elkLayoutLoaders'));
    eq(layoutChunks.length, 1);
    const layoutLoader = loadHandlers.find((hnd) => !hnd.namespace && hnd.filter.test(layoutChunks[0]));
    ok(layoutLoader !== undefined);
    const patchedLayout = layoutLoader.cb({ path: join(mermaidChunksDir, layoutChunks[0]) });
    eq(patchedLayout.contents.includes('...true ? ['), false);
    eq(patchedLayout.contents.includes('...false ? ['), true);

    const trimmedMermaid = await build({
      stdin: { contents: `import mermaid from 'mermaid'; export default mermaid;`, resolveDir: rootDir, loader: 'js' },
      write: false,
      bundle: true,
      format: 'esm',
      minify: true,
      plugins: [createMermaidTrimPlugin()],
    });
    const mermaidOutText = trimmedMermaid.outputFiles[0].text;
    ok(mermaidOutText.length > 0);
    eq(mermaidOutText.includes('elkLayoutLoaders'), false);

    // 5. build.mjs banner + footer produces syntactically valid JS for arbitrary pkg.name strings
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 40 }), async (pkgName) => {
        const banner = [
          `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkgName)}, factory: (require) => {`,
          'var module = { exports: {} };', 'var exports = module.exports;',
          'Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
        ].join('\n');
        const footer = 'return module.exports; } })';
        const wrapped = `${banner}\nexports.ok = 1;\n${footer}`;
        const parsed = await transform(wrapped, { loader: 'js' });
        eq(parsed.warnings.length, 0);
      }),
      { numRuns: PBT_RUNS },
    );
  });
});
