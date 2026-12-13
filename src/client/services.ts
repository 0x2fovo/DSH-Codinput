/** 宿主服务 stash 与响应式 `useService`（经 ctx.inject 捕获，卸载时随 ctx.effect 清理）。 */
import { useCallback, useSyncExternalStore } from 'react';
import type {
  ClientContext, ConversationFace, ModelDirectoriesFace,
  SessionsFace, SidebarRightFace, SlotsService,
} from './host-types';
import { runGuarded } from './diag';
import { createEmitter } from './emitter';
import { installI18n } from './i18n';

export interface ServiceStash {
  slots?: SlotsService;
  conversation?: ConversationFace;
  sessions?: SessionsFace;
  modelDirectories?: ModelDirectoriesFace;
  sidebarRight?: SidebarRightFace;
}

const SERVICE_KEYS: readonly (keyof ServiceStash)[] = [
  'slots', 'conversation', 'sessions', 'modelDirectories', 'sidebarRight',
];

export const stash: ServiceStash = {};
const emitter = createEmitter('services');

function setServices(patch: Partial<ServiceStash>): void {
  let changed = false;
  for (const key of Object.keys(patch) as (keyof ServiceStash)[]) {
    if (stash[key] !== patch[key]) {
      (stash as Record<string, unknown>)[key] = patch[key];
      changed = true;
    }
  }
  if (changed) emitter.emit();
}

export const subscribeServices = emitter.subscribe;
export function useService<K extends keyof ServiceStash>(name: K): ServiceStash[K] {
  const get = useCallback(() => stash[name], [name]);
  return useSyncExternalStore(subscribeServices, get, get);
}

export function installServices(ctx: ClientContext): void {
  let disposed = false;
  ctx.effect(() => () => {
    disposed = true;
    const cleared: Partial<ServiceStash> = {};
    for (const key of SERVICE_KEYS) cleared[key] = undefined;
    setServices(cleared);
  }, 'dsh-codinput: services');

  const bind = (scope: string, deps: readonly string[], fn: (s: Record<string, unknown>) => void): void => {
    runGuarded(scope, () => ctx.inject(deps, (s) => { if (!disposed) fn(s); }));
  };

  bind('stash.conversation', ['conversation'], (s) => {
    setServices({ conversation: s['conversation'] as ConversationFace });
  });
  bind('stash.services', ['slots', 'sessions'], (s) => {
    setServices({ slots: s['slots'] as SlotsService, sessions: s['sessions'] as SessionsFace });
  });
  bind('stash.sidebarRight', ['slots', 'sidebarRightTabs', 'sidebarRight'], (s) => {
    setServices({ sidebarRight: s['sidebarRight'] as SidebarRightFace });
  });
  // modelDirectories 内部访问 remote.session，必须连带声明其 static inject 链。
  bind('stash.modelDirectories', ['modelDirectories', 'sessions', 'remote', 'remote.session'], (s) => {
    setServices({ modelDirectories: s['modelDirectories'] as ModelDirectoriesFace });
  });
  bind('i18n.install', ['locale'], (s) => {
    const off = installI18n(s['locale']);
    if (off) ctx.effect(() => off, 'dsh-codinput: i18n');
  });
}
