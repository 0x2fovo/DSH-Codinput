/** KaTeX 数学公式：marked 占位扩展 + activateMath 同步替换（离线字体 CSS 懒注入）。 */
import katex from 'katex';
import type { TokenizerAndRendererExtension, Tokens } from 'marked';
import katexCss from 'virtual:katex-css';
import { decodeBase64Utf8, encodeBase64Utf8 } from './heavy-shared';

const KATEX_STYLE_ID = 'dci-md-katex-css';
const BLOCK_SINGLE = /^ {0,3}\$\$[ \t]*([^\n$]+?)[ \t]*\$\$[ \t]*(?:\n|$)/u;
const BLOCK_MULTI = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n|$)/u;
const INLINE_RE = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/u;

export const getKatexCss = (): string => (typeof katexCss === 'string' ? katexCss : '');

export function ensureKatexCss(): void {
  if (typeof document === 'undefined' || typeof katexCss !== 'string' || !katexCss) return;
  const existing = document.getElementById(KATEX_STYLE_ID);
  if (existing) {
    if (existing.textContent !== katexCss) existing.textContent = katexCss;
    return;
  }
  const style = document.createElement('style');
  style.id = KATEX_STYLE_ID;
  style.textContent = katexCss;
  const pluginStyle = document.getElementById('dsh-codinput-styles');
  if (pluginStyle?.parentNode) pluginStyle.parentNode.insertBefore(style, pluginStyle);
  else document.head?.appendChild(style);
}

export const disposeKatexCss = (): void => {
  if (typeof document !== 'undefined') document.getElementById(KATEX_STYLE_ID)?.remove();
};

const placeholder = (tex: string, display: boolean): string =>
  `<${display ? 'div' : 'span'} class="dci-md-math-${display ? 'block' : 'inline'}" data-dci-md-math="${encodeBase64Utf8(tex)}" data-dci-md-display="${display ? '1' : '0'}"></${display ? 'div' : 'span'}>`;
const idxOf = (needle: string) => (src: string): number | undefined => {
  const i = src.indexOf(needle);
  return i < 0 ? undefined : i;
};

export const mathMarkedExtensions: TokenizerAndRendererExtension[] = [
  {
    name: 'dciBlockMath', level: 'block', start: idxOf('$$'),
    tokenizer(src: string): Tokens.Generic | undefined {
      const m = BLOCK_SINGLE.exec(src) ?? BLOCK_MULTI.exec(src);
      const tex = m?.[1].trim() ?? '';
      return m && tex ? { type: 'dciBlockMath', raw: m[0], text: tex } : undefined;
    },
    renderer: (token: Tokens.Generic) => `${placeholder(String(token['text'] ?? ''), true)}\n`,
  },
  {
    name: 'dciInlineMath', level: 'inline', start: idxOf('$'),
    tokenizer(src: string): Tokens.Generic | undefined {
      const m = INLINE_RE.exec(src);
      return m && m[1].trim() ? { type: 'dciInlineMath', raw: m[0], text: m[1] } : undefined;
    },
    renderer: (token: Tokens.Generic) => placeholder(String(token['text'] ?? ''), false),
  },
];

export function activateMath(root: HTMLElement): void {
  const nodes = root.querySelectorAll<HTMLElement>('[data-dci-md-math]');
  if (!nodes.length) return;
  ensureKatexCss();
  for (const node of nodes) {
    if (node.classList.contains('dci-md-math-rendered') || node.classList.contains('dci-md-math-error')) continue;
    const tex = decodeBase64Utf8(node.getAttribute('data-dci-md-math') ?? '');
    try {
      node.innerHTML = katex.renderToString(tex, {
        displayMode: node.getAttribute('data-dci-md-display') === '1',
        throwOnError: true, trust: false, strict: false, output: 'htmlAndMathml',
      });
      node.classList.add('dci-md-math-rendered');
    } catch (error) {
      try {
        node.classList.add('dci-md-math-error');
        node.textContent = tex;
        node.setAttribute('title', error instanceof Error ? error.message : String(error));
      } catch { /* keep React tree safe */ }
    }
  }
}
