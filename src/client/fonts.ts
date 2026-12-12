/**
 * 字体管理与运行时支持：
 * - CSS font-family 清洗、引号规范化与等宽回退链自动补全（纯函数，可用于 Node 单测）；
 * - Canvas 零权限字体可用性检测（带缓存）；
 * - Local Font Access API 本机字体扫描；
 * - 本地字体文件（.woff2 / .ttf / .otf）导入、IndexedDB 持久化与 FontFace 生命周期；
 * - 编辑器字号常量与文档级 CSS 变量同步（`--dci-font-family` / `--dci-font-size`）。
 */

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

export interface FontPreset {
  readonly id: string;
  readonly label: string;
  /** 空串表示纯系统等宽回退链（无特定前置字体）。 */
  readonly family: string;
  readonly category: 'code' | 'cjk' | 'system';
}

export const FONT_PRESETS: readonly FontPreset[] = Object.freeze([
  { id: 'jetbrains-mono', label: 'JetBrains Mono', family: 'JetBrains Mono', category: 'code' },
  { id: 'fira-code', label: 'Fira Code', family: 'Fira Code', category: 'code' },
  { id: 'cascadia-code', label: 'Cascadia Code', family: 'Cascadia Code', category: 'code' },
  { id: 'cascadia-mono', label: 'Cascadia Mono', family: 'Cascadia Mono', category: 'code' },
  { id: 'maple-mono', label: 'Maple Mono', family: 'Maple Mono', category: 'code' },
  { id: 'maple-mono-nf-cn', label: 'Maple Mono NF CN', family: 'Maple Mono NF CN', category: 'cjk' },
  { id: 'sarasa-mono-sc', label: 'Sarasa Mono SC', family: 'Sarasa Mono SC', category: 'cjk' },
  { id: 'lxgw-wenkai-mono', label: 'LXGW WenKai Mono', family: 'LXGW WenKai Mono', category: 'cjk' },
  { id: 'iosevka', label: 'Iosevka', family: 'Iosevka', category: 'code' },
  { id: 'geist-mono', label: 'Geist Mono', family: 'Geist Mono', category: 'code' },
  { id: 'commit-mono', label: 'Commit Mono', family: 'Commit Mono', category: 'code' },
  { id: 'monaspace-neon', label: 'Monaspace Neon', family: 'Monaspace Neon', category: 'code' },
  { id: 'sf-mono', label: 'SF Mono', family: 'SF Mono', category: 'code' },
  { id: 'menlo', label: 'Menlo', family: 'Menlo', category: 'code' },
  { id: 'consolas', label: 'Consolas', family: 'Consolas', category: 'code' },
  { id: 'system-monospace', label: 'System Monospace', family: '', category: 'system' },
]);

export const CSS_GENERIC_FAMILIES = new Set<string>([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
]);

/* ---------- 纯 CSS font-family 工具函数 ---------- */

/**
 * 清洗用户输入：剥离可能破坏 CSS 声明或引入注入的控制字符（`;` `{` `}` `<` `>` `\r` `\n` `\0`），
 * 合并连续空白并 trim；空串或超过 `FONT_FAMILY_MAX` 返回 `''`。
 */
