import { useContext, useEffect, useState, type DragEvent } from 'react';
import { ArrowDownAZ, ArrowDownWideNarrow, Check, ChevronDown, Hourglass, Search } from 'lucide-react';
import { ORDERS, UsesContext, saveOrder, savedOrder, sortActions, type ActionOrder } from './actionOrder';
import { locale, t } from './i18n';
import { ActionIcon, IntegrationIcon } from './icons';
import { INTEGRATIONS, INTEGRATION_IDS, orderByUse, recentIntegrations, rememberIntegration, type IntegrationId } from './integrations';
import { ACTIONS, CATEGORIES, TURN_CATEGORY, actionName, inLibrary } from './model';
import { phaseText } from './obs';
import type { ActionType } from './types';
import { useMenu } from './ui';
import { ObsContext } from './useObs';

const ALL = CATEGORIES[0];

interface ActionLibraryProps {
  title: string;
  types: ActionType[];
  current?: ActionType;
  onPick: (type: ActionType) => void;
  /** Adds a tile for waiting, which is a step and not an action. */
  onWait?: () => void;
  onDragStart?: (type: ActionType) => void;
  onDragEnd?: () => void;
}

/** Tiles with actions. Those of an integration are shown after choosing it or by the search, so that the list stays short. */
export function ActionLibrary({ title, types, current, onPick, onWait, onDragStart, onDragEnd }: ActionLibraryProps) {
  const [picked, setPicked] = useState<string>(ALL);
  /** The integration of the selected action. It gives way to a choice of the user. */
  const [own, setOwn] = useState<IntegrationId>();
  const category = own ?? picked;
  const [search, setSearch] = useState('');
  const integration = current && ACTIONS[current].integration;
  // The action of the selected control should be on the list.
  useEffect(() => {
    setOwn(integration);
    if (current && !integration) setPicked((name) => name in INTEGRATIONS ? ALL : name);
  }, [current, integration]);
  const has = (name: string) => types.some((type) => inLibrary(type, name));
  const categories = [ALL, TURN_CATEGORY, ...CATEGORIES.slice(1)].filter((name) => name === ALL || has(name));
  // With one kind of actions there is nothing to choose from.
  const chips = categories.length > 2 ? categories : [ALL];
  const integrations = INTEGRATION_IDS.filter(has);
  const wanted = search.trim().toLowerCase();
  const found = (...names: string[]) => names.some((name) => name.toLowerCase().includes(wanted));
  const uses = useContext(UsesContext);
  const [order, setOrder] = useState(savedOrder);
  const fitting = types.filter((type) => {
    const owner = ACTIONS[type].integration;
    return wanted ? found(actionName(type), owner ? INTEGRATIONS[owner].name : '') : inLibrary(type, category);
  });
  const shown = sortActions(fitting, actionName, locale(), order === 'use' ? uses : {});
  const waits = onWait && (wanted ? found(t('Czekaj')) : category === ALL);
  const choose = (name: string) => { setPicked(name); setOwn(undefined); setSearch(''); };
  const pick = (type: ActionType) => {
    const owner = ACTIONS[type].integration;
    if (owner) rememberIntegration(owner);
    onPick(type);
  };
  const startDrag = (event: DragEvent, type: ActionType) => {
    event.dataTransfer.setData('text/plain', actionName(type));
    event.dataTransfer.effectAllowed = 'copy';
    onDragStart?.(type);
  };
  return (
    <>
      <div className="drawer-head">
        <h2>{title}</h2>
        {chips.map((name) => <button key={name} className="chip" aria-pressed={!wanted && category === name} onClick={() => choose(name)}>{t(name)}</button>)}
        {integrations.length > 0 && <IntegrationPicker ids={integrations} chosen={wanted ? '' : category} onChoose={choose} />}
        <OrderPicker order={order} onChange={(next) => { saveOrder(next); setOrder(next); }} />
        <label className="search"><Search size={18} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('Szukaj')} aria-label={t('Szukaj akcji')} /></label>
      </div>
      <div className="tiles">
        {waits && <button data-action="wait" onClick={onWait}><Hourglass size={20} /><span>{t('Czekaj')}</span></button>}
        {shown.map((type) => (
          <button key={type} data-action={type} draggable={Boolean(onDragStart)} aria-pressed={current === undefined ? undefined : current === type} onClick={() => pick(type)} onDragStart={(event) => startDrag(event, type)} onDragEnd={onDragEnd}>
            <ActionIcon action={{ type }} /><span>{actionName(type)}</span>
          </button>
        ))}
        {!shown.length && !waits && <p className="hint">{t('Nie ma takiej akcji. Spróbuj innego słowa.')}</p>}
      </div>
    </>
  );
}

function OrderPicker({ order, onChange }: { order: ActionOrder; onChange: (order: ActionOrder) => void }) {
  const menu = useMenu();
  const title = t('Kolejność: {0}', t(ORDERS[order]).toLowerCase());
  return (
    <div className="menu-anchor right order-picker" ref={menu.ref}>
      <button className="icon-button" data-field="order" title={title} aria-label={title} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>{order === 'use' ? <ArrowDownWideNarrow size={18} /> : <ArrowDownAZ size={18} />}</button>
      {menu.open && <div className="menu">
        {(Object.keys(ORDERS) as ActionOrder[]).map((id) => <button key={id} data-order={id} onClick={() => { menu.setOpen(false); onChange(id); }}><span>{t(ORDERS[id])}</span>{order === id && <Check size={18} />}</button>)}
      </div>}
    </div>
  );
}

/** The last used integration at hand, and the others on a list. */
function IntegrationPicker({ ids, chosen, onChoose }: { ids: IntegrationId[]; chosen: string; onChoose: (id: IntegrationId) => void }) {
  const menu = useMenu();
  const { phase } = useContext(ObsContext);
  const [recent, setRecent] = useState(recentIntegrations);
  const ordered = orderByUse(ids.map((id) => ({ id, name: INTEGRATIONS[id].name })), recent);
  const shown = ordered.find((id) => id === chosen) ?? ordered[0];
  const state: Partial<Record<IntegrationId, string>> = { obs: phaseText(phase) };
  const choose = (id: IntegrationId) => { menu.setOpen(false); setRecent(rememberIntegration(id)); onChoose(id); };
  return (
    <div className="menu-anchor integration-picker" ref={menu.ref} data-chosen={chosen === shown || undefined}>
      <button className="chip" aria-pressed={chosen === shown} onClick={() => choose(shown)}><IntegrationIcon id={shown} size={16} />{INTEGRATIONS[shown].name}</button>
      <button className="chip" title={t('Wybierz integrację')} aria-label={t('Wybierz integrację')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><ChevronDown size={16} /></button>
      {menu.open && <div className="menu">
        {ordered.map((id) => <button key={id} data-integration={id} onClick={() => choose(id)}><IntegrationIcon id={id} size={18} /><span>{INTEGRATIONS[id].name}<small>{state[id]}</small></span>{chosen === id && <Check size={18} />}</button>)}
      </div>}
    </div>
  );
}
