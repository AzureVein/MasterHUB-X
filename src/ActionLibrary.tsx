import { Fragment, useContext, useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { AppWindow, ArrowDownAZ, ArrowDownWideNarrow, Check, ChevronDown, Clock, FolderOpen, Hourglass, LayoutGrid, List, Monitor, Music, Search, TextCursorInput, Volume2, WandSparkles, type LucideIcon } from 'lucide-react';
import { ABOUT_WAIT, aboutAction } from './actionHelp';
import { Hints } from './ActionHint';
import { ORDERS, UsesContext, saveOrder, savedOrder, sortActions, type ActionOrder } from './actionOrder';
import { locale, t } from './i18n';
import { ActionIcon, IntegrationIcon } from './icons';
import { INTEGRATIONS, INTEGRATION_IDS, orderByUse, recentIntegrations, rememberIntegration, type IntegrationId } from './integrations';
import { ACTIONS, CATEGORIES, actionName, actionTitle, inLibrary } from './model';
import { phaseText } from './obs';
import { PROGRAM_SETS, findFunctions, functionAction, nameOf, type ProgramFunction, type ProgramSet } from './programSets';
import type { Action, ActionType } from './types';
import { useMenu } from './ui';
import { homePhaseText } from './home';
import { spotifyPhaseText } from './spotify';
import { streamlabsPhaseText } from './streamlabs';
import { twitchPhaseText } from './twitch';
import { StreamlabsContext, TwitchContext } from './useStreaming';
import { ClaudeContext } from './useClaude';
import { HomeContext } from './useHome';
import { ObsContext } from './useObs';
import { SpotifyContext } from './useSpotify';

const ALL: string = CATEGORIES[0];
/** A shorter list is easy to look through without categories. */
const SHORT_LIST = 20;
const CATEGORY_ICONS: Record<(typeof CATEGORIES)[number], LucideIcon> = {
  Wszystkie: List, 'Programy i pliki': FolderOpen, 'Edycja i tekst': TextCursorInput, Multimedia: Music, 'Dźwięk i mikrofon': Volume2,
  'Okna i ekran': AppWindow, 'Czas i informacje': Clock, Komputer: Monitor, 'Moduły i strony': LayoutGrid,
};
/** More of them would be hard to look through. */
const FOUND_LIMIT = 30;

interface ActionLibraryProps {
  types: ActionType[];
  current?: ActionType;
  /** What this place could do, the best first. */
  suggested?: Action[];
  /** Puts suggestions on all free keys of the page. */
  onFill?: { count: number; run: () => void };
  /** A text to search for at the start. */
  startSearch?: string;
  onStarted?: () => void;
  /** `ready` is a function of a program, which needs no settings. */
  onPick: (type: ActionType, ready?: Action) => void;
  /** Adds waiting to the list, which is a step and not an action. */
  onWait?: () => void;
  onDragStart?: (type: ActionType, ready?: Action) => void;
  onDragEnd?: () => void;
}

/** A list of actions. Those of an integration are shown after choosing it or by the search, so that the list stays short. */
export function ActionLibrary({ types, current, suggested = [], onFill, startSearch, onStarted, onPick, onWait, onDragStart, onDragEnd }: ActionLibraryProps) {
  const [picked, setPicked] = useState<string>(ALL);
  /** The integration of the selected action. It gives way to a choice of the user. */
  const [own, setOwn] = useState<IntegrationId>();
  const [search, setSearch] = useState(startSearch ?? '');
  useEffect(() => { if (startSearch) onStarted?.(); }, []);
  const integration = current && ACTIONS[current].integration;
  // The action of the selected control should be on the list.
  useEffect(() => {
    setOwn(integration);
    if (current && !integration) setPicked((name) => name in INTEGRATIONS || (current !== 'keys' && PROGRAM_SETS.some(({ id }) => id === name)) ? ALL : name);
  }, [current, integration]);
  const has = (name: string) => types.some((type) => inLibrary(type, name));
  const categories = types.filter((type) => inLibrary(type, ALL)).length > SHORT_LIST ? CATEGORIES.filter((name) => name === ALL || has(name)) : [];
  const integrations = INTEGRATION_IDS.filter(has);
  const sets = types.includes('keys') ? PROGRAM_SETS : [];
  // A category that this list does not have gives way to the whole list.
  const category = own ?? ([...categories, ...integrations, ...sets.map(({ id }) => id)].includes(picked) ? picked : ALL);
  const wanted = search.trim().toLowerCase();
  const found = (...names: string[]) => names.some((name) => name.toLowerCase().includes(wanted));
  const uses = useContext(UsesContext);
  const [order, setOrder] = useState(savedOrder);
  const fitting = types.filter((type) => {
    const owner = ACTIONS[type].integration;
    return wanted ? found(actionName(type), owner ? t(INTEGRATIONS[owner].name) : '', aboutAction(type)) : inLibrary(type, category);
  });
  const sorted = sortActions(fitting, actionName, locale(), order === 'use' ? uses : {});
  // A name says more than a word somewhere in the description.
  const shown = wanted ? [...sorted.filter((type) => found(actionName(type))), ...sorted.filter((type) => !found(actionName(type)))] : sorted;
  const chosenSet = sets.find(({ id }) => id === category);
  const functions: { set?: ProgramSet; item: ProgramFunction }[] = wanted ? (sets.length ? findFunctions(wanted).slice(0, FOUND_LIMIT) : []) : chosenSet?.functions.map((item) => ({ item })) ?? [];
  // By use, the most needed ones come first whatever they are about.
  const groups = !wanted && category === ALL && categories.length && order !== 'use'
    ? categories.slice(1).map((title) => ({ title: title as string, items: shown.filter((type) => inLibrary(type, title)) }))
    : [{ title: '', items: shown }];
  const waits = onWait && (wanted ? found(t('Czekaj'), t(ABOUT_WAIT)) : category === ALL);
  const choose = (name: string) => { setPicked(name); setOwn(undefined); setSearch(''); };
  const pick = (type: ActionType) => {
    const owner = ACTIONS[type].integration;
    if (owner) rememberIntegration(owner);
    onPick(type);
  };
  const startDrag = (event: DragEvent, type: ActionType, ready?: Action) => {
    event.dataTransfer.setData('text/plain', ready?.name ?? actionName(type));
    event.dataTransfer.effectAllowed = 'copy';
    onDragStart?.(type, ready);
  };
  return (
    <>
      <div className="list-tools">
        <label className="search"><Search size={18} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('Szukaj akcji')} aria-label={t('Szukaj akcji')} /></label>
        {integrations.length + sets.length > 0 && <IntegrationPicker ids={integrations} sets={sets} chosen={wanted ? '' : category} onChoose={choose} />}
      </div>
      <div className="list-tools">
        {categories.length > 0 && <CategoryPicker names={categories} count={(name) => types.filter((type) => inLibrary(type, name)).length} chosen={wanted ? '' : category} onChoose={choose} />}
        <span className="spacer" />
        <OrderPicker order={order} onChange={(next) => { saveOrder(next); setOrder(next); }} />
      </div>
      <Hints className="actions">
        {!wanted && category === ALL && suggested.length > 0 && <><h3>{t('Podpowiedzi')}</h3>
          {suggested.map((action) => <button key={`${action.type}:${action.param}`} data-suggested={action.type} data-about={aboutAction(action.type)} draggable={Boolean(onDragStart)} onClick={() => onPick(action.type, action)} onDragStart={(event) => startDrag(event, action.type, action)} onDragEnd={onDragEnd}>
            <ActionIcon action={action} /><span>{actionTitle(action)}{!action.name && action.param && ACTIONS[action.type].param?.options?.includes(action.param) && <small>{t(action.param)}</small>}</span></button>)}
          {onFill && <button className="wide" data-field="fill-keys" onClick={onFill.run}><WandSparkles size={20} /><span>{t('Wypełnij wolne przyciski ({0})', onFill.count)}<small>{t('Dostaną kolejne podpowiedzi. Całość cofniesz jednym kliknięciem.')}</small></span></button>}</>}
        {waits && <button data-action="wait" data-about={t(ABOUT_WAIT)} onClick={onWait}><Hourglass size={20} /><span>{t('Czekaj')}</span></button>}
        {groups.map(({ title, items }) => <Fragment key={title}>{title && <h3>{t(title)}</h3>}{items.map((type) => (
          <button key={type} data-action={type} data-about={aboutAction(type)} draggable={Boolean(onDragStart)} aria-pressed={current === undefined ? undefined : current === type} onClick={() => pick(type)} onDragStart={(event) => startDrag(event, type)} onDragEnd={onDragEnd}>
            <ActionIcon action={{ type }} /><span>{actionName(type)}</span>
          </button>
        ))}</Fragment>)}
        {functions.map(({ set, item }) => {
          const ready = functionAction(item);
          return (
            <button key={`${set?.id}:${item.keys}`} data-function={item.keys} title={item.keys} draggable={Boolean(onDragStart)} onClick={() => onPick('keys', ready)} onDragStart={(event) => startDrag(event, 'keys', ready)} onDragEnd={onDragEnd}>
              <ActionIcon action={ready} /><span>{ready.name}{set && <small>{nameOf(set)}</small>}</span>
            </button>
          );
        })}
        {!shown.length && !functions.length && !waits && <p className="hint">{t('Nie ma takiej akcji. Spróbuj innego słowa.')}</p>}
      </Hints>
    </>
  );
}