export function sanitizeFontInput(raw: string): string {
  const cleaned = raw
    .replace(/[;{}<>\r\n\0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length === 0 || cleaned.length > FONT_FAMILY_MAX) return '';
  return cleaned;
}

/** 按顶层逗号拆分 CSS font-family 串（忽略引号内逗号，支持反斜杠转义）。 */
export function splitFontStack(stack: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < stack.length; i += 1) {
    const ch = stack[i];
    if (quote !== null) {
      if (ch === '\\' && i + 1 < stack.length) {
        cur += ch + stack[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ',') {
      const trimmed = cur.trim();
      if (trimmed.length > 0) out.push(trimmed);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

/** 去除字体名外层成对单/双引号并反转义内部引号与反斜杠。 */
export function unquoteFontName(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "'" || first === '"') && last === first) {
      return trimmed
        .slice(1, -1)
        .replace(/\\(['"\\])/g, '$1')
        .trim();
    }
  }
  return trimmed;
}

/**
 * 格式化单个 CSS 字体族名称：
 * - CSS 通用族名统一小写不加引号；
 * - 简单 ASCII 标识符（字母/下划线/连字符开头）直接保留；
 * - 含空格、数字开头（如 `0xProto`）、CJK 字符或特殊符号时用单引号包裹并转义。
 */
export function formatFontFamilyName(name: string): string {
  const plain = unquoteFontName(name).replace(/\s+/g, ' ').trim();
  if (plain.length === 0) return '';
  const lower = plain.toLowerCase();
  if (CSS_GENERIC_FAMILIES.has(lower)) return lower;
  if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(plain)) return plain;
  const escaped = plain.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `'${escaped}'`;
}

/**
 * 把用户输入（单个字体名或逗号分隔字体栈）规范化为合法 CSS font-family 栈：
 * - 清洗并格式化每个族名，按大小写不敏感去重并保序；
 * - 若未包含通用族名（monospace 等），自动追加等宽回退链（超长时退化追加 `, monospace`）；
 * - 空输入返回默认 `DEFAULT_FONT_FAMILY`。
 */
export function buildFontStack(input: string): string {
  const cleaned = sanitizeFontInput(input);
  if (cleaned === '') return DEFAULT_FONT_FAMILY;
  const rawTokens = splitFontStack(cleaned);
  const seen = new Set<string>();
  const formatted: string[] = [];
  let hasGeneric = false;

  for (const token of rawTokens) {
    const item = formatFontFamilyName(token);
    if (item === '') continue;
    const key = unquoteFontName(item).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (CSS_GENERIC_FAMILIES.has(key)) hasGeneric = true;
    formatted.push(item);
  }

  if (formatted.length === 0) return DEFAULT_FONT_FAMILY;

  const base = formatted.join(', ');
  if (base.length > FONT_FAMILY_MAX) {
    // 尽量保留前面的候选字体并留出兜底空间
    const fitting: string[] = [];
    let fittingHasGeneric = false;
    for (const item of formatted) {
      const candidate = fitting.length === 0 ? item : `${fitting.join(', ')}, ${item}`;
      if (candidate.length > FONT_FAMILY_MAX) break;
      fitting.push(item);
      if (CSS_GENERIC_FAMILIES.has(unquoteFontName(item).toLowerCase())) {
        fittingHasGeneric = true;
      }
    }
    if (fitting.length === 0) return DEFAULT_FONT_FAMILY;
    if (!fittingHasGeneric) {
      while (fitting.length > 0 && `${fitting.join(', ')}, monospace`.length > FONT_FAMILY_MAX) {
        fitting.pop();
      }
      if (fitting.length === 0) return DEFAULT_FONT_FAMILY;
      return `${fitting.join(', ')}, monospace`;
    }
    return fitting.join(', ');
  }

  if (!hasGeneric) {
    const withFullFallback = `${base}, ${DEFAULT_FONT_FALLBACK}`;
    if (withFullFallback.length <= FONT_FAMILY_MAX) return withFullFallback;
    const withMonoFallback = `${base}, monospace`;
    if (withMonoFallback.length <= FONT_FAMILY_MAX) return withMonoFallback;
  }
  return base;
}

/** 从 CSS font-family 栈中提取首个非通用字体族名（用于展示与可用性检测）；纯通用栈或默认系统回退栈返回 `''`。 */
export function extractPrimaryFont(fontStack: string): string {
  if (fontStack.trim() === DEFAULT_FONT_FALLBACK) return '';
  for (const token of splitFontStack(fontStack)) {
    const plain = unquoteFontName(token);
    if (plain === '') continue;
    if (CSS_GENERIC_FAMILIES.has(plain.toLowerCase())) continue;
    return plain;
  }
  return '';
}

/** 从本地字体文件名推导可读字体族名（剥离扩展名、把 `_` / `-` 换为空格）。 */
export function deriveFontNameFromFile(fileName: string): string {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(FONT_FILE_EXT_RE, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = sanitizeFontInput(base).slice(0, 80).trim();
  return safe || 'Custom Font';
}

/* ---------- 浏览器字体可用性检测（Canvas 测量，零权限） ---------- */

const PROBE_TEXT = 'mmmmmmmmmmlli0123456789WM@#->中文测试';
const BASE_FAMILIES = ['monospace', 'sans-serif', 'serif'] as const;
const AVAILABILITY_CACHE_MAX = 512;
const availabilityCache = new Map<string, boolean>();
let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  if (typeof document === 'undefined') {
    measureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

export function clearFontAvailabilityCache(): void {
  availabilityCache.clear();
}

/**
 * 判断单个字体族在当前环境下是否可用：
 * - 空串、CSS 通用族名、已导入的本地字体均视为可用；
 * - 无 DOM / Canvas 环境（Node 单测）默认返回 true；
 * - 浏览器环境通过 72px Canvas measureText 对比基准族宽度并缓存结果。
 */
export function isFontAvailable(family: string): boolean {
  const plain = unquoteFontName(family).trim();
  if (plain === '' || CSS_GENERIC_FAMILIES.has(plain.toLowerCase())) return true;
  if (loadedFaces.has(plain.toLowerCase())) return true;

  const cacheKey = plain.toLowerCase();
  const cached = availabilityCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const ctx = getMeasureContext();
  if (!ctx) return true;

  const formatted = formatFontFamilyName(plain);
  let detected = false;
  for (const base of BASE_FAMILIES) {
    ctx.font = `72px ${base}`;
    const baseWidth = ctx.measureText(PROBE_TEXT).width;
    ctx.font = `72px ${formatted}, ${base}`;
    const testWidth = ctx.measureText(PROBE_TEXT).width;
    if (Math.abs(testWidth - baseWidth) > 0.05) {
      detected = true;
      break;
    }
  }
  if (availabilityCache.size >= AVAILABILITY_CACHE_MAX) {
    const oldest = availabilityCache.keys().next().value;
    if (oldest !== undefined) availabilityCache.delete(oldest);
  }
  availabilityCache.set(cacheKey, detected);
  return detected;
}

/* ---------- 本机系统字体扫描（Local Font Access API） ---------- */

interface LocalFontEntry {
  readonly family?: string;
}

interface WindowWithLocalFonts {
  queryLocalFonts?: () => Promise<readonly LocalFontEntry[]>;
}

export function supportsLocalFontPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as WindowWithLocalFonts).queryLocalFonts === 'function'
  );
}

export type SystemFontsResult =
  | { readonly ok: true; readonly fonts: readonly string[] }
  | { readonly ok: false; readonly reason: 'unsupported' | 'denied' };

export async function querySystemFonts(): Promise<SystemFontsResult> {
  if (!supportsLocalFontPicker()) {
    return { ok: false, reason: 'unsupported' };
  }
  try {
    const fn = (window as unknown as WindowWithLocalFonts).queryLocalFonts!;
    const entries = await fn();
    const seen = new Map<string, string>();
    for (const entry of entries) {
      const raw = typeof entry?.family === 'string' ? sanitizeFontInput(entry.family) : '';
      if (raw === '') continue;
      const lower = raw.toLowerCase();
      if (!seen.has(lower)) seen.set(lower, raw);
    }
    const fonts = Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
    return { ok: true, fonts };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

/* ---------- 本地字体文件导入（IndexedDB + FontFace API） ---------- */

export type FontImportErrorCode =
  | 'unsupported-format'
  | 'invalid-size'
  | 'api-unavailable'
  | 'disposed'
  | 'storage-failed';

const FONT_ERROR_KEYS: Record<FontImportErrorCode, I18nKey> = {
  'unsupported-format': 'set.fontUnsupportedFormat',
  'invalid-size': 'set.fontInvalidSize',
  'api-unavailable': 'set.fontApiUnavailable',
  disposed: 'set.fontDisposed',
  'storage-failed': 'set.fontDbFailed',
};

export class FontImportError extends Error {
  readonly code: FontImportErrorCode;
  constructor(code: FontImportErrorCode) {
    super(t(FONT_ERROR_KEYS[code]));
    this.name = 'FontImportError';
    this.code = code;
  }
}

export interface CustomFontMeta {
  readonly name: string;
  readonly fileName: string;
  readonly size: number;
  readonly addedAt: number;
}

interface StoredFontRecord extends CustomFontMeta {
  readonly data: ArrayBuffer;
}

const DB_NAME = 'dsh-codinput-fonts';
const DB_VERSION = 1;
const STORE_NAME = 'fonts';

/** key 为小写 name，value 为注册进 document.fonts 的 FontFace。 */
const loadedFaces = new Map<string, FontFace>();
const customFontMetas = new Map<string, CustomFontMeta>();
let customFontsSnapshot: readonly CustomFontMeta[] = Object.freeze([]);
const customFontEmitter = createEmitter('fonts');
let fontEpoch = 0;

function refreshCustomFontsSnapshot(): void {
  const list = Array.from(customFontMetas.values()).sort((a, b) => b.addedAt - a.addedAt);
  customFontsSnapshot = Object.freeze(list);
  customFontEmitter.emit();
}

export function getCustomFonts(): readonly CustomFontMeta[] {
  return customFontsSnapshot;
}

export function subscribeCustomFonts(fn: () => void): () => void {
  return customFontEmitter.subscribe(fn);
}

export function useCustomFonts(): readonly CustomFontMeta[] {
  return useSyncExternalStore(subscribeCustomFonts, getCustomFonts, getCustomFonts);
}

export function isCustomFontLoaded(family: string): boolean {
  const plain = unquoteFontName(family).trim().toLowerCase();
  return plain !== '' && loadedFaces.has(plain);
}

function openFontDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (db: IDBDatabase | null): void => {
      if (settled) {
        db?.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'name' });
        }
      };
      req.onsuccess = () => settle(req.result);
      req.onerror = () => settle(null);
      req.onblocked = () => settle(null);
    } catch {
      settle(null);
    }
  });
}

