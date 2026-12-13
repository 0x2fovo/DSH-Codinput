/** 用户消息 Markdown 装饰与 `@` / `/` 引用 chip 引擎。 */
import type { MutableRefObject } from 'react';
import { diagError } from '../diag';

const TRAILING_PUNCTUATION_RE = /[.,;:!?，。；：！？]+$/u;
const REF_TOKEN_RE = /(^|\s)(\/[\w-]+(?=\s|$)|@"[^"\n]+"|@[^\s]+)/gu;
const SVG_NS = 'http://www.w3.org/2000/svg';
const SKIP_CHIP_SEL = 'pre, code, a, svg, style, .katex, .dci-md-mermaid, .dci-md-codebar, .dci-umsg-chip';

export type ChipKind = 'session' | 'file' | 'folder' | 'slash';
export interface ChipRange { start: number; end: number; kind: ChipKind; label: string; display: string; clickable: boolean }
export interface ChipActions {
  openFile?: ((path: string) => void) | undefined;
  openSkill?: ((name: string) => void) | undefined;
  skillNames: readonly string[];
  referenceLabels: readonly string[];
}

export function sessionLabelRanges(text: string, labels: readonly string[]): ChipRange[] {
  const ranges: ChipRange[] = [];
  for (const raw of [...new Set(labels)].sort((a, b) => b.length - a.length)) {
    if (!raw) continue;
    const label = `@${raw}`;
    for (let start = text.indexOf(label); start >= 0; ) {
      const end = start + label.length;
      const ok =
        (start === 0 || /[\s(\[{"'（【「]/u.test(text[start - 1])) &&
        (end === text.length || /[\s.,;:!?，。；：！？)\]}"'）】」]/u.test(text[end]));
      if (ok) ranges.push({ start, end, kind: 'session', label, display: raw, clickable: false });
      start = text.indexOf(label, ok ? end : start + 1);
    }
  }
  return ranges;
}

export function genericTokenRanges(text: string, skillNames: readonly string[]): ChipRange[] {
  const ranges: ChipRange[] = [];
  REF_TOKEN_RE.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = REF_TOKEN_RE.exec(text)) !== null; ) {
    const start = m.index + m[1].length;
    const label = m[2].startsWith('@"') ? m[2] : m[2].replace(TRAILING_PUNCTUATION_RE, '');
    if (label.length <= 1) continue;
    if (label.startsWith('/')) {
      if (skillNames.includes(label.slice(1))) ranges.push({ start, end: start + label.length, kind: 'slash', label, display: label, clickable: true });
      continue;
    }
    const path = label.slice(1).replace(/^"|"$/gu, '');
    const segs = path.split(/[\\/]/u).filter(Boolean);
    ranges.push({ start, end: start + label.length, kind: path.endsWith('/') ? 'folder' : 'file', label, display: segs[segs.length - 1] ?? path, clickable: true });
  }
  return ranges;
}

const ICON_PATHS: Partial<Record<ChipKind, ReadonlyArray<readonly [string, boolean]>>> = {
  session: [
    ['M5 6.75H11', true], ['M5 9H8', true],
    ['M2.37067 11.2497C1.5872 9.89252 1.32042 8.29798 1.61945 6.7597C1.91847 5.22141 2.76317 3.84293 3.99801 2.87809C5.23285 1.91325 6.7747 1.427 8.33964 1.50888C9.90458 1.59076 11.3873 2.23526 12.5147 3.32369C13.6422 4.41232 14.3384 5.8717 14.4751 7.43304C14.6118 8.99438 14.1797 10.5525 13.2585 11.8205C12.3372 13.0885 10.9889 13.9809 9.4617 14.3334C8.18666 14.6277 6.8587 14.529 5.64964 14.0601C5.17095 13.8745 4.76937 13.4929 4.26509 13.3963C3.67389 13.2832 2.95232 13.5595 2.0377 14.3334', true],
  ],
  file: [
    ['M4.9375 5.90295H11.0625', true], ['M4.9375 9.02991H8.27841', true],
    ['M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V13.2246C13.9996 14.0489 13.3036 14.6738 12.5 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5ZM3.5 2.32617C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H12.5C12.8004 13.6738 12.9996 13.4489 13 13.2246V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5Z', false],
  ],
  folder: [
    ['M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z', true],
    ['M3.63501 7.66614H12.3647', true],
  ],
};

function chipElement(range: ChipRange, fromText = false): HTMLElement {
  const chip = document.createElement(range.clickable ? 'button' : 'span');
  if (range.clickable) chip.setAttribute('type', 'button');
  chip.className = 'dci-umsg-chip';
  chip.dataset.chip = range.kind;
  if (fromText) chip.dataset.dciTextChip = range.label;
  chip.title = range.label;
  const specs = ICON_PATHS[range.kind];
  if (specs) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of [['viewBox', '0 0 16 16'], ['fill', 'none'], ['aria-hidden', 'true'], ['class', 'dci-umsg-chipicon']]) svg.setAttribute(k, v);
    for (const [d, stroke] of specs) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute(stroke ? 'stroke' : 'fill', 'currentColor');
      svg.appendChild(p);
    }
    chip.appendChild(svg);
  }
  chip.appendChild(document.createTextNode(range.display));
  return chip;
}

