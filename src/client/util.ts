/** 跨模块基础工具：数值夹取、系统减弱动效订阅、错误格式化与插件归属判定。 */

export const PLUGIN_ID = 'dsh-codinput';

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

export function subscribeReducedMotion(listener: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  let query: MediaQueryList;
  try {
    query = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    return () => {};
  }
  const onChange = (): void => {
    listener(query.matches);
  };
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  const legacy = query as MediaQueryList & {
    addListener?(fn: () => void): void;
    removeListener?(fn: () => void): void;
  };
  if (typeof legacy.addListener === 'function') {
    legacy.addListener(onChange);
    return () => legacy.removeListener?.(onChange);
  }
  return () => {};
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

/** 条目归属是否属于本插件（含动态包前缀 `dyn/dsh-codinput`）。 */
export function isOwnRegistrant(registrant: unknown): boolean {
  return registrant === PLUGIN_ID || registrant === `dyn/${PLUGIN_ID}`;
}