async function withFontStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (val: T) => void) => void,
  options: { fallback: T; throwOnError?: boolean },
): Promise<T> {
  const db = await openFontDb();
  if (!db) return options.fallback;
  return new Promise((resolve, reject) => {
    let settled = false;
    let result = options.fallback;
    const closeDb = (): void => {
      try {
        db.close();
      } catch {
        /* 忽略重复关闭 */
      }
    };
    const finish = (err?: unknown): void => {
      if (settled) return;
      settled = true;
      closeDb();
      if (err !== undefined && options.throwOnError) reject(err);
      else resolve(err !== undefined ? options.fallback : result);
    };
    try {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(tx.error ?? new FontImportError('storage-failed'));
      tx.onabort = () => finish(tx.error ?? new FontImportError('storage-failed'));
      run(store, (val) => {
        result = val;
      });
    } catch (err) {
      finish(err);
    }
  });
}

function readAllFontRecords(): Promise<StoredFontRecord[]> {
  return withFontStore<StoredFontRecord[]>(
    'readonly',
    (store, setResult) => {
      const req = store.getAll();
      req.onsuccess = () => {
        setResult(Array.isArray(req.result) ? (req.result as StoredFontRecord[]) : []);
      };
    },
    { fallback: [] },
  );
}

function writeFontRecord(record: StoredFontRecord, oldCasingKey?: string): Promise<void> {
  return withFontStore<void>(
    'readwrite',
    (store) => {
      if (oldCasingKey !== undefined && oldCasingKey !== record.name) {
        store.delete(oldCasingKey);
      }
      store.put(record);
    },
    { fallback: undefined, throwOnError: true },
  );
}

