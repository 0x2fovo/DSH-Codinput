/** `/codinput` 命令贡献（切换接管并安全清理命令 token）与空查询菜单排序补位。 */
import type { ClientContext, CommandUiFace } from './host-types';
import { stash } from './services';
import { loadPrefs, savePrefs } from './prefs';
import { carriedSessionIds, requestSidebarTabClose } from './sideinput';
import { t } from './i18n';
import { IconCodinputCommand16 } from './icons';
import { diagWindow, runGuarded } from './diag';

const nonEmpty = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

function stripCommandToken(sessionId: string | undefined): void {
  if (!sessionId) return;
  try {
    const actx = stash.sessions?.scope(sessionId);
    if (!actx || !stash.conversation) return;
    const input = stash.conversation.input.for(actx);
    const draft = input.state?.getSnapshot?.().draft ?? '';
    const leading = draft.replace(/^\s+/, '');
    if (!leading.toLowerCase().startsWith('/codinput')) return;
    const rest = leading.slice(9);
    if (rest !== '' && !/^\s/.test(rest)) return;
    const next = rest.replace(/^\s+/, '');
    if (next !== draft) input.setDraft(next);
  } catch { /* ignore */ }
}

function extractSessionId(args: readonly unknown[]): string | undefined {
  for (const arg of args) {
    if (nonEmpty(arg)) return arg as string;
    if (!arg || typeof arg !== 'object') continue;
    const r = arg as Record<string, unknown>;
    const s = r['session'] as Record<string, unknown> | undefined;
    const c = r['ctx'] as Record<string, unknown> | undefined;
    const found = nonEmpty(r['sessionId']) ?? nonEmpty(s?.['id']) ?? nonEmpty(s?.['sessionId'])
      ?? nonEmpty(c?.['sessionId']) ?? nonEmpty(r['id']);
    if (found) return found;
  }
  return undefined;
}

function moveRow<T extends { name: string }>(list: T[], name: string, locate: (rows: readonly T[]) => number): T[] {
  const at = list.findIndex((r) => r.name === name);
  const target = at === -1 ? -1 : locate(list);
  if (at === -1 || target < 0 || target === at || target === at + 1) return list;
  const moved = [...list];
  moved.splice(at, 1);
  moved.splice(target > at ? target - 1 : target, 0, list[at]);
  return moved;
}

export function registerCodinputCommand(ctx: ClientContext): void {
  runGuarded('command.register', () => {
    ctx.inject(['commandUi'], (scope) => {
      const commandUi = scope['commandUi'] as CommandUiFace | undefined;
      if (typeof commandUi?.register !== 'function') {
        diagWindow().__dshCodinputShell['command'] = 'commandUi-unavailable';
        return;
      }
      if (typeof commandUi.candidates === 'function') {
        const hadOwn = Object.prototype.hasOwnProperty.call(commandUi, 'candidates');
        const original = commandUi.candidates;
        let active = true;
        const patched = (session: unknown, req: { query: string }) =>
          Promise.resolve(original.call(commandUi, session, req)).then((rows) => {
            if (!active || req.query !== '' || !Array.isArray(rows)) return rows;
            let list = rows as { name: string; section?: string }[];
            const addSec = list.find((r) => r.name === 'goal' || r.name === 'plan' || r.name === 'feedback')?.section;
            if (addSec !== undefined) {
              list = moveRow(list, 'file', (all) => all.findIndex((r) => r.section === addSec && r.name !== 'file'));
            }
            return moveRow(list, 'codinput', (all) => {
              const own = all.find((r) => r.name === 'codinput');
              if (!own) return -1;
              const first = all.findIndex((r) => r.section === own.section && r.name !== 'codinput' && r.name.toLowerCase() > 'codinput');
              if (first !== -1) return first;
              for (let i = all.length - 1; i >= 0; i--) if (all[i]?.section === own.section) return i + 1;
              return -1;
            });
          });
        commandUi.candidates = patched;
        ctx.effect(() => () => {
          active = false;
          if (commandUi.candidates !== patched) return;
          if (hadOwn) commandUi.candidates = original;
          else delete commandUi.candidates;
        }, 'dsh-codinput: slash order patch');
      }
      ctx.effect(() => commandUi.register({
        name: 'codinput',
        description: () => (loadPrefs().enabled ? t('cmd.exit') : t('cmd.enter')),
        icon: IconCodinputCommand16,
        available: () => true,
        ui: {
          kind: 'action',
          run: (...args: unknown[]) => {
            const sid = extractSessionId(args);
            const active = diagWindow().__dshCodinputSessionId;
            const targets = sid ? [sid] : new Set([...(active ? [active] : []), ...carriedSessionIds()]);
            for (const id of targets) stripCommandToken(id);
            if (!savePrefs({ enabled: !loadPrefs().enabled }).enabled) {
              for (const carried of carriedSessionIds()) requestSidebarTabClose(carried);
            }
          },
        },
      }), 'dsh-codinput: /codinput contribution');
      diagWindow().__dshCodinputShell['command'] = 'registered';
    });
  });
}
