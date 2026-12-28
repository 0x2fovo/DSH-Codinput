/** 字体管理：CSS font-family 清洗/栈构建、Canvas 可用性检测、本机扫描、本地字体导入与 CSS 变量同步。 */
import { useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';
import { t, type I18nKey } from './i18n';

export const DEFAULT_FONT_FALLBACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
export const DEFAULT_FONT_FAMILY = `'JetBrains Mono', ${DEFAULT_FONT_FALLBACK}`;
export const FONT_FAMILY_MAX = 256;
export const FONT_SIZE_DEFAULT = 13;
export const FONT_SIZE_MIN = 11;
export const FONT_SIZE_MAX = 24;
export const CUSTOM_FONT_MAX_BYTES = 16 * 1024 * 1024;
const FONT_FILE_EXT_RE = /\.(woff2|ttf|otf)$/i;

export interface FontPreset { readonly id: string; readonly label: string; readonly family: string; readonly category: 'code' | 'cjk' | 'system' }
const CJK_PRESETS = new Set(['Maple Mono NF CN', 'Sarasa Mono SC', 'LXGW WenKai Mono']);
export const FONT_PRESETS: readonly FontPreset[] = Object.freeze([
  'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Cascadia Mono', 'Maple Mono', 'Maple Mono NF CN',
  'Sarasa Mono SC', 'LXGW WenKai Mono', 'Iosevka', 'Geist Mono', 'Commit Mono', 'Monaspace Neon',
  'SF Mono', 'Menlo', 'Consolas', 'System Monospace',
].map((label): FontPreset => ({
  id: label.toLowerCase().replace(/\s+/g, '-'),
  label,
  family: label === 'System Monospace' ? '' : label,
  category: label === 'System Monospace' ? 'system' : CJK_PRESETS.has(label) ? 'cjk' : 'code',
})));
export const CSS_GENERIC_FAMILIES = new Set<string>(
  'serif sans-serif monospace cursive fantasy system-ui ui-serif ui-sans-serif ui-monospace ui-rounded math emoji fangsong'.split(' '),
);
export const CSS_RESERVED_KEYWORDS = new Set<string>(
  'initial inherit unset revert revert-layer default'.split(' '),
);
const SYSTEM_MONO_PREFIX = 'ui-monospace, SFMono-Regular, Menlo, Consolas';
const SYSTEM_MONO_PREFIX_LOW = ['ui-monospace', 'sfmono-regular', 'menlo', 'consolas'] as const;
const VALID_FONT_IDENT_RE = /^(?:[a-zA-Z_]|-[a-zA-Z_-])[a-zA-Z0-9_-]*$/;
const normalizeFontKey = (name: string): string => unquoteFontName(name).replace(/\s+/g, ' ').trim().toLowerCase();

export function sanitizeFontInput(raw: string): string {
  const cleaned = raw.replace(/[;{}<>\r\n\0]/g, ' ').replace(/\s+/g, ' ').trim();
  return !cleaned || cleaned.length > FONT_FAMILY_MAX ? '' : cleaned;
}
export const splitFontStack = (stack: string): string[] =>
  (stack.match(/(?:[^,'"]|'(?:\\.|[^'])*'?|"(?:\\.|[^"])*"?)+/g) ?? []).map((s) => s.trim()).filter(Boolean);
export function unquoteFontName(token: string): string {
  const s = token.trim();
  const q = s[0];
  return s.length >= 2 && (q === "'" || q === '"') && s[s.length - 1] === q ? s.slice(1, -1).replace(/\\(['"\\])/g, '$1').trim() : s;
}
export function formatFontFamilyName(name: string): string {
  const plain = unquoteFontName(name).replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  const low = plain.toLowerCase();
  if (CSS_GENERIC_FAMILIES.has(low)) return low;
  return VALID_FONT_IDENT_RE.test(plain) && !CSS_RESERVED_KEYWORDS.has(low)
    ? plain : `'${plain.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function buildFontStack(input: string): string {
  const cleaned = sanitizeFontInput(input);
  if (!cleaned) return DEFAULT_FONT_FAMILY;
  const seen = new Set<string>();
  const formatted: string[] = [];
  for (const token of splitFontStack(cleaned)) {
    const item = formatFontFamilyName(token);
    const key = item ? unquoteFontName(item).toLowerCase() : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    formatted.push(item);
  }
  if (!formatted.length) return DEFAULT_FONT_FAMILY;
  const isGeneric = (item: string): boolean => CSS_GENERIC_FAMILIES.has(unquoteFontName(item).toLowerCase());
  const base = formatted.join(', ');
  if (base.length <= FONT_FAMILY_MAX) {
    if (formatted.some(isGeneric)) return base;
    if (`${base}, ${DEFAULT_FONT_FALLBACK}`.length <= FONT_FAMILY_MAX) return `${base}, ${DEFAULT_FONT_FALLBACK}`;
    return `${base}, monospace`.length <= FONT_FAMILY_MAX ? `${base}, monospace` : base;
  }
  const fitting: string[] = [];
  for (const item of formatted) {
    if ((fitting.length ? `${fitting.join(', ')}, ${item}` : item).length > FONT_FAMILY_MAX) break;
    fitting.push(item);
  }
  if (!fitting.some(isGeneric)) {
    while (fitting.length && `${fitting.join(', ')}, monospace`.length > FONT_FAMILY_MAX) fitting.pop();
    return fitting.length ? `${fitting.join(', ')}, monospace` : DEFAULT_FONT_FAMILY;
  }
  return fitting.length ? fitting.join(', ') : DEFAULT_FONT_FAMILY;
}

export const extractPrimaryFont = (fontStack: string): string =>
  fontStack.trim() === DEFAULT_FONT_FALLBACK
    ? ''
    : (splitFontStack(fontStack).map(unquoteFontName).find((p) => p && !CSS_GENERIC_FAMILIES.has(p.toLowerCase())) ?? '');

/**
 * 从 CSS font-family 栈中拆出用户显式选择的前两个字体（首选 + 备选）：
 * 剥离末尾自动补全的 DEFAULT_FONT_FALLBACK 和通用族名，兼容旧版单字体与自定义字体栈偏好。
 */
export function extractFontSlots(fontStack: string): [string, string] {
  const cleaned = sanitizeFontInput(fontStack);
  if (cleaned === '') return ['', ''];
  const tokens = splitFontStack(cleaned).map(unquoteFontName);
  const fallbackTokens = splitFontStack(DEFAULT_FONT_FALLBACK).map(unquoteFontName);
  while (
    tokens.length >= fallbackTokens.length &&
    fallbackTokens.every(
      (name, index) => tokens[tokens.length - fallbackTokens.length + index].toLowerCase() === name.toLowerCase(),
    )
  ) {
    tokens.splice(tokens.length - fallbackTokens.length);
  }
  const hasSysPrefix = tokens.length >= SYSTEM_MONO_PREFIX_LOW.length
    && SYSTEM_MONO_PREFIX_LOW.every((name, idx) => tokens[idx].toLowerCase() === name);
  if (hasSysPrefix) {
    const rest = tokens.slice(SYSTEM_MONO_PREFIX_LOW.length)
      .filter((name) => name !== '' && !CSS_GENERIC_FAMILIES.has(name.toLowerCase()));
    return ['', rest[0] ?? ''];
  }
  const chosen = tokens.filter((name) => name !== '' && !CSS_GENERIC_FAMILIES.has(name.toLowerCase()));
  return [chosen[0] ?? '', chosen[1] ?? ''];
}

export function cleanFontSlot(raw: string): string {
  const cleaned = sanitizeFontInput(raw);
  if (!cleaned) return '';
  for (const token of splitFontStack(cleaned)) {
    const plain = unquoteFontName(token).replace(/\s+/g, ' ').trim();
    if (plain && !CSS_GENERIC_FAMILIES.has(plain.toLowerCase())) return plain;
  }
  return '';
}

function fitFormattedStack(items: readonly string[]): string {
  const seen = new Set<string>();
  const uniq: string[] = [];
  for (const item of items) {
    const key = normalizeFontKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniq.push(item);
  }
  if (!uniq.length) return DEFAULT_FONT_FALLBACK;
  const base = uniq.join(', ');
  if (base.length <= FONT_FAMILY_MAX) {
    if (`${base}, ${DEFAULT_FONT_FALLBACK}`.length <= FONT_FAMILY_MAX) return `${base}, ${DEFAULT_FONT_FALLBACK}`;
    if (`${base}, monospace`.length <= FONT_FAMILY_MAX) return `${base}, monospace`;
    return base;
  }
  const fitting: string[] = [];
  for (const item of uniq) {
    const next = fitting.length ? `${fitting.join(', ')}, ${item}` : item;
    if (`${next}, monospace`.length > FONT_FAMILY_MAX) break;
    fitting.push(item);
  }
  return fitting.length ? `${fitting.join(', ')}, monospace` : DEFAULT_FONT_FALLBACK;
}

/**
 * 将首选字体与备选字体合成为 CSS font-family 栈：
 * 首选字体缺少某个字形时，浏览器按字符回退到备选字体，最后再回退系统等宽（与 VS Code 一致）。
 */
export function composeFontStack(primary: string, fallback: string): string {
  const p = formatFontFamilyName(cleanFontSlot(primary));
  const f = formatFontFamilyName(cleanFontSlot(fallback));
  if (!p && !f) return DEFAULT_FONT_FALLBACK;
  if (!p) {
    const withPrefix = `${SYSTEM_MONO_PREFIX}, ${f}, monospace`;
    if (withPrefix.length <= FONT_FAMILY_MAX) return withPrefix;
    return `${f}, monospace`.length <= FONT_FAMILY_MAX ? `${f}, monospace` : DEFAULT_FONT_FALLBACK;
  }
  return fitFormattedStack(f ? [p, f] : [p]);
}

export const deriveFontNameFromFile = (fileName: string): string => {
  let stem = fileName.replace(/^.*[\\/]/, '').replace(FONT_FILE_EXT_RE, '').replace(/[,_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i += 1) {
    const next = unquoteFontName(stem);
    if (next === stem) break;
    stem = next;
  }
  return sanitizeFontInput(stem).slice(0, 80).trim() || 'Custom Font';
};

const PROBE_TEXT = 'mmmmmmmmmmlli0123456789WM@#->中文测试';
const BASE_FAMILIES = ['monospace', 'sans-serif', 'serif'] as const;
const AVAILABILITY_CACHE_MAX = 512;
const availabilityCache = new Map<string, boolean>();
let measureCtx: CanvasRenderingContext2D | null | undefined;
export const clearFontAvailabilityCache = (): void => availabilityCache.clear();

export function isFontAvailable(family: string): boolean {
  const plain = unquoteFontName(family).replace(/\s+/g, ' ').trim();
  const key = plain.toLowerCase();
  if (!plain || CSS_GENERIC_FAMILIES.has(key) || loadedFaces.has(key)) return true;
  const cached = availabilityCache.get(key);
  if (cached !== undefined) return cached;
  if (measureCtx === undefined) {
    try { measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); }
    catch { measureCtx = null; }
  }
  if (!measureCtx) return true;
  const ctx = measureCtx;
  const formatted = formatFontFamilyName(plain);
  const detected = BASE_FAMILIES.some((base) => {
    ctx.font = `72px ${base}`;
    const baseW = ctx.measureText(PROBE_TEXT).width;
    ctx.font = `72px ${formatted}, ${base}`;
    return Math.abs(ctx.measureText(PROBE_TEXT).width - baseW) > 0.05;
  });
  if (availabilityCache.size >= AVAILABILITY_CACHE_MAX) {
    const oldest = availabilityCache.keys().next().value;
    if (oldest !== undefined) availabilityCache.delete(oldest);
  }
  availabilityCache.set(key, detected);
  return detected;
}

interface WindowWithLocalFonts { queryLocalFonts?: () => Promise<readonly { readonly family?: string }[]> }
export type SystemFontsResult =
  | { readonly ok: true; readonly fonts: readonly string[] }
  | { readonly ok: false; readonly reason: 'unsupported' | 'denied' };
export const supportsLocalFontPicker = (): boolean =>
  typeof window !== 'undefined' && typeof (window as unknown as WindowWithLocalFonts).queryLocalFonts === 'function';

export async function querySystemFonts(): Promise<SystemFontsResult> {
  if (!supportsLocalFontPicker()) return { ok: false, reason: 'unsupported' };
  try {
    const seen = new Map<string, string>();
    for (const entry of await (window as unknown as WindowWithLocalFonts).queryLocalFonts!()) {
      const raw = typeof entry?.family === 'string' ? sanitizeFontInput(entry.family) : '';
      if (raw && !seen.has(raw.toLowerCase())) seen.set(raw.toLowerCase(), raw);
    }
    return { ok: true, fonts: [...seen.values()].sort((a, b) => a.localeCompare(b)) };
  } catch { return { ok: false, reason: 'denied' }; }
}

export type FontImportErrorCode = 'unsupported-format' | 'invalid-size' | 'api-unavailable' | 'disposed' | 'storage-failed';
const FONT_ERROR_KEYS: Record<FontImportErrorCode, I18nKey> = {
  'unsupported-format': 'set.fontUnsupportedFormat', 'invalid-size': 'set.fontInvalidSize',
  'api-unavailable': 'set.fontApiUnavailable', disposed: 'set.fontDisposed', 'storage-failed': 'set.fontDbFailed',
};

export class FontImportError extends Error {
  readonly code: FontImportErrorCode;
  constructor(code: FontImportErrorCode) {
    super(t(FONT_ERROR_KEYS[code]));
    this.name = 'FontImportError';
    this.code = code;
  }
}

export interface CustomFontMeta { readonly name: string; readonly fileName: string; readonly size: number; readonly addedAt: number }
interface StoredFontRecord extends CustomFontMeta { readonly data: ArrayBuffer }

const DB_NAME = 'dsh-codinput-fonts';
const STORE_NAME = 'fonts';
const loadedFaces = new Map<string, FontFace>();
const customFontMetas = new Map<string, CustomFontMeta>();
let customFontsSnapshot: readonly CustomFontMeta[] = Object.freeze([]);
const customFontEmitter = createEmitter('fonts');
let fontEpoch = 0;
const hasFontFaceApi = (): boolean => typeof FontFace !== 'undefined' && typeof document !== 'undefined' && Boolean(document.fonts);
const deleteDocFace = (face: FontFace | undefined): void => {
  if (face && typeof document !== 'undefined' && document.fonts) {
    try { document.fonts.delete(face); } catch { /* ignore */ }
  }
};
const refreshSnapshot = (): void => {
  customFontsSnapshot = Object.freeze([...customFontMetas.values()].sort((a, b) => b.addedAt - a.addedAt));
  customFontEmitter.emit();
};
export const getCustomFonts = (): readonly CustomFontMeta[] => customFontsSnapshot;
export const subscribeCustomFonts = (fn: () => void): (() => void) => customFontEmitter.subscribe(fn);
export const useCustomFonts = (): readonly CustomFontMeta[] => useSyncExternalStore(subscribeCustomFonts, getCustomFonts, getCustomFonts);
export const isCustomFontLoaded = (family: string): boolean => {
  const plain = normalizeFontKey(family);
  return plain !== '' && loadedFaces.has(plain);
};

function withFontStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (val: T) => void) => void,
  options: { fallback: T; throwOnError?: boolean },
): Promise<T> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(options.fallback);
  return new Promise((resolve, reject) => {
    let settled = false;
    let db: IDBDatabase | null = null;
    let result = options.fallback;
    const finish = (err?: unknown): void => {
      if (settled) return;
      settled = true;
      try { db?.close(); } catch { /* ignore */ }
      if (err !== undefined && options.throwOnError) reject(err);
      else resolve(err !== undefined ? options.fallback : result);
    };
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME, { keyPath: 'name' });
      };
      req.onerror = () => finish(req.error);
      req.onblocked = () => finish();
      req.onsuccess = () => {
        db = req.result;
        if (settled) return db.close();
        try {
          const tx = db.transaction(STORE_NAME, mode);
          tx.oncomplete = () => finish();
          tx.onerror = tx.onabort = () => finish(tx.error ?? new FontImportError('storage-failed'));
          run(tx.objectStore(STORE_NAME), (val) => { result = val; });
        } catch (err) { finish(err); }
      };
    } catch (err) { finish(err); }
  });
}
function registerFace(name: string, face: FontFace, meta: CustomFontMeta): void {
  const key = name.toLowerCase();
  deleteDocFace(loadedFaces.get(key));
  document.fonts?.add(face);
  loadedFaces.set(key, face);
  customFontMetas.set(key, meta);
  clearFontAvailabilityCache();
}
async function loadFace(name: string, data: ArrayBuffer, epoch: number): Promise<FontFace | null> {
  // FontFace 构造器期望裸字体族名；传单引号包裹的字符串会导致 Chromium 中与 CSS font-family 失配（#23）。
  // 若旧版引擎严格按 CSS Font Loading L3 抛 SyntaxError，再回退到带引号格式重试一次。
  const plainName = unquoteFontName(name).replace(/\s+/g, ' ').trim() || name;
  let face: FontFace;
  try {
    face = new FontFace(plainName, data);
    await face.load();
  } catch (err) {
    const quoted = formatFontFamilyName(plainName);
    if (!(err instanceof SyntaxError) || !quoted || quoted === plainName) throw err;
    face = new FontFace(quoted, data);
    await face.load();
  }
  return epoch === fontEpoch ? face : null;
}
export async function hydrateCustomFonts(): Promise<void> {
  if (!hasFontFaceApi()) return;
  const epoch = fontEpoch;
  const records = await withFontStore<StoredFontRecord[]>('readonly', (store, setResult) => {
    const req = store.getAll();
    req.onsuccess = () => setResult(Array.isArray(req.result) ? (req.result as StoredFontRecord[]) : []);
  }, { fallback: [] });
  if (epoch !== fontEpoch || !records.length) return;
  let changed = false;
  for (const rec of records) {
    if (epoch !== fontEpoch) return;
    if (!rec || typeof rec.name !== 'string' || !(rec.data instanceof ArrayBuffer)) continue;
    const key = rec.name.toLowerCase();
    if (loadedFaces.has(key)) continue;
    try {
      const face = await loadFace(rec.name, rec.data, epoch);
      if (!face) return;
      if (loadedFaces.has(key)) continue;
      registerFace(rec.name, face, { name: rec.name, fileName: rec.fileName, size: rec.size, addedAt: rec.addedAt });
      changed = true;
    } catch { /* ignore corrupt record */ }
  }
  if (changed && epoch === fontEpoch) refreshSnapshot();
}
export async function importCustomFontFile(file: File): Promise<CustomFontMeta> {
  if (!FONT_FILE_EXT_RE.test(file.name)) throw new FontImportError('unsupported-format');
  if (file.size <= 0 || file.size > CUSTOM_FONT_MAX_BYTES) throw new FontImportError('invalid-size');
  if (!hasFontFaceApi()) throw new FontImportError('api-unavailable');
  const epoch = fontEpoch;
  const buffer = await file.arrayBuffer();
  if (epoch !== fontEpoch) throw new FontImportError('disposed');
  const name = deriveFontNameFromFile(file.name);
  const face = await loadFace(name, buffer, epoch);
  if (!face) throw new FontImportError('disposed');
  const prevName = customFontMetas.get(name.toLowerCase())?.name;
  const meta: CustomFontMeta = { name, fileName: file.name, size: file.size, addedAt: Date.now() };
  await withFontStore<void>('readwrite', (store) => {
    if (prevName !== undefined && prevName !== name) store.delete(prevName);
    store.put({ ...meta, data: buffer });
  }, { fallback: undefined, throwOnError: true });
  if (epoch !== fontEpoch) return meta;
  registerFace(name, face, meta);
  refreshSnapshot();
  return meta;
}
export async function removeCustomFont(name: string): Promise<void> {
  const key = name.toLowerCase();
  const storedName = customFontMetas.get(key)?.name ?? name;
  deleteDocFace(loadedFaces.get(key));
  loadedFaces.delete(key);
  customFontMetas.delete(key);
  clearFontAvailabilityCache();
  await withFontStore<void>('readwrite', (store) => { store.delete(storedName); }, { fallback: undefined });
  refreshSnapshot();
}
export function disposeCustomFonts(): void {
  fontEpoch += 1;
  for (const face of loadedFaces.values()) deleteDocFace(face);
  loadedFaces.clear();
  customFontMetas.clear();
  clearFontAvailabilityCache();
  refreshSnapshot();
}
const docStyle = (): CSSStyleDeclaration | null => (typeof document !== 'undefined' ? document.documentElement?.style ?? null : null);
export function syncFontCssVars(prefs: { fontFamily: string; fontSize: number }): void {
  docStyle()?.setProperty('--dci-font-family', prefs.fontFamily);
  docStyle()?.setProperty('--dci-font-size', `${prefs.fontSize}px`);
}
export function clearFontCssVars(): void {
  docStyle()?.removeProperty('--dci-font-family');
  docStyle()?.removeProperty('--dci-font-size');
}
