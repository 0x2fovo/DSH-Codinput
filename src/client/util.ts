/** 跨模块基础工具：数值夹取、减弱动效订阅、错误格式化与归属判定。 */
export const PLUGIN_ID = 'dsh-codinput';

export const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));

function getMotionQuery(): MediaQueryList | null {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  } catch {
    return null;
  }
}

export const prefersReducedMotion = (): boolean => getMotionQuery()?.matches === true;

export function subscribeReducedMotion(listener: (reduced: boolean) => void): () => void {
  const query = getMotionQuery();
  if (!query) return () => {};
  const onChange = (): void => listener(query.matches);
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  const legacy = query as MediaQueryList & { addListener?(fn: () => void): void; removeListener?(fn: () => void): void };
  if (typeof legacy.addListener === 'function') {
    legacy.addListener(onChange);
    return () => legacy.removeListener?.(onChange);
  }
  return () => {};
}

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message || error.name : String(error));
export const isOwnRegistrant = (registrant: unknown): boolean => registrant === PLUGIN_ID || registrant === `dyn/${PLUGIN_ID}`;
