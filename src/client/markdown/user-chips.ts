/**
 * 用户消息 Markdown 装饰与 `@` / `/` 引用 chip 引擎（官方 projectUserText 行为复刻）：
 * - 纯 range 计算：`sessionLabelRanges` / `genericTokenRanges`
 * - DOM 后处理：`decorateUserMarkdownRoot`（表格滚动壳、`data-dci-wire` 占位替换、文本 chip 拆换与可逆还原）
 * - 委托点击：`handleUserChipClick` + `chipClickGuard`
 */

import type { MutableRefObject } from 'react';
import { diagError } from '../diag';

/** 裸 @token / /token 允许携带的句尾标点（官方 TRAILING_PUNCTUATION_RE）。 */
const TRAILING_PUNCTUATION_RE = /[.,;:!?，。；：！？]+$/u;
/** 通用引用 token：/指令、@"带空格路径"、@路径（官方正则）。 */
const REF_TOKEN_RE = /(^|\s)(\/[\w-]+(?=\s|$)|@"[^"\n]+"|@[^\s]+)/gu;

export type ChipKind = 'session' | 'file' | 'folder' | 'slash';

export interface ChipRange {
  start: number;
  end: number;
  kind: ChipKind;
  /** 原样 label（含 @ 或 /，title 用）。 */
  label: string;
  display: string;
  clickable: boolean;
}

export interface ChipActions {
  openFile?: ((path: string) => void) | undefined;
  openSkill?: ((name: string) => void) | undefined;
  skillNames: readonly string[];
  referenceLabels: readonly string[];
}

export function sessionLabelRanges(text: string, labels: readonly string[]): ChipRange[] {
  const ranges: ChipRange[] = [];
  for (const rawLabel of [...new Set(labels)].sort((a, b) => b.length - a.length)) {
    if (rawLabel === '') continue;
    const label = `@${rawLabel}`;
    let start = text.indexOf(label);
    while (start >= 0) {
      const end = start + label.length;
      const beforeOk = start === 0 || /[\s(\[{"'（【「]/u.test(text[start - 1]);
      const afterOk = end === text.length || /[\s.,;:!?，。；：！？)\]}"'）】」]/u.test(text[end]);
      if (beforeOk && afterOk) {
        ranges.push({ start, end, kind: 'session', label, display: rawLabel, clickable: false });
        start = text.indexOf(label, end);
      } else {
        start = text.indexOf(label, start + 1);
      }
    }
  }
  return ranges;
}

export function genericTokenRanges(text: string, skillNames: readonly string[]): ChipRange[] {
  const ranges: ChipRange[] = [];
  REF_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REF_TOKEN_RE.exec(text)) !== null) {
    const tokenStart = m.index + m[1].length;
    const raw = m[2];
    const label = raw.startsWith('@"') ? raw : raw.replace(TRAILING_PUNCTUATION_RE, '');
    if (label.length <= 1) continue;
    if (label.startsWith('/')) {
      if (!skillNames.includes(label.slice(1))) continue;
      ranges.push({ start: tokenStart, end: tokenStart + label.length, kind: 'slash', label, display: label, clickable: true });
      continue;
    }
    const path = label.slice(1).replace(/^"|"$/gu, '');
    const kind: ChipKind = path.endsWith('/') ? 'folder' : 'file';
    const segments = path.split(/[\\/]/u).filter(Boolean);
    const display = segments[segments.length - 1] ?? path;
    ranges.push({ start: tokenStart, end: tokenStart + label.length, kind, label, display, clickable: true });
  }
  return ranges;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgPath(d: string, stroke: boolean): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute(stroke ? 'stroke' : 'fill', 'currentColor');
  return path;
}

function refIconSvg(kind: ChipKind): SVGSVGElement | null {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'dci-umsg-chipicon');
  if (kind === 'session') {
    svg.appendChild(svgPath('M5 6.75H11', true));
    svg.appendChild(svgPath('M5 9H8', true));
    svg.appendChild(
      svgPath(
        'M2.37067 11.2497C1.5872 9.89252 1.32042 8.29798 1.61945 6.7597C1.91847 5.22141 2.76317 3.84293 3.99801 2.87809C5.23285 1.91325 6.7747 1.427 8.33964 1.50888C9.90458 1.59076 11.3873 2.23526 12.5147 3.32369C13.6422 4.41232 14.3384 5.8717 14.4751 7.43304C14.6118 8.99438 14.1797 10.5525 13.2585 11.8205C12.3372 13.0885 10.9889 13.9809 9.4617 14.3334C8.18666 14.6277 6.8587 14.529 5.64964 14.0601C5.17095 13.8745 4.76937 13.4929 4.26509 13.3963C3.67389 13.2832 2.95232 13.5595 2.0377 14.3334',
        true,
      ),
    );
    return svg;
  }
  if (kind === 'file') {
    svg.appendChild(svgPath('M4.9375 5.90295H11.0625', true));
    svg.appendChild(svgPath('M4.9375 9.02991H8.27841', true));
    svg.appendChild(
      svgPath(
        'M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V13.2246C13.9996 14.0489 13.3036 14.6738 12.5 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5ZM3.5 2.32617C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H12.5C12.8004 13.6738 12.9996 13.4489 13 13.2246V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5Z',
        false,
      ),
    );
    return svg;
  }
  if (kind === 'folder') {
    svg.appendChild(
      svgPath(
        'M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z',
        true,
      ),
    );
    svg.appendChild(svgPath('M3.63501 7.66614H12.3647', true));
    return svg;
  }
  return null;
}

