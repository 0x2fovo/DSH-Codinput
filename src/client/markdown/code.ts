/** 代码块高亮（highlight.js 常用语言子集 + 复制按钮事件委托；mermaid 转交 mermaid.ts）。 */
import hljs from 'highlight.js/lib/core';
import type { LanguageFn } from 'highlight.js';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import clojure from 'highlight.js/lib/languages/clojure';
import cmake from 'highlight.js/lib/languages/cmake';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import elixir from 'highlight.js/lib/languages/elixir';
import go from 'highlight.js/lib/languages/go';
import gradle from 'highlight.js/lib/languages/gradle';
import graphql from 'highlight.js/lib/languages/graphql';
import groovy from 'highlight.js/lib/languages/groovy';
import haskell from 'highlight.js/lib/languages/haskell';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import julia from 'highlight.js/lib/languages/julia';
import kotlin from 'highlight.js/lib/languages/kotlin';
import less from 'highlight.js/lib/languages/less';
import lua from 'highlight.js/lib/languages/lua';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import matlab from 'highlight.js/lib/languages/matlab';
import nginx from 'highlight.js/lib/languages/nginx';
import perl from 'highlight.js/lib/languages/perl';
import php from 'highlight.js/lib/languages/php';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import protobuf from 'highlight.js/lib/languages/protobuf';
import python from 'highlight.js/lib/languages/python';
import r from 'highlight.js/lib/languages/r';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scala from 'highlight.js/lib/languages/scala';
import scss from 'highlight.js/lib/languages/scss';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import vim from 'highlight.js/lib/languages/vim';
import wasm from 'highlight.js/lib/languages/wasm';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import type { Tokens } from 'marked';
import { t } from '../i18n';
import { copyTextToClipboard, escapeHtml, safeLanguageClass } from './heavy-shared';
import { renderMermaidBlock } from './mermaid';

for (const [name, def] of Object.entries<LanguageFn>({
  xml, css, scss, less, javascript, typescript, json, yaml, bash, shell, powershell, python, java, c, cpp, csharp,
  go, rust, kotlin, swift, ruby, php, sql, markdown, diff, dockerfile, ini, makefile, lua, r, perl, graphql,
  protobuf, plaintext, dart, scala, elixir, haskell, clojure, groovy, julia, matlab, nginx, vim, cmake, gradle, wasm,
})) {
  try { hljs.registerLanguage(name, def); } catch { /* ignore */ }
}

const LANGUAGE_ALIASES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  html: 'xml', htm: 'xml', svg: 'xml', vue: 'xml', md: 'markdown', yml: 'yaml', sh: 'bash', zsh: 'bash',
  ps1: 'powershell', pwsh: 'powershell', docker: 'dockerfile', make: 'makefile', 'c++': 'cpp', 'c#': 'csharp',
  cs: 'csharp', rs: 'rust', py: 'python', rb: 'ruby', kt: 'kotlin', jsx: 'javascript', mjs: 'javascript',
  cjs: 'javascript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', jsonc: 'json',
  text: 'plaintext', txt: 'plaintext', plain: 'plaintext',
});

export function resolveHighlightLanguage(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return '';
  const alias = Object.prototype.hasOwnProperty.call(LANGUAGE_ALIASES, normalized) ? LANGUAGE_ALIASES[normalized] : '';
  for (const candidate of [normalized, alias]) {
    if (!candidate) continue;
    try { if (hljs.getLanguage(candidate)) return candidate; } catch { /* ignore */ }
  }
  return '';
}

export interface CodeHighlightResult { html: string; language: string; known: boolean }

export function highlightCode(source: string, rawLanguage: string): CodeHighlightResult {
  const language = resolveHighlightLanguage(rawLanguage);
  if (!language) return { html: escapeHtml(source), language: '', known: false };
  try { return { html: hljs.highlight(source, { language, ignoreIllegals: true }).value, language, known: true }; }
  catch { return { html: escapeHtml(source), language, known: false }; }
}

export function renderCodeBlock(token: Tokens.Code): string {
  const source = typeof token.text === 'string' ? token.text : '';
  const requested = typeof token.lang === 'string' ? (token.lang.trim().split(/\s+/u)[0] ?? '') : '';
  if (requested.toLowerCase() === 'mermaid') return renderMermaidBlock(source);
  const res = highlightCode(source, requested);
  const copy = escapeHtml(t('umsg.copy'));
  const safeLang = res.language ? safeLanguageClass(res.language) : '';
  const cls = [res.known ? 'hljs' : '', safeLang ? `language-${safeLang}` : ''].filter(Boolean).join(' ');
  return (
    `<div class="dci-md-codeblock"><div class="dci-md-codebar"><span class="dci-md-codelang">${escapeHtml(requested || 'text')}</span>` +
    `<button type="button" class="dci-md-copy" title="${copy}"><span class="dci-md-copy-glyph" aria-hidden="true"></span>` +
    `<span class="dci-md-copy-text">${copy}</span></button></div>` +
    `<pre class="dci-md-pre"><code${cls ? ` class="${cls}"` : ''}>${res.html}</code></pre></div>\n`
  );
}

export function activateCodeBlocks(root: HTMLElement): (() => void) | undefined {
  if (!root.querySelector('.dci-md-copy')) return undefined;
  let disposed = false;
  const timers = new Map<HTMLButtonElement, number>();
  const onClick = (event: Event): void => {
    const btn = event.target instanceof Element ? event.target.closest('.dci-md-copy') : null;
    const code = btn instanceof HTMLButtonElement && root.contains(btn) ? btn.closest('.dci-md-codeblock')?.querySelector('code') : null;
    if (!code || !(btn instanceof HTMLButtonElement)) return;
    void copyTextToClipboard(code.textContent ?? '').then((ok) => {
      if (!ok || disposed || !btn.isConnected) return;
      const prev = timers.get(btn);
      if (prev !== undefined) window.clearTimeout(prev);
      const textEl = btn.querySelector('.dci-md-copy-text');
      const copyLabel = t('umsg.copy');
      btn.dataset.dciCopied = 'true';
      if (textEl) textEl.textContent = t('umsg.copied');
      timers.set(btn, window.setTimeout(() => {
        timers.delete(btn);
        if (disposed || !btn.isConnected) return;
        delete btn.dataset.dciCopied;
        if (textEl) textEl.textContent = copyLabel;
      }, 1200));
    });
  };
  root.addEventListener('click', onClick);
  return () => {
    disposed = true;
    root.removeEventListener('click', onClick);
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
  };
}