export const chipClickGuard = (event: { detail: number; currentTarget: EventTarget | null }): boolean =>
  event.detail > 1 ||
  (event.detail !== 0 && event.currentTarget instanceof Node && event.currentTarget.ownerDocument?.getSelection()?.isCollapsed === false);

export function decorateUserMarkdownRoot(root: HTMLElement | null, actionsRef: MutableRefObject<ChipActions>): void {
  if (!root) return;
  try {
    const textChips = Array.from(root.querySelectorAll<HTMLElement>('.dci-umsg-chip[data-dci-text-chip]'));
    if (textChips.length) {
      for (const chip of textChips) chip.replaceWith(document.createTextNode(chip.dataset.dciTextChip ?? chip.title ?? ''));
      root.normalize();
    }
    for (const table of Array.from(root.querySelectorAll('table'))) {
      if (!table.parentElement || table.parentElement.classList.contains('dci-umsg-tscroll')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'dci-umsg-tscroll';
      table.parentElement.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
    for (const ph of Array.from(root.querySelectorAll('span[data-dci-wire]'))) {
      const label = ph.getAttribute('data-dci-wire') ?? '';
      ph.replaceWith(chipElement({ start: 0, end: 0, kind: 'session', label, display: label, clickable: false }));
    }
    const { skillNames, referenceLabels } = actionsRef.current;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const p = (n as Text).parentElement;
        return !p || p.closest(SKIP_CHIP_SEL) || !(n as Text).data.length ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Text[] = [];
    for (let cur = walker.nextNode(); cur; cur = walker.nextNode()) nodes.push(cur as Text);
    for (const node of nodes) {
      const ranges = [...sessionLabelRanges(node.data, referenceLabels), ...genericTokenRanges(node.data, skillNames)];
      if (!ranges.length) continue;
      ranges.sort((a, b) => a.start - b.start || (a.kind === 'session' ? 0 : 1) - (b.kind === 'session' ? 0 : 1) || b.end - a.end);
      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const r of ranges) {
        if (r.start < cursor) continue;
        if (r.start > cursor) frag.appendChild(document.createTextNode(node.data.slice(cursor, r.start)));
        frag.appendChild(chipElement(r, true));
        cursor = r.end;
      }
      if (!cursor) continue;
      if (cursor < node.data.length) frag.appendChild(document.createTextNode(node.data.slice(cursor)));
      node.parentNode?.replaceChild(frag, node);
    }
  } catch (error) { diagError('umsg.decorate', error); }
}

export function handleUserChipClick(
  event: { target: EventTarget | null; currentTarget: EventTarget | null; detail: number; preventDefault: () => void },
  actions: ChipActions,
): boolean {
  const target = event.target instanceof Element ? event.target.closest('.dci-umsg-chip') : null;
  if (!(target instanceof HTMLElement) || chipClickGuard(event)) return false;
  if (event.currentTarget instanceof Node && !event.currentTarget.contains(target)) return false;
  const kind = target.dataset.chip;
  const raw = target.dataset.dciTextChip ?? target.title ?? '';
  const arg = kind === 'slash'
    ? (raw.startsWith('/') ? raw.slice(1) : (target.textContent ?? '').replace(/^\//u, ''))
    : kind === 'file' && raw.startsWith('@') ? raw.slice(1).replace(/^"|"$/gu, '') : '';
  const fn = kind === 'slash' ? actions.openSkill : kind === 'file' ? actions.openFile : undefined;
  if (!arg || typeof fn !== 'function') return false;
  event.preventDefault();
  fn(arg);
  return true;
}