function deleteFontRecord(name: string): Promise<void> {
  return withFontStore<void>(
    'readwrite',
    (store) => {
      store.delete(name);
    },
    { fallback: undefined },
  );
}

function registerFace(name: string, face: FontFace, meta: CustomFontMeta): void {
  const key = name.toLowerCase();
  const prev = loadedFaces.get(key);
  if (prev && typeof document !== 'undefined' && document.fonts) {
    try {
      document.fonts.delete(prev);
    } catch {
      /* 忽略旧 FontFace 卸载失败 */
    }
  }
  if (typeof document !== 'undefined' && document.fonts) {
    document.fonts.add(face);
  }
  loadedFaces.set(key, face);
  customFontMetas.set(key, meta);
  clearFontAvailabilityCache();
}

/** 启动时从 IndexedDB 恢复用户导入的本地字体并注册到 document.fonts。 */
export async function hydrateCustomFonts(): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return;
  const epoch = fontEpoch;
  const records = await readAllFontRecords();
  if (epoch !== fontEpoch || records.length === 0) return;

  let changed = false;
  for (const rec of records) {
    if (epoch !== fontEpoch) return;
    if (!rec || typeof rec.name !== 'string' || !(rec.data instanceof ArrayBuffer)) continue;
    const key = rec.name.toLowerCase();
    if (loadedFaces.has(key)) continue;
    try {
      const face = new FontFace(formatFontFamilyName(rec.name), rec.data);
      await face.load();
      if (epoch !== fontEpoch) return;
      if (loadedFaces.has(key)) continue;
      registerFace(rec.name, face, {
        name: rec.name,
        fileName: rec.fileName,
        size: rec.size,
        addedAt: rec.addedAt,
      });
      changed = true;
    } catch {
      /* 忽略损坏记录 */
    }
  }
  if (changed && epoch === fontEpoch) refreshCustomFontsSnapshot();
}

