/** dsh-codinput 客户端入口：槽位/命令/样式/扩展注册均由 `ctx.effect` 托管回收。 */
import {
  userMarkdownRegistrations, userTextMarkdownRegistration, userTextMarkdownRule,
} from './components/UserMessageMarkdown';
import type { ClientContext, SidebarRightTabsFace, SlotRegisterOptions, UiConversationFace } from './host-types';
import { installServices } from './services';
import { injectStyles } from './styles';
import { diagError, diagWindow, runGuarded } from './diag';
import { PLUGIN_ID } from './util';
import { loadPrefs, subscribePrefs, installPrefsSync } from './prefs';
import { clearFontCssVars, disposeCustomFonts, hydrateCustomFonts, syncFontCssVars } from './fonts';
import { clearSidebarInput, isAnySidebarInputCarried, subscribeSidebarInput } from './sideinput';
import { clearBarInjectedAll } from './barinject';
import { resetEditorCaches } from './cm';
import { cancelChatFlip } from './float-flip';
import { disposePermissionTimers } from './permission';
import { cancelFloatDrag } from './components/FloatingShell';
import { barRegistration, CodinputBar } from './components/CodinputBar';
import { registerHeavyMarkdown } from './markdown/heavy';
import { sidebarBodyRegistration, sidebarTabDefinition, sidebarTitleRegistration } from './sidebar';
import { settingsRegistration } from './settings';
import { registerCodinputCommand } from './command';

export const name = PLUGIN_ID;
export const inject = ['slots', 'conversation'];

function tryRegister(doRegister: () => (() => void) | void, label: string, onExhausted?: () => void): () => void {
  let cancelled = false;
  let timer = 0;
  let disposer: (() => void) | undefined;
  const attempt = (remaining: number): void => {
    if (cancelled) return;
    try {
      const off = doRegister();
      if (cancelled) { off?.(); return; }
      disposer = typeof off === 'function' ? off : undefined;
      diagWindow().__dshCodinputShell[label] ??= 'registered';
      return;
    } catch (error) {
      if (remaining <= 0) {
        diagError(label, error);
        diagWindow().__dshCodinputShell[label] = 'failed';
        onExhausted?.();
        return;
      }
    }
    timer = window.setTimeout(() => attempt(remaining - 1), 250);
  };
  attempt(60);
  return () => {
    cancelled = true;
    if (timer !== 0) window.clearTimeout(timer);
    const off = disposer;
    disposer = undefined;
    try { off?.(); } catch (error) { diagError(`${label}.dispose`, error); }
  };
}

interface ReactiveHooks { onMount?: () => void; onAlreadyMounted?: () => void; onBeforeUnmount?: () => void }

function createReactiveSlot(label: string, wanted: () => boolean, mount: () => () => void, hooks: ReactiveHooks = {}) {
  let disposer: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;
  const unmount = (): void => {
    hooks.onBeforeUnmount?.();
    cancelRetry?.();
    cancelRetry = null;
    const off = disposer;
    disposer = null;
    if (!off) return;
    try { off(); }
    catch (error) { diagError(`${label}.dispose`, error); }
    finally { diagWindow().__dshCodinputShell[label] = 'unmounted'; }
  };
  const reconcile = (): void => {
    if (!wanted()) { unmount(); return; }
    if (disposer) { hooks.onAlreadyMounted?.(); return; }
    if (cancelRetry) return;
    let settled = false;
    const clear = (): void => { settled = true; cancelRetry = null; };
    const cancel = tryRegister(() => {
      if (!wanted()) { clear(); return; }
      disposer = mount();
      diagWindow().__dshCodinputShell[label] = 'mounted';
      clear();
      hooks.onMount?.();
    }, label, clear);
    if (!settled) cancelRetry = cancel;
  };
  return { reconcile, unmount };
}

