/** 权限预设：标签映射、确认文案与命令通道/草稿交换应用（含安全恢复定时清理）。 */
import type { InputActions } from './host-types';
import { stash } from './services';
import { diagDebug } from './diag';
import { t, tOptional } from './i18n';

export const PERMISSION_PRESET_IDS: readonly string[] = ['read-only', 'workspace-write', 'danger-full-access'];
export const presetLabel = (id: string): string => tOptional(`perm.preset.${id}`) ?? id;

export interface PermissionProjection {
  readonly currentValue: string;
  readonly options: readonly { value: string; name: string; description?: string }[];
}
export interface PermissionOutcome { readonly ok: boolean; readonly via: 'command' | 'draft-exchange'; readonly message?: string }

export const fullAccessConfirm = () => ({
  title: t('perm.confirmTitle'),
  description: t('perm.warning'),
  acknowledgeLabel: t('perm.ack'),
  cancelLabel: t('perm.cancel'),
  enableLabel: t('perm.confirmEnable'),
});

export function permissionLabel(value: string, name: string): string {
  if (PERMISSION_PRESET_IDS.includes(value) && (name === value || name === presetLabel(value))) return presetLabel(value);
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)
    ? name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
    : name;
}

export async function applyViaCommand(sessionId: string, preset: string): Promise<PermissionOutcome | null> {
  const session = stash.sessions?.binding(sessionId)?.session;
  if (typeof session?.command !== 'function') return null;
  try {
    const res = await session.command(`/permission ${preset}`);
    return res?.ok && res.value?.matched !== false
      ? { ok: true, via: 'command' }
      : { ok: false, via: 'command', message: t('perm.channelRejected') };
  } catch (error) {
    diagDebug('permission command failed', error);
    return { ok: false, via: 'command', message: String(error) };
  }
}

const pendingRestoreTimers = new Map<string, number>();

export function disposePermissionTimers(): void {
  for (const timer of pendingRestoreTimers.values()) window.clearTimeout(timer);
  pendingRestoreTimers.clear();
}

export function applyViaDraftExchange(
  preset: string,
  actions: InputActions,
  currentDraft: string,
  sessionId?: string,
): PermissionOutcome {
  try {
    const commandLine = `/permission ${preset}`;
    const timerKey = sessionId ?? '__default__';
    const prev = pendingRestoreTimers.get(timerKey);
    if (prev !== undefined) window.clearTimeout(prev);
    actions.setDraft(commandLine);
    actions.submit();
    const timer = window.setTimeout(() => {
      if (pendingRestoreTimers.get(timerKey) === timer) pendingRestoreTimers.delete(timerKey);
      try {
        const snap = sessionId ? stash.conversation?.input.shell(sessionId)?.state?.getSnapshot?.() : undefined;
        if (snap && (snap.phase !== 'plain' || (snap.draft !== '' && snap.draft !== commandLine))) return;
        actions.setDraft(currentDraft);
      } catch (error) {
        diagDebug('permission draft restore failed', error);
      }
    }, 600);
    pendingRestoreTimers.set(timerKey, timer);
    return { ok: true, via: 'draft-exchange' };
  } catch (error) {
    diagDebug('permission draft-exchange failed', error);
    return { ok: false, via: 'draft-exchange', message: String(error) };
  }
}

export async function applyPermission(
  sessionId: string,
  preset: string,
  actions: InputActions | undefined,
  currentDraft: string,
): Promise<PermissionOutcome> {
  return (await applyViaCommand(sessionId, preset)) ?? (actions
    ? applyViaDraftExchange(preset, actions, currentDraft, sessionId)
    : { ok: false, via: 'draft-exchange', message: t('perm.noInputSurface') });
}
