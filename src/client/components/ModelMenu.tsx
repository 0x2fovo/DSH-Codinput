import { IconChevronDownOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ModelCatalogModel, ModelProviderGroup, ModelSelection } from '../host-types';
import { t } from '../i18n';
import { MenuCheck } from '../icons';
import { getSessionDirectory, type DirectorySnapshot } from '../modeldir';
import { useService } from '../services';
import { errorMessage } from '../util';
import { MenuSurface } from './MenuSurface';
import { ModelLabel } from './ModelLabel';
import { useMenuAnchor } from './useAnchoredOverlay';
import { useSnapshot } from './useSnapshot';

export interface ModelMenuProps { sessionId: string | undefined; onNotify?(level: 'info' | 'error', text: string): void; }
type MenuView = 'root' | 'models' | 'efforts';

function findCurrent(current: ModelSelection | null, groups: readonly ModelProviderGroup[]) {
  if (!current) return null;
  for (const group of groups) {
    if (group.id !== current.provider) continue;
    const model = group.models.find((m) => m.id === current.model);
    if (model) return { group, model };
  }
  return null;
}

const CellChev = ({ deg }: { deg: number }): JSX.Element => (
  <span className="dci-cellChevron" style={{ transform: `rotate(${deg}deg)` }} aria-hidden="true"><IconChevronDownOutlineRegular size={14} /></span>
);

const RootCell = (p: { subview: 'models' | 'efforts'; label: string; value: ReactNode; onOpen(): void }): JSX.Element => (
  <button type="button" className="dci-cell" role="menuitem" data-subview={p.subview} onClick={p.onOpen} onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); p.onOpen(); } }}>
    <span className="dci-cellLabel">{p.label}</span>
    <span className="dci-cellValue">{p.value}</span>
    <CellChev deg={-90} />
  </button>
);

const BackCell = ({ title, onBack }: { title: string; onBack(): void }): JSX.Element => (
  <button type="button" className="dci-cell" role="menuitem" aria-label={t('menu.back')} onClick={onBack}>
    <CellChev deg={90} />
    <span className="dci-cellLabel">{t('menu.back')}</span>
    <span className="dci-cellValue">{title}</span>
  </button>
);

const RadioItem = (p: { label: ReactNode; tooltip?: string; active: boolean; disabled: boolean; onPick(): void }): JSX.Element => (
  <Tooltip label={p.tooltip ?? ''} side="right" delayMs={400} disabled={!p.tooltip} portal>
    <button type="button" className="dci-item" role="menuitemradio" aria-checked={p.active} disabled={p.disabled} onClick={p.onPick}>
      <span className="dci-itemLabel">{p.label}</span>
      {p.active && <span className="dci-check" aria-hidden="true"><MenuCheck size={16} /></span>}
    </button>
  </Tooltip>
);

