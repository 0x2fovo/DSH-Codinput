/** 偏好存储：localStorage 持久化、v2→v3 迁移与纯冻结快照缓存。 */
import { useCallback, useSyncExternalStore } from 'react';
import { createEmitter } from './emitter';
import {
  DEFAULT_FONT_FAMILY, FONT_FAMILY_MAX, FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX, FONT_SIZE_MIN, cleanFontSlot, composeFontStack, extractFontSlots, sanitizeFontInput,
} from './fonts';
import { hotkeysConflict, isValidHotkey, normalizeHotkey } from './hotkey';
import { clamp } from './util';

export { FONT_SIZE_MAX, FONT_SIZE_MIN };

export type Hotkey = string;
export type CodinputMode = 'normal' | 'float' | 'side';
export interface CodinputPrefs {
  enabled: boolean; userMarkdown: boolean; lineNumbers: boolean;
  previewMono: boolean; userMessageMono: boolean; ligatures: boolean;
  fontFamily: string; primaryFont: string; fallbackFont: string;
  fontSize: number; sendHotkey: Hotkey; lineBreakHotkey: Hotkey;
  defaultEdit: boolean; defaultPreview: boolean; defaultLive: boolean; composerBodyHeight: number | null;
  mode: CodinputMode; float3d: boolean;
  floatX: number | null; floatY: number | null; floatW: number | null; floatH: number | null;
}

export const DEFAULT_PREFS: Readonly<CodinputPrefs> = Object.freeze({
  enabled: true, userMarkdown: true, lineNumbers: true,
  previewMono: true, userMessageMono: true, ligatures: true,
  fontFamily: DEFAULT_FONT_FAMILY, primaryFont: 'JetBrains Mono', fallbackFont: '',
  fontSize: FONT_SIZE_DEFAULT,
  sendHotkey: 'mod+enter', lineBreakHotkey: 'enter',
  defaultEdit: true, defaultPreview: false, defaultLive: false, composerBodyHeight: null,
  mode: 'normal', float3d: false, floatX: null, floatY: null, floatW: null, floatH: null,
});

const KEY = 'dsh-codinput.prefs.v3';
const LEGACY_KEY = 'dsh-codinput.prefs.v2';
const LEGACY_KEYS = ['sendKey', 'lineBreakKey', 'floating'] as const;
const LEGACY_MOD_SEND = new Set(['mod-enter', 'mod+enter', 'ctrl-enter', 'ctrl+enter']);
const BOOL_KEYS = ['enabled', 'userMarkdown', 'lineNumbers', 'previewMono', 'userMessageMono', 'ligatures', 'float3d', 'defaultLive'] as const;
const LEGACY_MONO_KEYS = new Set<string>(['previewMono', 'userMessageMono', 'ligatures']);

export const BODY_HEIGHT_MIN = 30;
const emitter = createEmitter('prefs');
let cachedPrefs: Readonly<CodinputPrefs> | null = null;
let cachedRaw: string | null | undefined = undefined;
let storageListener: ((event: StorageEvent) => void) | null = null;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const readBool = (v: unknown, fb: boolean): boolean => (typeof v === 'boolean' ? v : fb);
const repairHotkey = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const s = value.trim();
  return /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(s) ? s.replace(/-/g, '+') : s;
};
const readHotkey = (value: unknown, fallback: Hotkey): Hotkey => {
  const repaired = repairHotkey(value);
  return isValidHotkey(repaired) ? normalizeHotkey(repaired) : fallback;
};
const readBoundInt = (value: unknown, min: number, max: number, allowZero = false): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  return (allowZero ? n < 0 : n <= 0) ? null : clamp(n, min, max);
};

