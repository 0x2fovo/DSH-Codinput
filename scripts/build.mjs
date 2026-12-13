/** 客户端产物构建：esbuild bundle + cjs，包成 window.__ModuleLoader__.load（--dev 启用未压缩 + inline sourcemap）。 */
import { execFileSync } from 'node:child_process';
import { build, transform } from 'esbuild';
import { mkdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dev = process.argv.includes('--dev');
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
const libDir = join(rootDir, 'lib');
const clientOutFile = join(libDir, 'client.js');
const katexDistDir = join(rootDir, 'node_modules', 'katex', 'dist');
const mermaidDistDir = join(rootDir, 'node_modules', 'mermaid', 'dist');
const ALLOWED_EXTERNAL_REQUIRES = new Set(['react', 'react-dom', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives']);
const MAX_RELEASE_BUNDLE_BYTES = 4 * 1024 * 1024;

// ---- plugin 1：KaTeX CSS + woff2 字体离线内联 ----
const KATEX_CSS_PATH = join(katexDistDir, 'katex.min.css');
const KATEX_FONTS_DIR = join(katexDistDir, 'fonts');
const KATEX_WOFF2_URL = /url\((["']?)fonts\/([A-Za-z0-9_.-]+\.woff2)\1\)/g;
const KATEX_WOFF_TTF_FALLBACK = /,url\((["']?)fonts\/[A-Za-z0-9_.-]+\.(?:woff|ttf)\1\)\s*format\((["']?)(?:woff|truetype)\2\)/g;

function renderKatexCss() {
  const missing = [];
  let inlined = 0;
  let css = readFileSync(KATEX_CSS_PATH, 'utf8').replace(KATEX_WOFF2_URL, (match, _q, file) => {
    const fontPath = join(KATEX_FONTS_DIR, file);
    if (!existsSync(fontPath)) { missing.push(file); return match; }
    inlined += 1;
    return `url(data:font/woff2;base64,${readFileSync(fontPath).toString('base64')})`;
  });
  css = css.replace(KATEX_WOFF_TTF_FALLBACK, '');
  const leftover = [...css.matchAll(/url\((["']?)fonts\/([^)'"]+)\1\)/g)].map((m) => m[2]);
  if (missing.length) throw new Error(`[katex-css-inline] 缺少 woff2 字体文件：${missing.join(', ')}`);
  if (leftover.length) throw new Error(`[katex-css-inline] 仍有未内联的字体引用：${leftover.slice(0, 5).join(', ')}`);
  if (!inlined) throw new Error('[katex-css-inline] 未替换到任何 woff2 字体（KaTeX 版本/目录结构变化？）');
  console.log(`[dsh-codinput] KaTeX CSS 内联 ${inlined} 个 woff2 字体 → ${(css.length / 1024).toFixed(0)} KiB（无运行时网络请求）`);
  return css;
}

export function createKatexCssPlugin() {
  return {
    name: 'katex-css-inline',
    setup(buildApi) {
      buildApi.onResolve({ filter: /^virtual:katex-css$/ }, () => ({ path: 'katex-css', namespace: 'virtual-katex' }));
      buildApi.onLoad({ filter: /.*/, namespace: 'virtual-katex' }, () => ({
        contents: `export default ${JSON.stringify(renderKatexCss())};`, loader: 'js', watchFiles: [KATEX_CSS_PATH, KATEX_FONTS_DIR],
      }));
    },
  };
}

// ---- plugin 2：Mermaid 图类型裁剪 + ELK/cose 布局移除 ----
const MERMAID_KEEP = new Set([
  'flowchart-v2', 'flowchart-elk', 'sequence', 'classDiagram', 'stateDiagram', 'er',
  'gantt', 'pie', 'journey', 'gitGraph', 'info', 'mindmap', 'timeline',
]);
const MERMAID_CORE_ENTRY = join(mermaidDistDir, 'mermaid.core.mjs');
const MERMAID_CHUNKS_DIR = join(mermaidDistDir, 'chunks', 'mermaid.core');
const MERMAID_LAYOUT_SWITCH = '...true ? [';

function findMermaidLayoutChunk() {
  const matches = readdirSync(MERMAID_CHUNKS_DIR)
    .filter((name) => name.endsWith('.mjs'))
    .map((name) => { const full = join(MERMAID_CHUNKS_DIR, name); return { name, full, source: readFileSync(full, 'utf8') }; })
    .filter((c) => c.source.includes(MERMAID_LAYOUT_SWITCH) || c.source.includes('elkLayoutLoaders'));
  if (matches.length !== 1) {
    throw new Error(`[mermaid-trim] 期望找到唯一布局 chunk，实际找到 ${matches.length} 个（${matches.map((m) => m.name).join(', ')}）`);
  }
  const match = matches[0];
  if (!match.source.includes('elkLayoutLoaders')) throw new Error(`[mermaid-trim] 布局 chunk ${match.name} 缺少 elkLayoutLoaders 标记`);
  const switchCount = match.source.split(MERMAID_LAYOUT_SWITCH).length - 1;
  if (switchCount !== 1) {
    throw new Error(`[mermaid-trim] 布局 chunk ${match.name} 期望含 1 处 \`${MERMAID_LAYOUT_SWITCH}\`，实际找到 ${switchCount} 处`);
  }
  return match;
}

function readMermaidDiagramChunks() {
  const lines = readFileSync(MERMAID_CORE_ENTRY, 'utf8').split('\n'), byFile = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    const imported = /await import\("\.\/chunks\/mermaid\.core\/([^"]+)\.mjs"\)/.exec(lines[i]);
    if (!imported) continue;
    let diagramId = null;
    for (let back = i; back >= Math.max(0, i - 25) && !diagramId; back -= 1) {
      diagramId = /^var id\d* = "([^"]+)"/.exec(lines[back])?.[1] ?? null;
    }
    if (!diagramId) throw new Error(`[mermaid-trim] 第 ${i + 1} 行无法解析 "${imported[1]}.mjs" 的 diagramId`);
    const file = `${imported[1]}.mjs`;
    if (!byFile.has(file)) byFile.set(file, new Set());
    byFile.get(file).add(diagramId);
  }
  return byFile;
}

export function createMermaidTrimPlugin() {
  const chunkIds = readMermaidDiagramChunks();
  const knownIds = new Set([...chunkIds.values()].flatMap((ids) => [...ids]));
  for (const wanted of MERMAID_KEEP) {
    if (!knownIds.has(wanted)) throw new Error(`[mermaid-trim] 内置图类型 "${wanted}" 找不到对应 chunk`);
  }
  const layoutChunk = findMermaidLayoutChunk();
  const layoutFileFilter = new RegExp(`${layoutChunk.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  let patchedLayout = null;
  return {
    name: 'mermaid-trim',
    setup(buildApi) {
      buildApi.onResolve({ filter: /chunks[\\/]mermaid\.core[\\/][^\\/]+\.mjs$/ }, (args) => {
        const file = basename(args.path), ids = chunkIds.get(file);
        if (!ids || [...ids].some((id) => MERMAID_KEEP.has(id))) return undefined;
        return { path: `stub:${file}`, namespace: 'mermaid-trim-stub' };
      });
      buildApi.onLoad({ filter: /.*/, namespace: 'mermaid-trim-stub' }, () => ({ contents: 'export const diagram = undefined;', loader: 'js' }));
      buildApi.onLoad({ filter: layoutFileFilter }, () => {
        if (patchedLayout === null) {
          patchedLayout = layoutChunk.source.replace(MERMAID_LAYOUT_SWITCH, '...false ? [');
          console.log(`[dsh-codinput] Mermaid 裁剪：移除 ${layoutChunk.name} 中的 ELK/cose-bilkent 布局 loader（省 ~2MB）`);
        }
        return { contents: patchedLayout, loader: 'js', resolveDir: dirname(layoutChunk.full), watchFiles: [layoutChunk.full] };
      });
      console.log(`[dsh-codinput] Mermaid 裁剪：内置 ${MERMAID_KEEP.size} 种图类型，stub ${knownIds.size - MERMAID_KEEP.size} 种（入口共 ${knownIds.size} 种）`);
    },
  };
}

// ---- plugin 3：内联 CSS 模板字符串构建期压缩 ----
const CSS_TEMPLATE_TARGETS = [
  ['src/client/styles.ts', 'export const CSS = '],
  ['src/client/markdown/styles.ts', 'export const markdownStyles = '],
  ['src/client/markdown/heavy.ts', 'export const heavyMarkdownStyles = '],
];
const TPL_ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '\\': '\\', '`': '`', $: '$', 0: '\0' };

function unescapeTemplateLiteral(raw) {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\\(\n|x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[0-7]{1,3}|[\s\S])/g, (_, esc) => {
      if (esc === '\n') return '';
      if (esc in TPL_ESC) return TPL_ESC[esc];
      if (esc[0] === 'x' || (esc[0] === 'u' && esc[1] !== '{')) return String.fromCharCode(parseInt(esc.slice(1), 16));
      if (esc.startsWith('u{')) return String.fromCodePoint(parseInt(esc.slice(2, -1), 16));
      return /^[0-7]+$/.test(esc) ? String.fromCharCode(parseInt(esc, 8)) : esc;
    });
}

export function createCssMinifyPlugin({ minify = true } = {}) {
  return {
    name: 'css-template-minify',
    setup(buildApi) {
      if (!minify) return;
      buildApi.onLoad({ filter: /src[\\/]client[\\/](?:styles|markdown[\\/](?:styles|heavy))\.ts$/ }, async (args) => {
        const hit = CSS_TEMPLATE_TARGETS.find(([suffix]) => args.path.replace(/\\/g, '/').endsWith(suffix));
        if (!hit) return undefined;
        const [fileSuffix, binding] = hit, source = readFileSync(args.path, 'utf8'), marker = `${binding}\``;
        const startIdx = source.indexOf(marker);
        if (startIdx < 0) throw new Error(`[css-template-minify] 在 ${fileSuffix} 中找不到 \`${marker}\``);
        const cssStart = startIdx + marker.length;
        let cursor = cssStart;
        while (cursor < source.length && source[cursor] !== '`') {
          if (source[cursor] === '\\') cursor += 2;
          else if (source[cursor] === '$' && source[cursor + 1] === '{') {
            throw new Error(`[css-template-minify] ${fileSuffix} 中的 CSS 模板包含动态插值，拒绝静态压缩`);
          } else cursor += 1;
        }
        if (cursor >= source.length) throw new Error(`[css-template-minify] ${fileSuffix} 中的 CSS 模板未闭合`);
        const rawCss = unescapeTemplateLiteral(source.slice(cssStart, cursor));
        const result = await transform(rawCss, { loader: 'css', minify: true });
        if (result.warnings.length) {
          throw new Error(`[css-template-minify] ${fileSuffix} CSS 警告：${result.warnings.map((w) => w.text).join('; ')}`);
        }
        console.log(`[dsh-codinput] CSS 压缩 ${fileSuffix}：${(rawCss.length / 1024).toFixed(1)} → ${(result.code.length / 1024).toFixed(1)} KiB`);
        return {
          contents: `${source.slice(0, startIdx)}${binding}${JSON.stringify(result.code)}${source.slice(cursor + 1)}`,
          loader: 'ts', resolveDir: dirname(args.path), watchFiles: [args.path],
        };
      });
    },
  };
}

// ---- 构建与自检 ----
export async function main() {
  await mkdir(libDir, { recursive: true });
  await build({
    entryPoints: [join(rootDir, 'src/client/index.tsx')], outfile: clientOutFile, absWorkingDir: rootDir,
    bundle: true, format: 'cjs', platform: 'browser', target: 'es2021', jsx: 'automatic',
    minify: !dev, sourcemap: dev ? 'inline' : false, legalComments: 'none',
    external: ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'],
    plugins: [createKatexCssPlugin(), createMermaidTrimPlugin(), createCssMinifyPlugin({ minify: !dev })],
    banner: {
      js: [
        `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
        'var module = { exports: {} };', 'var exports = module.exports;',
        'Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
      ].join('\n'),
    },
    footer: { js: 'return module.exports; } })' },
  });

  try {
    execFileSync(process.execPath, ['--check', clientOutFile], { stdio: 'pipe' });
    console.log('[dsh-codinput] 自检：node --check lib/client.js → OK');
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err ? Buffer.from(err.stderr).toString('utf8') : String(err);
    throw new Error(`[dsh-codinput] 产物语法校验失败（node --check lib/client.js）：\n${stderr.slice(0, 2000)}`);
  }

  const emitted = readdirSync(libDir).filter((name) => name !== 'index.js').sort();
  if (emitted.length !== 1 || emitted[0] !== 'client.js') {
    throw new Error(`[dsh-codinput] 产物文件校验失败：lib/ 下应只有 client.js，实际为 ${emitted.join(', ')}`);
  }
  const unexpectedReqs = new Set(
    [...readFileSync(clientOutFile, 'utf8').matchAll(/(?<![.\w$])require\((["'])([^"']+)\1\)/g)]
      .map((m) => m[2]).filter((spec) => !ALLOWED_EXTERNAL_REQUIRES.has(spec)),
  );
  if (unexpectedReqs.size) throw new Error(`[dsh-codinput] 产物含未授权的外部 require：${[...unexpectedReqs].join(', ')}`);

  const { size } = await stat(clientOutFile);
  if (!dev && size > MAX_RELEASE_BUNDLE_BYTES) {
    throw new Error(`[dsh-codinput] 发布产物体积 ${(size / 1024).toFixed(0)} KiB 超出预算 ${(MAX_RELEASE_BUNDLE_BYTES / 1024).toFixed(0)} KiB`);
  }
  console.log(`[dsh-codinput] built lib/client.js (${dev ? 'dev：未压缩 + 内联 sourcemap' : '发布：压缩、无 sourcemap'}) — ${(size / 1024).toFixed(0)} KiB`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
const realOrSelf = (target) => { try { return realpathSync(target); } catch { return target; } };
if (invokedPath !== '' && realOrSelf(invokedPath) === realOrSelf(fileURLToPath(import.meta.url))) await main();