/** 官方点击守卫：双击与按住划选不触发（避免打断复制选区）。 */
export function chipClickGuard(event: { detail: number; currentTarget: EventTarget | null }): boolean {
  if (event.detail > 1) return true;
  const target = event.currentTarget;
  if (event.detail !== 0 && target instanceof Node) {
    const doc = target.ownerDocument;
    if (doc?.getSelection()?.isCollapsed === false) return true;
  }
  return false;
}

function chipElement(range: ChipRange, fromText = false): HTMLElement {
  // 官方 projectUserText：只有 file 与 /skill 可点（folder / session 是纯 span）；
  // 统一走 .dci-md 根事件委托读取 actionsRef.current，回调后到时立即生效。
  const chip = document.createElement(range.clickable ? 'button' : 'span');
  if (range.clickable) chip.setAttribute('type', 'button');
  chip.className = 'dci-umsg-chip';
  chip.dataset.chip = range.kind;
  if (fromText) chip.dataset.dciTextChip = range.label;
  chip.title = range.label;
  const icon = refIconSvg(range.kind);
  if (icon) chip.appendChild(icon);
  chip.appendChild(document.createTextNode(range.display));
  return chip;
}

/** 官方排序轴：start 升序 → session 先于 generic → 更长者先。 */
function rangeRank(range: ChipRange): number {
  return range.kind === 'session' ? 0 : 1;
}

/** 把一段文本按 ranges 切开，plain 部分留原文本节点，token 位换成 chip 元素。 */
function splitTextNode(node: Text, ranges: ChipRange[]): void {
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) fragment.appendChild(document.createTextNode(node.data.slice(cursor, range.start)));
    fragment.appendChild(chipElement(range, true));
    cursor = range.end;
  }
  if (cursor < node.data.length) fragment.appendChild(document.createTextNode(node.data.slice(cursor)));
  node.parentNode?.replaceChild(fragment, node);
}

/** 还原先前由文本节点拆出的 chip，确保 referenceLabels/skillNames 后到时能完整重匹配（如 @Session Name）。 */
function unwrapTextChips(root: HTMLElement): void {
  const chips = Array.from(root.querySelectorAll<HTMLElement>('.dci-umsg-chip[data-dci-text-chip]'));
  if (chips.length === 0) return;
  for (const chip of chips) {
    const raw = chip.dataset.dciTextChip ?? chip.title ?? '';
    chip.replaceWith(document.createTextNode(raw));
  }
  root.normalize();
}

function chipTextNodes(root: HTMLElement, actions: ChipActions): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node: Node): number {
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      // 代码/链接/数学公式/Mermaid 图表/代码块头栏里不做 chip（改写内容会破坏渲染 DOM）。
      if (parent.closest('pre, code, a, svg, style, .katex, .dci-md-mermaid, .dci-md-codebar, .dci-umsg-chip')) {
        return NodeFilter.FILTER_REJECT;
      }
      return (node as Text).data.length === 0 ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  const { skillNames, referenceLabels } = actions;
  for (const node of nodes) {
    const ranges = [
      ...sessionLabelRanges(node.data, referenceLabels),
      ...genericTokenRanges(node.data, skillNames),
    ];
    if (ranges.length === 0) continue;
    ranges.sort((a, b) => a.start - b.start || rangeRank(a) - rangeRank(b) || b.end - a.end);
    const picked: ChipRange[] = [];
    let cursor = 0;
    for (const range of ranges) {
      if (range.start < cursor) continue;
      picked.push(range);
      cursor = range.end;
    }
    if (picked.length === 0) continue;
    splitTextNode(node, picked);
  }
}

/** innerHTML 落地后的用户消息 DOM 后处理：表格出滚动壳、线格式占位与 @/// token 换 chip。 */
export function decorateUserMarkdownRoot(root: HTMLElement | null, actionsRef: MutableRefObject<ChipActions>): void {
  if (!root) return;
  try {
    unwrapTextChips(root);
    for (const table of Array.from(root.querySelectorAll('table'))) {
      const parent = table.parentElement;
      if (!parent || parent.classList.contains('dci-umsg-tscroll')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'dci-umsg-tscroll';
      parent.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
    for (const placeholder of Array.from(root.querySelectorAll('span[data-dci-wire]'))) {
      const label = placeholder.getAttribute('data-dci-wire') ?? '';
      placeholder.replaceWith(chipElement({ start: 0, end: 0, kind: 'session', label, display: label, clickable: false }));
    }
    chipTextNodes(root, actionsRef.current);
  } catch (error) {
    diagError('umsg.decorate', error);
  }
}

/** `.dci-md` 根上的 chip 委托点击处理（读取 `actionsRef.current`）。 */
export function handleUserChipClick(
  event: {
    target: EventTarget | null;
    currentTarget: EventTarget | null;
    detail: number;
    preventDefault: () => void;
  },
  actions: ChipActions,
): boolean {
  const target = event.target instanceof Element ? event.target.closest('.dci-umsg-chip') : null;
  if (!(target instanceof HTMLElement)) return false;
  if (event.currentTarget instanceof Node && !event.currentTarget.contains(target)) return false;
  if (chipClickGuard(event)) return false;
  const kind = target.dataset.chip;
  const rawLabel = target.dataset.dciTextChip ?? target.title ?? '';
  if (kind === 'slash') {
    const name = rawLabel.startsWith('/') ? rawLabel.slice(1) : (target.textContent ?? '').replace(/^\//u, '');
    if (name !== '' && typeof actions.openSkill === 'function') {
      event.preventDefault();
      actions.openSkill(name);
      return true;
    }
    return false;
  }
  if (kind === 'file') {
    const path = rawLabel.startsWith('@') ? rawLabel.slice(1).replace(/^"|"$/gu, '') : '';
    if (path !== '' && typeof actions.openFile === 'function') {
      event.preventDefault();
      actions.openFile(path);
      return true;
    }
  }
  return false;
}
