/** 触发管线对接：track 上报、菜单键盘仲裁与指令按钮程序化唤起。 */
import type { ComposerKeyboard, InputState, InputTriggerController } from './host-types';
import { diagDebug } from './diag';

const TIERS = {
  plain: Object.freeze({ tier: 'plain' } as const),
  claimed: Object.freeze({ tier: 'claimed' } as const),
  frozen: Object.freeze({ tier: 'frozen' } as const),
};
const ARBITRATE_KEYS: Readonly<Record<string, 'up' | 'down' | 'enter' | 'escape' | 'tab'>> = {
  ArrowUp: 'up', ArrowDown: 'down', Enter: 'enter', Escape: 'escape', Tab: 'tab',
};

export const triggerTier = (phase: InputState['phase']): { readonly tier: 'plain' | 'claimed' | 'frozen' } =>
  phase === 'plain' ? TIERS.plain : phase === 'claimed' ? TIERS.claimed : TIERS.frozen;

export function reportTrack(
  triggers: InputTriggerController | undefined,
  draft: string,
  caret: number,
  state: InputState | undefined,
): void {
  if (!triggers || !state) return;
  try { triggers.track(draft, caret, triggerTier(state.phase), state.draftRev); }
  catch (error) { diagDebug('track failed', error); }
}

export function openCommandMenu(
  triggers: InputTriggerController | undefined,
  keyboard: ComposerKeyboard | undefined,
  caret: number,
): void {
  if (!triggers) return;
  try {
    const draft = keyboard?.snapshot?.draft ?? '';
    const draftRev = keyboard?.snapshot?.draftRev ?? 0;
    const pos = Math.min(draft.length, Math.max(0, Number.isFinite(caret) ? Math.trunc(caret) : 0));
    keyboard?.dismissPopup();
    triggers.toggleSource('command', {
      trigger: '/', query: '', quoted: false,
      position: draft.slice(0, pos).trim() === '' ? 'leading' : 'inline',
      span: { start: pos, end: pos, draftRev },
    });
  } catch (error) {
    diagDebug('openCommandMenu failed', error);
  }
}

export function arbitrateForMenu(
  triggers: InputTriggerController | undefined,
  event: KeyboardEvent,
  composing: boolean,
): boolean {
  if (!triggers || event.ctrlKey || event.metaKey || event.altKey) return false;
  const key = ARBITRATE_KEYS[event.key];
  if (!key) return false;
  try { return triggers.menu.getSnapshot().open && triggers.arbitrate(key, composing) !== 'pass'; }
  catch (error) { diagDebug('arbitrateForMenu failed', error); return false; }
}

export function adjudicateSpace(triggers: InputTriggerController | undefined): boolean {
  try { return triggers ? triggers.onSpace() : false; } catch { return false; }
}