export function normalizePrefs(input: unknown): CodinputPrefs {
  const raw = isRecord(input) ? input : {};
  const prefs: CodinputPrefs = {
    ...DEFAULT_PREFS,
    sendHotkey: readHotkey(raw['sendHotkey'], DEFAULT_PREFS.sendHotkey),
    lineBreakHotkey: readHotkey(raw['lineBreakHotkey'], DEFAULT_PREFS.lineBreakHotkey),
    composerBodyHeight: readBoundInt(raw['composerBodyHeight'], BODY_HEIGHT_MIN, 4000),
    mode: raw['mode'] === 'float' || raw['mode'] === 'normal' ? raw['mode'] : DEFAULT_PREFS.mode,
    floatX: readBoundInt(raw['floatX'], 0, 100000, true),
    floatY: readBoundInt(raw['floatY'], 0, 100000, true),
    floatW: readBoundInt(raw['floatW'], 360, 10000),
    floatH: readBoundInt(raw['floatH'], 140, 10000),
  };
  const legacyMono = typeof raw['markdownMono'] === 'boolean' ? raw['markdownMono'] : undefined;
  for (const k of BOOL_KEYS) {
    prefs[k] = readBool(raw[k], LEGACY_MONO_KEYS.has(k) && legacyMono !== undefined ? legacyMono : DEFAULT_PREFS[k]);
  }
  const cleanedFont = typeof raw['fontFamily'] === 'string' ? sanitizeFontInput(raw['fontFamily']) : '';
  const legacySlots = cleanedFont.length > 0 && cleanedFont.length <= FONT_FAMILY_MAX
    ? extractFontSlots(cleanedFont) : ['', ''];
  const hasPrimary = typeof raw['primaryFont'] === 'string';
  const hasFallback = typeof raw['fallbackFont'] === 'string';
  prefs.primaryFont = hasPrimary
    ? cleanFontSlot(raw['primaryFont'] as string)
    : cleanedFont.length > 0 ? legacySlots[0] : DEFAULT_PREFS.primaryFont;
  prefs.fallbackFont = hasFallback
    ? cleanFontSlot(raw['fallbackFont'] as string)
    : hasPrimary ? '' : legacySlots[1];
  if (prefs.fallbackFont && prefs.fallbackFont.toLowerCase() === prefs.primaryFont.toLowerCase()) {
    prefs.fallbackFont = '';
  }
  // 双槽作为唯一真源：始终由 primaryFont + fallbackFont 合成，避免首次写入与刷新后语义漂移。
  prefs.fontFamily = (hasPrimary || hasFallback || cleanedFont.length > 0)
    ? composeFontStack(prefs.primaryFont, prefs.fallbackFont)
    : DEFAULT_PREFS.fontFamily;
  if (typeof raw['fontSize'] === 'number' && Number.isFinite(raw['fontSize'])) {
    prefs.fontSize = clamp(Math.round(raw['fontSize']), FONT_SIZE_MIN, FONT_SIZE_MAX);
  }
  if (hotkeysConflict(prefs.sendHotkey, prefs.lineBreakHotkey)) {
    prefs.sendHotkey = DEFAULT_PREFS.sendHotkey;
    prefs.lineBreakHotkey = DEFAULT_PREFS.lineBreakHotkey;
  }
  const edit = readBool(raw['defaultEdit'], DEFAULT_PREFS.defaultEdit);
  const preview = readBool(raw['defaultPreview'], DEFAULT_PREFS.defaultPreview);
  if (prefs.defaultLive) {
    prefs.defaultEdit = true;
    prefs.defaultPreview = false;
  } else if (edit || preview) {
    prefs.defaultEdit = edit;
    prefs.defaultPreview = preview;
  }
  return prefs;
}

function migrateLegacy(raw: Record<string, unknown>): Record<string, unknown> {
  if (!LEGACY_KEYS.some((k) => Object.prototype.hasOwnProperty.call(raw, k))) return raw;
  const next: Record<string, unknown> = { ...raw };
  const legacySend = typeof next['sendKey'] === 'string' ? next['sendKey'].trim().toLowerCase() : '';
  if (next['mode'] !== 'float' && next['mode'] !== 'normal' && next['floating'] === true) next['mode'] = 'float';
  if (!isValidHotkey(repairHotkey(next['sendHotkey']))) {
    if (legacySend === 'enter') { next['sendHotkey'] = 'enter'; next['lineBreakHotkey'] = 'shift+enter'; }
    else if (LEGACY_MOD_SEND.has(legacySend)) { next['sendHotkey'] = 'mod+enter'; next['lineBreakHotkey'] = 'enter'; }
  }
  for (const k of LEGACY_KEYS) delete next[k];
  return next;
}