/** 导入本地 `.woff2` / `.ttf` / `.otf` 字体文件：先校验并加载 FontFace，再持久化到 IndexedDB。 */
export async function importCustomFontFile(file: File): Promise<CustomFontMeta> {
  if (!FONT_FILE_EXT_RE.test(file.name)) {
    throw new FontImportError('unsupported-format');
  }
  if (file.size <= 0 || file.size > CUSTOM_FONT_MAX_BYTES) {
    throw new FontImportError('invalid-size');
  }
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
    throw new FontImportError('api-unavailable');
  }

  const epoch = fontEpoch;
  const buffer = await file.arrayBuffer();
  if (epoch !== fontEpoch) throw new FontImportError('disposed');
  const name = deriveFontNameFromFile(file.name);
  const face = new FontFace(formatFontFamilyName(name), buffer);
  await face.load();
  if (epoch !== fontEpoch) throw new FontImportError('disposed');

  const prevMeta = customFontMetas.get(name.toLowerCase());
  const meta: CustomFontMeta = {
    name,
    fileName: file.name,
    size: file.size,
    addedAt: Date.now(),
  };
  await writeFontRecord({ ...meta, data: buffer }, prevMeta?.name);
  if (epoch !== fontEpoch) return meta;
  registerFace(name, face, meta);
  refreshCustomFontsSnapshot();
  return meta;
}

/** 移除已导入的本地字体（清理 document.fonts 与 IndexedDB）。 */
export async function removeCustomFont(name: string): Promise<void> {
  const key = name.toLowerCase();
  const prev = loadedFaces.get(key);
  const meta = customFontMetas.get(key);
  if (prev && typeof document !== 'undefined' && document.fonts) {
    try {
      document.fonts.delete(prev);
    } catch {
      /* 忽略 */
    }
  }
  loadedFaces.delete(key);
  customFontMetas.delete(key);
  clearFontAvailabilityCache();
  await deleteFontRecord(meta?.name ?? name);
  refreshCustomFontsSnapshot();
}

/** 插件卸载 / 热重载时注销运行时 FontFace（保留 IndexedDB 持久化数据）。 */
export function disposeCustomFonts(): void {
  fontEpoch += 1;
  if (typeof document !== 'undefined' && document.fonts) {
    for (const face of loadedFaces.values()) {
      try {
        document.fonts.delete(face);
      } catch {
        /* 忽略 */
      }
    }
  }
  loadedFaces.clear();
  customFontMetas.clear();
  clearFontAvailabilityCache();
  refreshCustomFontsSnapshot();
}

/* ---------- 文档级 CSS 变量同步 ---------- */

export function syncFontCssVars(prefs: { fontFamily: string; fontSize: number }): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const style = document.documentElement.style;
  style.setProperty('--dci-font-family', prefs.fontFamily);
  style.setProperty('--dci-font-size', `${prefs.fontSize}px`);
}

export function clearFontCssVars(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const style = document.documentElement.style;
  style.removeProperty('--dci-font-family');
  style.removeProperty('--dci-font-size');
}