export function ModelMenu({ sessionId, onNotify }: ModelMenuProps): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<MenuView>('root');
  const { ref: triggerRef, open, anchor, anchorRect, openMenu: openAnchor, close: closeAnchor } = useMenuAnchor<HTMLButtonElement>();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const prevViewRef = useRef<MenuView>('root');
  const lastSubRef = useRef<'models' | 'efforts'>('models');

  useService('modelDirectories');
  const directory = getSessionDirectory(sessionId);
  const snap = useSnapshot(directory?.store) as DirectorySnapshot | undefined;
  const close = useCallback((): void => { closeAnchor(); setView('root'); }, [closeAnchor]);

  useEffect(() => { close(); }, [sessionId, close]);
  useEffect(() => { if (open && directory) directory.load().catch(() => {}); }, [open, directory]);
  useEffect(() => {
    if (!open) { prevViewRef.current = 'root'; return; }
    if (prevViewRef.current === view) return;
    prevViewRef.current = view;
    const box = contentRef.current;
    if (!box) return;
    const target = view === 'root'
      ? box.querySelector<HTMLElement>(`[data-subview="${lastSubRef.current}"]`) ?? box.querySelector<HTMLElement>('.dci-cell:not(:disabled)')
      : box.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)')
        ?? box.querySelector<HTMLElement>('.dci-item:not(:disabled)')
        ?? box.querySelector<HTMLElement>('.dci-cell:not(:disabled)');
    target?.focus({ preventScroll: true });
  }, [open, view]);

  const enterSub = (next: 'models' | 'efforts'): void => { lastSubRef.current = next; setView(next); };
  const onContentKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (view !== 'root' && (e.key === 'ArrowLeft' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); setView('root'); }
  };

  const current = snap?.current ?? null;
  const groups = snap?.groups ?? [];
  const found = findCurrent(current, groups);
  const currentModelName = !current ? t('tool.modelPlain') : found?.model.name ?? current.model;
  const reasoning = found?.model.reasoning;
  const effectiveEffort = current?.reasoningEffort ?? reasoning?.defaultEffort;
  const currentEffort = !found ? undefined
    : !reasoning ? snap?.retainedEffort
      : effectiveEffort === undefined ? 'Default'
        : reasoning.efforts.find((l) => l.id === effectiveEffort)?.name ?? effectiveEffort;
  const triggerTitle = currentEffort === undefined ? currentModelName : `${currentModelName} · ${currentEffort}`;
  const renderCurrentName = (placement: 'trigger' | 'menu', target: NonNullable<typeof found>): JSX.Element => (
    <ModelLabel provider={{ id: target.group.id, name: target.group.name }} model={target.model} placement={placement} selected fallback={currentModelName} />
  );

  const pick = async (group: ModelProviderGroup, model: ModelCatalogModel, effortId: string | undefined): Promise<void> => {
    if (!directory || busy) return;
    setBusy(true);
    try { await directory.select({ provider: group.id, model: model.id, ...(effortId !== undefined ? { reasoningEffort: effortId } : {}) }); }
    catch (error) { onNotify?.('error', errorMessage(error)); }
    finally { setBusy(false); close(); }
  };

  const effortRows = reasoning
    ? [
        ...(reasoning.defaultEffort === undefined ? [{ key: 'provider-default', effort: undefined as string | undefined, label: 'Default', description: undefined as string | undefined }] : []),
        ...reasoning.efforts.map((e) => ({ key: `effort:${e.id}`, effort: e.id, label: e.name, description: e.description })),
      ]
    : null;

  return (
    <>
      <Tooltip label={t('tool.model', { name: triggerTitle })} side="top" delayMs={500} disabled={open} portal>
        <button
          ref={triggerRef} type="button" className="dci-trigger" data-model="" data-open={open}
          style={{ maxWidth: 'min(360px, 45cqw)' }} disabled={!directory}
          onMouseDown={(e) => e.preventDefault()} onClick={() => (open ? close() : (setView('root'), openAnchor()))}
          aria-haspopup="menu" aria-expanded={open} aria-label={t('tool.model', { name: triggerTitle })}
        >
          <span className="dci-triggerLabel">{found ? renderCurrentName('trigger', found) : currentModelName}</span>
          {currentEffort && <span className="dci-triggerEffort">{currentEffort}</span>}
          <span className="dci-chev" data-open={open} aria-hidden="true"><IconChevronDownOutlineRegular size={14} /></span>
        </button>
      </Tooltip>
      {open && anchor && (
        <MenuSurface anchor={anchor} initialRect={anchorRect} onClose={close} alignEnd minWidth={240} ariaLabel={view === 'efforts' ? t('menu.reasoning') : t('menu.model')}>
          <div ref={contentRef} style={{ display: 'flex', flexDirection: 'column' }} onKeyDown={onContentKeyDown}>
            {view === 'root' && (
              <>
                <RootCell subview="models" label={t('menu.model')} value={found ? renderCurrentName('menu', found) : currentModelName} onOpen={() => enterSub('models')} />
                {reasoning && <RootCell subview="efforts" label={t('menu.reasoning')} value={currentEffort} onOpen={() => enterSub('efforts')} />}
              </>
            )}
            {view === 'models' && (
              <>
                <BackCell title={t('menu.model')} onBack={() => setView('root')} />
                {groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.name}>
                    <div className="dci-menuLabel">{group.name}</div>
                    {group.models.map((model) => {
                      const active = current !== null && current.provider === group.id && current.model === model.id;
                      return (
                        <RadioItem
                          key={model.id} active={active} disabled={busy} tooltip={model.description}
                          onPick={() => void pick(group, model, model.reasoning?.defaultEffort)}
                          label={<ModelLabel provider={{ id: group.id, name: group.name }} model={model} placement="option" selected={active} fallback={model.name} />}
                        />
                      );
                    })}
                  </div>
                ))}
                {groups.length === 0 && <div className="dci-empty">{snap?.status === 'loading' ? t('menu.refreshingModels') : t('menu.noModels')}</div>}
              </>
            )}
            {view === 'efforts' && (
              <>
                <BackCell title={t('menu.reasoning')} onBack={() => setView('root')} />
                {effortRows === null
                  ? <div className="dci-empty">{t('menu.reasoningNone')}</div>
                  : effortRows.map((row) => (
                      <RadioItem key={row.key} active={effectiveEffort === row.effort} disabled={busy}
                        tooltip={row.description} label={row.label} onPick={() => found && void pick(found.group, found.model, row.effort)} />
                    ))}
              </>
            )}
          </div>
        </MenuSurface>
      )}
    </>
  );
}