const safeGet = (k: string): string | null | undefined => { try { return window.localStorage.getItem(k); } catch { return undefined; } };
const safeSet = (k: string, v: string): boolean => { try { window.localStorage.setItem(k, v); return true; } catch { return false; } };
const safeRemove = (k: string): void => { try { window.localStorage.removeItem(k); } catch { /* ignore */ } };

function commitPrefs(input: unknown, opts: { raw?: string; dropLegacy: boolean; notify?: boolean }): CodinputPrefs {
  const prefs = Object.freeze(normalizePrefs(input));
  const canonical = JSON.stringify(prefs);
  if (opts.raw !== undefined) {
    if (opts.raw !== canonical) safeSet(KEY, canonical);
    cachedRaw = safeGet(KEY) ?? canonical;
  } else {
    const wrote = safeSet(KEY, canonical);
    if (wrote && opts.dropLegacy) safeRemove(LEGACY_KEY);
    cachedRaw = wrote ? canonical : opts.notify ? safeGet(KEY) : null;
  }
  cachedPrefs = prefs;
  if (opts.notify) emitter.emit();
  return prefs;
}

function parseRaw(raw: string): Record<string, unknown> | null {
  try { const parsed: unknown = JSON.parse(raw); return isRecord(parsed) ? migrateLegacy(parsed) : null; }
  catch { return null; }
}

function ensureStorageSync(): void {
  if (storageListener !== null || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  storageListener = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== KEY && event.key !== LEGACY_KEY) return;
    resetPrefsCache();
    loadPrefs();
    emitter.emit();
  };
  window.addEventListener('storage', storageListener);
}

export function installPrefsSync(): () => void {
  ensureStorageSync();
  return () => {
    if (storageListener && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('storage', storageListener);
    }
    storageListener = null;
  };
}

export function loadPrefs(): CodinputPrefs {
  ensureStorageSync();
  const raw = safeGet(KEY);
  if (raw === undefined) return (cachedPrefs ??= DEFAULT_PREFS);
  if (cachedPrefs !== null && raw === cachedRaw && (raw !== null || safeGet(LEGACY_KEY) === null)) return cachedPrefs;
  if (raw !== null) return commitPrefs(parseRaw(raw), { raw, dropLegacy: false });
  const legacyRaw = safeGet(LEGACY_KEY);
  if (legacyRaw !== null && legacyRaw !== undefined) return commitPrefs(parseRaw(legacyRaw), { dropLegacy: true });
  cachedPrefs = DEFAULT_PREFS;
  cachedRaw = null;
  return cachedPrefs;
}

export const savePrefs = (patch: Partial<CodinputPrefs>): CodinputPrefs => {
  const nextPatch: Record<string, unknown> = isRecord(patch) ? { ...patch } : {};
  if (('defaultEdit' in nextPatch || 'defaultPreview' in nextPatch) && !('defaultLive' in nextPatch)) {
    nextPatch['defaultLive'] = false;
  }
  const merged: Record<string, unknown> = { ...loadPrefs(), ...nextPatch };
  if ('fontFamily' in nextPatch && !('primaryFont' in nextPatch) && !('fallbackFont' in nextPatch)) {
    delete merged['primaryFont'];
    delete merged['fallbackFont'];
  }
  return commitPrefs(merged, { dropLegacy: true, notify: true });
};
export const resetPrefsCache = (): void => { cachedPrefs = null; cachedRaw = undefined; };
export const syncPrefsFromStorage = (): CodinputPrefs => { resetPrefsCache(); return loadPrefs(); };

const getPrefsSnapshot = (): CodinputPrefs => cachedPrefs ?? DEFAULT_PREFS;
export function subscribePrefs(fn: () => void): () => void {
  ensureStorageSync();
  if (cachedPrefs === null) loadPrefs();
  return emitter.subscribe(fn);
}

export const usePrefs = (): CodinputPrefs => useSyncExternalStore(subscribePrefs, getPrefsSnapshot, getPrefsSnapshot);
export function usePref<T>(selector: (prefs: CodinputPrefs) => T): T {
  const get = useCallback(() => selector(getPrefsSnapshot()), [selector]);
  return useSyncExternalStore(subscribePrefs, get, get);
}

if (typeof window !== 'undefined') loadPrefs();