export function apply(ctx: ClientContext): void {
  const dispose = (fn: () => void, label: string): void => ctx.effect(() => fn, `dsh-codinput: ${label}`);
  const regSlot = (seat: { options: SlotRegisterOptions; component: unknown }, label: string): void =>
    dispose(tryRegister(() => ctx.slots.register(seat.options, seat.component), label), label);

  dispose(injectStyles(), 'styles');
  installServices(ctx);
  dispose(installPrefsSync(), 'prefs storage sync');
  dispose(() => {
    cancelFloatDrag(); cancelChatFlip(); resetEditorCaches();
    disposePermissionTimers(); clearSidebarInput(); clearBarInjectedAll();
  }, 'runtime teardown');

  runGuarded('fonts.sync', () => {
    const sync = (): void => syncFontCssVars(loadPrefs());
    sync();
    void hydrateCustomFonts();
    const offPrefs = subscribePrefs(sync);
    dispose(() => { offPrefs(); clearFontCssVars(); disposeCustomFonts(); }, 'font lifecycle');
  });

  runGuarded('md.heavy', () => {
    dispose(registerHeavyMarkdown(), 'md.heavy');
    diagWindow().__dshCodinputShell['md.heavy'] = 'registered';
  });

  runGuarded('console.hook', () => {
    if (window.__dshConsoleHooked) return;
    window.__dshConsoleHooked = true;
    const orig = window.console.error;
    const boundOrig = orig.bind(window.console);
    let active = true;
    const wrapped = (...args: unknown[]): void => {
      if (active) {
        const first = args.find((a) => a instanceof Error);
        if (first) diagError('console.error', first);
      }
      boundOrig(...args);
    };
    window.console.error = wrapped;
    dispose(() => {
      active = false;
      if (window.console.error === wrapped) { window.console.error = orig; window.__dshConsoleHooked = false; }
    }, 'console.error hook');
  });

  runGuarded('slots.entryErrorHook', () => {
    const slots = ctx.slots as unknown as Record<string, unknown>;
    const core = (slots._core ?? slots) as Record<string, unknown>;
    if (typeof core.onEntryError !== 'function') return;
    const off = (core.onEntryError as (fn: (info: Record<string, unknown>) => void) => (() => void) | void)((info) => {
      diagError('slot.entry', (info?.error as Error | undefined) ?? info);
    });
    if (typeof off === 'function') dispose(off, 'slots.onEntryError');
  });

  const bar = barRegistration();
  const barSlot = createReactiveSlot(
    'bar',
    () => loadPrefs().enabled || isAnySidebarInputCarried(),
    () => ctx.slots.register(bar.options, CodinputBar),
  );
  barSlot.reconcile();
  const offBarPrefs = subscribePrefs(barSlot.reconcile);
  const offBarSide = subscribeSidebarInput(barSlot.reconcile);
  dispose(() => { offBarPrefs(); offBarSide(); barSlot.unmount(); }, 'bar lifecycle');

  runGuarded('md.register', () => {
    const mdWanted = (): boolean => loadPrefs().userMarkdown;
    let userTextMode = false;
    let mdDisposed = false;
    let teardownLegacy: (() => void) | null = null;
    dispose(() => { mdDisposed = true; }, 'md.register dispose guard');

    ctx.inject(['uiConversation'], (scope) => {
      if (mdDisposed || userTextMode) return;
      const uiConv = scope['uiConversation'] as UiConversationFace | undefined;
      if (typeof uiConv?.userText?.register !== 'function') return;
      const registerRule = uiConv.userText.register.bind(uiConv.userText);
      userTextMode = true;
      teardownLegacy?.();
      teardownLegacy = null;
      diagWindow().__dshCodinputShell['md.mode'] = 'user-text';

      const seat = userTextMarkdownRegistration();
      const rule = userTextMarkdownRule();
      let ruleOff: (() => void) | null = null;
      const mountRule = (): void => {
        if (!ruleOff && mdWanted()) { ruleOff = registerRule(rule); diagWindow().__dshCodinputShell['md.textRule'] = 'registered'; }
      };
      const unmountRule = (): void => {
        const off = ruleOff;
        ruleOff = null;
        if (!off) return;
        try { off(); } catch (error) { diagError('md.textRule.dispose', error); }
        finally { diagWindow().__dshCodinputShell['md.textRule'] = 'unmounted'; }
      };
      const slot = createReactiveSlot('md.textNode', mdWanted, () => ctx.slots.register(seat.options, seat.component), {
        onMount: mountRule, onAlreadyMounted: mountRule, onBeforeUnmount: unmountRule,
      });
      slot.reconcile();
      const offPrefs = subscribePrefs(slot.reconcile);
      dispose(() => { offPrefs(); slot.unmount(); }, 'user markdown lifecycle');
    });

    if (!userTextMode) {
      diagWindow().__dshCodinputShell['md.mode'] = 'chat-node';
      const slots = userMarkdownRegistrations().map((s) =>
        createReactiveSlot(`md.${s.options.key ?? ''}`, mdWanted, () => ctx.slots.register(s.options, s.component)),
      );
      const reconcile = (): void => { for (const s of slots) s.reconcile(); };
      reconcile();
      const offPrefs = subscribePrefs(reconcile);
      let disposed = false;
      teardownLegacy = () => { if (!disposed) { disposed = true; offPrefs(); for (const s of slots) s.unmount(); } };
      dispose(() => teardownLegacy?.(), 'user markdown legacy lifecycle');
    }
  });

  runGuarded('sidebar.register', () => {
    ctx.inject(['slots', 'sidebarRightTabs', 'sidebarRight'], (scope) => {
      const tabs = scope['sidebarRightTabs'] as SidebarRightTabsFace | undefined;
      if (typeof tabs?.register !== 'function') { diagError('sidebar', new Error('sidebarRightTabs unavailable')); return; }
      dispose(tabs.register(sidebarTabDefinition()), 'sidebar tab type');
      regSlot(sidebarBodyRegistration(), 'sidebar.body');
      regSlot(sidebarTitleRegistration(), 'sidebar.title');
    });
  });

  runGuarded('settings.register', () => regSlot(settingsRegistration(), 'settings'));
  registerCodinputCommand(ctx);

  // 屏蔽 dockkit 标签页拖动浮动手势（保留点击与关闭按钮），随插件卸载恢复
  runGuarded('draggate.install', () => {
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || event.target.closest('[data-dockkit-tab-close]')) return;
      if (event.target.closest('[data-dockkit-tab]')) event.stopPropagation();
    };
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    dispose(() => document.removeEventListener('pointerdown', onPointerDown, { capture: true }), 'dockkit drag gate');
  });

  runGuarded('diag.boot', () => {
    diagWindow().__dshCodinputShell['apply'] = 'done';
    window.__dshCodinputCtx = ctx;
    dispose(() => { if (window.__dshCodinputCtx === ctx) delete window.__dshCodinputCtx; }, 'diag ctx');
  });
}