interface CategoryPickerProps { names: readonly (typeof CATEGORIES)[number][]; count: (name: string) => number; chosen: string; onChoose: (name: string) => void }

function CategoryPicker({ names, count, chosen, onChoose }: CategoryPickerProps) {
  const menu = useMenu();
  const shown = names.find((name) => name === chosen);
  const Icon = CATEGORY_ICONS[shown ?? names[0]];
  return (
    <div className="menu-anchor category-picker" ref={menu.ref} data-chosen={(shown && shown !== ALL) || undefined}>
      <button className="button" title={t('Wybierz kategorię')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><Icon size={18} /><span>{t(shown ?? 'Kategorie')}</span><ChevronDown size={16} /></button>
      {menu.open && <div className="menu">
        {names.map((name) => {
          const Own = CATEGORY_ICONS[name];
          return <button key={name} data-category={name} onClick={() => { menu.setOpen(false); onChoose(name); }}><Own size={18} /><span>{t(name)}</span>{chosen === name ? <Check size={18} /> : <small>{count(name)}</small>}</button>;
        })}
      </div>}
    </div>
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

type Choice = { id: string; name: string; note?: string; icon: ReactNode };

/** The last used integration or program at hand, and the others on a list. */
function IntegrationPicker({ ids, sets, chosen, onChoose }: { ids: IntegrationId[]; sets: ProgramSet[]; chosen: string; onChoose: (id: string) => void }) {
  const menu = useMenu();
  const { phase } = useContext(ObsContext);
  const [recent, setRecent] = useState(recentIntegrations);
  const [search, setSearch] = useState('');
  const state: Partial<Record<IntegrationId, string>> = { obs: phaseText(phase), home: homePhaseText(useContext(HomeContext).phase), spotify: spotifyPhaseText(useContext(SpotifyContext).phase), twitch: twitchPhaseText(useContext(TwitchContext).phase), streamlabs: streamlabsPhaseText(useContext(StreamlabsContext).phase), claude: useContext(ClaudeContext).setup.on ? t('Włączone') : t('Wyłączone') };
  const inOrder = (items: Choice[]) => orderByUse(items, recent).map((id) => items.find((item) => item.id === id)!);
  const own = inOrder(ids.map((id) => ({ id, name: INTEGRATIONS[id].name, note: state[id], icon: <IntegrationIcon id={id} size={18} /> })));
  const programs = inOrder(sets.map((set) => ({ id: set.id, name: nameOf(set), icon: <ActionIcon action={{ type: 'keys', icon: set.icon }} size={18} /> })));
  const all = [...own, ...programs];
  const shown = all.find(({ id }) => id === chosen);
  const wanted = search.trim().toLowerCase();
  const sections = [{ title: t('Integracje'), items: own }, { title: t('Funkcje programów'), items: programs }].map(({ title, items }) => ({ title, items: items.filter(({ name }) => name.toLowerCase().includes(wanted)) })).filter(({ items }) => items.length);
  const choose = (id: string) => { menu.setOpen(false); setRecent(rememberIntegration(id)); onChoose(id); };
  return (
    <div className="menu-anchor right integration-picker" ref={menu.ref} data-chosen={shown !== undefined || undefined}>
      <button className="button" title={t('Wybierz program lub integrację')} aria-expanded={menu.open} onClick={() => { setSearch(''); menu.setOpen(!menu.open); }}>{shown?.icon}<span>{shown?.name ?? t('Integracje')}</span><ChevronDown size={16} /></button>
      {menu.open && <div className="menu profile-list">
        <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={t('Szukaj programu')} aria-label={t('Szukaj programu')} onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && sections.length) choose(sections[0].items[0].id); }} /></label>
        <div className="profile-sections">
          {sections.map(({ title, items }) => <section key={title}><h3>{title}</h3>
            {items.map(({ id, name, note, icon }) => <button key={id} data-integration={id} onClick={() => choose(id)}>{icon}<span>{name}{note && <small>{note}</small>}</span>{chosen === id && <Check size={18} />}</button>)}
          </section>)}
          {!sections.length && <p className="hint">{t('Nie ma takiego programu.')}</p>}
        </div>
      </div>}
    </div>
  );
}
