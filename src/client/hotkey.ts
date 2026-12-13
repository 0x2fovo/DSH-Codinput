/** 快捷键解析、规范化、事件匹配、冲突检测与展示格式化（`mod` 表示 Cmd/Ctrl 任一）。 */
const MODIFIERS = new Set(['ctrl', 'alt', 'shift', 'meta', 'mod']);
const MODIFIER_ORDER = ['ctrl', 'alt', 'shift', 'meta'] as const;
const NAMED_KEY = /^[a-z][a-z0-9]{0,31}$/;
const IGNORED_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS', 'CapsLock', 'Dead', 'Process', 'Unidentified',
]);
const PRETTY_TOKENS: Readonly<Record<string, string>> = {
  ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Cmd', mod: 'Ctrl/Cmd',
  enter: 'Enter', tab: 'Tab', space: 'Space', escape: 'Esc', backspace: 'Backspace', delete: 'Delete',
  arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', plus: '+',
};

interface ParsedCombo {
  readonly ctrl: boolean; readonly alt: boolean; readonly shift: boolean;
  readonly meta: boolean; readonly mod: boolean; readonly key: string;
}

const parsedCache = new Map<string, ParsedCombo>();
const normalizeKeyName = (raw: string): string => (raw === ' ' ? 'space' : raw === '+' ? 'plus' : raw.toLowerCase());
const isKeyToken = (t: string): boolean => (t.length === 1 ? /[^\s+]/.test(t) : NAMED_KEY.test(t));

export function isValidHotkey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  const tokens = value.toLowerCase().split('+');
  const unique = new Set(tokens);
  if (unique.size !== tokens.length || tokens.some((t) => t.length === 0)) return false;
  const keys = tokens.filter((t) => !MODIFIERS.has(t));
  if (keys.length !== 1 || !isKeyToken(keys[0])) return false;
  return !(unique.has('mod') && (unique.has('ctrl') || unique.has('meta')));
}

export function normalizeHotkey(combo: string): string {
  const tokens = combo.toLowerCase().split('+').filter(Boolean);
  const mods = MODIFIER_ORDER.filter((m) => tokens.includes(m));
  const key = tokens.find((t) => !MODIFIERS.has(t));
  return [...mods, ...(tokens.includes('mod') ? ['mod'] : []), ...(key !== undefined ? [key] : [])].join('+');
}

export function comboFromEventLike(
  flags: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean },
  key: string,
): string {
  const mods = MODIFIER_ORDER.filter((m) => flags[`${m}Key`]);
  return [...mods, normalizeKeyName(key)].join('+');
}

export const comboFromEvent = (event: KeyboardEvent): string | null =>
  !event.key || IGNORED_KEYS.has(event.key) ? null : comboFromEventLike(event, event.key);

function parseCombo(combo: string): ParsedCombo {
  const cached = parsedCache.get(combo);
  if (cached !== undefined) return cached;
  const tokens = new Set(combo.toLowerCase().split('+').filter(Boolean));
  const parsed: ParsedCombo = {
    ctrl: tokens.has('ctrl'), alt: tokens.has('alt'), shift: tokens.has('shift'),
    meta: tokens.has('meta'), mod: tokens.has('mod'),
    key: [...tokens].filter((t) => !MODIFIERS.has(t)).join('+'),
  };
  if (parsedCache.size > 64) parsedCache.clear();
  parsedCache.set(combo, parsed);
  return parsed;
}

export function matchEvent(combo: string, event: KeyboardEvent): boolean {
  const c = parseCombo(combo);
  if (!c.key || c.key !== normalizeKeyName(event.key)) return false;
  if (c.mod) return (event.ctrlKey || event.metaKey) && event.altKey === c.alt && event.shiftKey === c.shift;
  return event.ctrlKey === c.ctrl && event.altKey === c.alt && event.shiftKey === c.shift && event.metaKey === c.meta;
}

export function hotkeysConflict(a: string, b: string): boolean {
  const pa = parseCombo(a);
  const pb = parseCombo(b);
  if (!pa.key || pa.key !== pb.key || pa.alt !== pb.alt || pa.shift !== pb.shift) return false;
  if (pa.mod && pb.mod) return true;
  if (pa.mod) return pb.ctrl || pb.meta;
  if (pb.mod) return pa.ctrl || pa.meta;
  return pa.ctrl === pb.ctrl && pa.meta === pb.meta;
}

export function formatCombo(combo: string): string {
  return combo.split('+').filter(Boolean).map((raw) => {
    const token = raw.toLowerCase();
    return PRETTY_TOKENS[token] ?? (token.length === 1 ? token.toUpperCase() : token[0].toUpperCase() + token.slice(1));
  }).join(' + ');
}
