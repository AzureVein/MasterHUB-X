import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ChevronDown, ChevronUp, FolderOpen, Pencil, Play, Plus, Repeat2, RotateCcw, Trash2 } from 'lucide-react';
import { ParamField, TimerFields, useProblem } from './ActionFields';
import { ActionLibrary } from './ActionLibrary';
import { obsProblem } from './obs';
import { ObsContext } from './useObs';
import { Appearance, ContentLibrary } from './Appearance';
import { layoutOnBase, type Box } from './baseLayout';
import { DialSettings } from './DialSettings';
import { MENU_LIMIT, isMenuSlot, lookKey, menuSlots, moveSlot, nextSlot, setDialMenu, type DialState } from './dialMenu';
import { ActionIcon } from './icons';
import { PAGE_TARGETS, PARENT_PAGE, ROOT_PAGE, backKey, newFolder, newPage, targetPage, topPages } from './keyPages';
import { inDesktopApp, tryAction } from './lib';
import { LIGHTS } from './light';
import { BaseLight } from './LightGlow';
import { changeLook, faceOf } from './looks';
import { LightPanel, type LightTarget } from './LightPanel';
import {
  ACTIONS, ACTION_TYPES, actionName, actionTitle, MODULE_LABELS, controlName, deviceStateLabel,
  gestureFor, gesturesOf, hasScreen, isHeld, isTimer, kindOf, moduleOf, withParam, canAlternate, canSpeedUp, type ActionKind, type NameLookup,
} from './model';
import { ArtDefs, MODULE_CELLS, ModuleArt } from './ModuleArt';
import { useControlTools } from './useControlTools';
import { useTouched } from './useTouched';
import { baseTurn, turnOf } from './orientation';
import { PageStrip } from './PageStrip';
import { ScreenFace, type Face } from './ScreenFace';
import { newMacro } from './macros';
import { GAP_RANGE, type Settings } from './storage';
import type { Action, ActionType, Gesture, Macro, MenuSlot, ModuleId, Orientation, Profile, Show } from './types';
import { freeName } from './names';
import { Segmented, Switch } from './ui';
import type { Place } from './find';
import type { Displays } from './useDisplays';
import type { Hardware } from './useHardware';
import { errorText, localize, t } from './i18n';

const CAPTION_HEIGHT = 30;
/** Width of one cell of the base before scaling. */
const CELL = 75;

export type StudioPanel = 'layout' | 'light';

/** Changes the active profile. `message` offers undo; changes with the same `group` are undone together. */
export type EditProfile = (change: (profile: Profile) => Profile, options: { message?: string; group?: string; /** Waits until the user keeps it or takes it back. */ trial?: boolean; /** All macros, when they change as well. */ macros?: Macro[] }) => void;

interface StudioProps {
  /** Where the search has led. */
  start?: Place;
  /** The active profile with the keys of the open page. */
  profile: Profile;
  /** The same page as the modules show it now. */
  screens: Profile;
  profiles: Profile[];
  names: NameLookup;
  pageId: string;
  onPage: (id: string) => void;
  hardware: Hardware;
  dialState: DialState;
  displays: Displays;
  /** Shown on the dial for a moment instead of its own screen. */
  notice?: Face;
  /** Replaces the action library and the inspector. */
  panel: StudioPanel | null;
  /** Changes the controls of the open page. */
  edit: EditProfile;
  /** Changes the whole profile, all pages included. */
  editProfile: EditProfile;
  macros: Macro[];
  /** Opens the macro in the Automation page. */
  onMacro: (id: string) => void;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  notify: (message: string) => void;
}

const moduleSize = (id: ModuleId, profile: Profile): [number, number] => {
  const [width, height] = MODULE_CELLS[id].map((cells) => cells * CELL);
  return turnOf(profile, id) % 180 ? [height, width] : [width, height];
};

/** Splits the modules into rows so that the widest row is as narrow as possible. */
function splitRows(profile: Profile): ModuleId[][] {
  const order = profile.moduleOrder;
  if (profile.rows === 1) return [order];
  const width = (row: ModuleId[]) => row.reduce((sum, id) => sum + moduleSize(id, profile)[0] + profile.moduleGap, 0);
  const widest = (at: number) => Math.max(width(order.slice(0, at)), width(order.slice(at)));
  const cuts = order.slice(1).map((_, index) => index + 1);
  const best = cuts.reduce((a, b) => widest(b) < widest(a) ? b : a);
  return [order.slice(0, best), order.slice(best)];
}

/** The control selected last, also after coming back from another page. */
let lastControl = 'button-2';
/** A place for an action found by the search: the selected control, or a knob when the action needs turning. */
export const controlFor = (type: ActionType) => {
  const control = [lastControl, 'button-2', 'knob-1', 'dial'].find((id) => gestureFor(id, type) !== undefined && (hasScreen(id) || !ACTIONS[type].display)) ?? lastControl;
  return { control, gesture: gestureFor(control, type) };
};

const firstGesture = (profile: Profile, control: string): Gesture => {
  if (control !== 'dial' || !profile.dialMenu) return gesturesOf(control)[0][0];
  return menuSlots(profile.bindings.dial)[0] ?? nextSlot(profile.bindings.dial);
};

export function Studio({ start, profile, screens, profiles, names, pageId, onPage, hardware, dialState, displays, notice, panel, edit, editProfile, macros, onMacro, settings, onSettings, notify }: StudioProps) {
  const arranging = panel === 'layout';
  const [selected, setSelected] = useState(start?.control ?? lastControl);
  useEffect(() => { lastControl = selected; }, [selected]);
  const [wantedGesture, setGesture] = useState<Gesture>(start?.gesture ?? 'press');
  const [startSearch, setStartSearch] = useState(start?.search ?? '');
  // Undo or another profile may turn the list of the dial on or off.
  const gesture = isMenuSlot(wantedGesture) === (selected === 'dial' && profile.dialMenu) ? wantedGesture : firstGesture(profile, selected);
  /** The action of every other press is being edited. */
  const [wantedPart, setPart] = useState({ place: '', second: false });
  const place = [profile.id, pageId, selected, gesture].join('/');
  const second = wantedPart.second && wantedPart.place === place && canAlternate(profile.bindings[selected]?.[gesture]?.type ?? 'timer');
  const [wantedTab, setTab] = useState<InspectorTab>(start?.dialSettings ? 'settings' : 'actions');
  const tab = hasScreen(selected) && (wantedTab !== 'settings' || selected === 'dial') ? wantedTab : 'actions';
  const [lightTarget, setLightTarget] = useState<LightTarget>('all');
  const [dragged, setDragged] = useState<{ type: ActionType; ready?: Action } | null>(null);
  const [draggedModule, setDraggedModule] = useState<ModuleId | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [area, setArea] = useState({ width: 1000, height: 600 });
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(areaRef.current!);
    return () => observer.disconnect();
  }, []);

  const back = backKey(profile, pageId);
  /** Double click goes where the key leads. */
  const follow = (event: MouseEvent) => {
    const control = (event.target as Element).closest('[data-control]')?.getAttribute('data-control');
    const action = control ? profile.bindings[control]?.press : undefined;
    if (panel || !action?.param || !['page', 'keyFolder'].includes(action.type)) return;
    const target = targetPage(profile, pageId, action.param);
    if (target) onPage(target);
  };
  const select = (control: string) => { setSelected(control); setGesture(firstGesture(profile, control)); };
  useTouched(settings.followTouch && !panel, (control, touched) => {
    if (control === selected) return;
    select(control);
    if (control !== 'dial' || !profile.dialMenu) setGesture(touched);
  });
  const tools = useControlTools({
    profile, pageId, enabled: !panel, selected, gesture, back, onSelect: select, edit, notify,
    drawing: (control) => hasScreen(control) ? <ScreenFace face={faceOf(profile, control, dialState, names, displays.live(control))} size={64} withImage /> : <span>{controlName(control)}</span>,
  });

  const assign = (control: string, type: ActionType, preferred?: Gesture, ready?: Action) => {
    const dial = profile.bindings.dial;
    const target = control === 'dial' && profile.dialMenu ? preferred ?? nextSlot(dial) : gestureFor(control, type, preferred);
    if (!target) return;
    if (isMenuSlot(target) && !dial?.[target] && menuSlots(dial).length >= MENU_LIMIT) { notify(t('Dial mieści najwyżej {0} funkcji.', MENU_LIMIT)); return; }
    setSelected(control);
    setGesture(target);
    const before = profile.bindings[control]?.[target];
    if (before?.type === type && !ready) return;
    if (control === back) { notify(t('W folderze ten przycisk zawsze wraca o poziom wyżej.')); return; }
    const { param } = ACTIONS[type];
    const kept = before?.second && canAlternate(type) ? { second: before.second } : {};
    edit((current) => {
      if (type === 'keyFolder') {
        const folder = newFolder(`page-${Date.now()}`, freeName('Folder', current.pages.map((page) => page.name)), pageId);
        return { ...current, pages: [...current.pages, folder], bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, param: folder.id } } } };
      }
      if (type === 'page') {
        const elsewhere = topPages(current).find((page) => page.id !== pageId);
        const page = elsewhere ?? newPage(`page-${Date.now()}`, t('Strona {0}', 2));
        const param = pageId === ROOT_PAGE ? page.id : ROOT_PAGE;
        const pages = param === page.id && !elsewhere ? [...current.pages, page] : current.pages;
        return { ...current, pages, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, param, ...kept } } } };
      }
      const looks = type === 'screen' ? { ...current.looks, [lookKey(control, target)]: { show: { type: 'gauge', metric: 'cpu' } as const } } : current.looks;
      // The way of turning belongs to the knob, not to the action.
      const turning = ACTIONS[type].kind === 'turn' ? { ...(before?.reverse ? { reverse: true } as const : {}), ...(before?.fast && canSpeedUp(type) ? { fast: true } as const : {}) } : {};
      return { ...current, looks, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, ...kept, ...turning, ...(param?.options || param?.initial ? { param: param.initial ?? param.options![0] } : {}), ...ready } } } };
    }, { message: `${ready?.name ?? actionName(type)}: ${controlName(control)}` });
  };

  const assignSecond = (type: ActionType, ready?: Action) => {
    const { param } = ACTIONS[type];
    const initial = type === 'page' ? 'next' : param?.initial ?? param?.options?.[0];
    edit((current) => ({ ...current, bindings: { ...current.bindings, [selected]: { ...current.bindings[selected], [gesture]: { ...current.bindings[selected]![gesture]!, second: { type, ...(initial ? { param: initial } : {}), ...ready } } } } }), { message: `${ready?.name ?? actionName(type)}: ${controlName(selected)}` });
  };

  const chosenLook = lookKey(selected, gesture);
  const pickContent = (show: Show | undefined, name: string) => {
    if (selected === back) { notify(t('W folderze ten przycisk zawsze wraca o poziom wyżej.')); return; }
    if (isMenuSlot(gesture) && !profile.bindings.dial?.[gesture]) { notify(t('Najpierw dodaj funkcję w zakładce Akcje.')); return; }
    edit((current) => {
      const looks = { ...current.looks, [chosenLook]: changeLook(current.looks[chosenLook], { show }) };
      const own = current.bindings[selected] ?? {};
      // A timer needs something that starts it.
      const adds = show?.type === 'timer' && !isMenuSlot(gesture) && !own.press && !Object.values(own).some(isTimer);
      return { ...current, looks, ...(adds ? { bindings: { ...current.bindings, [selected]: { ...own, press: { type: 'timer', param: ACTIONS.timer.param!.initial } } } } : {}) };
    }, { message: `${name}: ${controlName(selected)}` });
  };

  const dropModule = (target: ModuleId) => {
    if (!draggedModule || draggedModule === target) return;
    edit((current) => {
      const order = current.moduleOrder.filter((id) => id !== draggedModule);
      order.splice(current.moduleOrder.indexOf(target), 0, draggedModule);
      return { ...current, moduleOrder: order };
    }, { message: t('Zmieniono kolejność modułów') });
  };

  const places = useMemo(() => hardware.devices.flatMap(({ id, place }) => place ? [{ id: id as ModuleId, place }] : []), [hardware.devices]);
  const onBase = profile.rows === 'base' && places.length > 0 ? layoutOnBase(places, baseTurn(profile)) : null;
  // Modules that are not on the base stand below it, or beside it when it is taller than wide.
  const loose = profile.moduleOrder.filter((id) => !places.some((item) => item.id === id));
  const rows = onBase ? (loose.length ? [loose] : []) : splitRows(profile);
  const gap = profile.moduleGap;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const beside = onBase !== null && rows.length > 0 && baseTurn(profile) % 180 !== 0;
  const blocks = beside ? 1 : rows.length + (onBase ? 1 : 0);
  const baseWidth = onBase ? onBase.columns * CELL : 0;
  const baseHeight = onBase ? onBase.rows * CELL : 0;
  const rowsHeight = sum(rows.map((row) => Math.max(...row.map((id) => moduleSize(id, profile)[1]))));
  const scale = Math.max(0.3, Math.min(1.7,
    ...rows.map((row) => (area.width - 56 - gap * (row.length - (beside ? 0 : 1))) / ((beside ? baseWidth : 0) + sum(row.map((id) => moduleSize(id, profile)[0])))),
    ...(onBase ? [(area.width - 56) / baseWidth] : []),
    (area.height - 48 - gap * (blocks - 1) - CAPTION_HEIGHT * rows.length) / (beside ? Math.max(baseHeight, rowsHeight) : baseHeight + rowsHeight),
  ));
  const cells = ({ x, y, width, height }: Box): CSSProperties => ({ left: x * CELL * scale, top: y * CELL * scale, width: width * CELL * scale, height: height * CELL * scale });
  const artOf = (id: ModuleId) => (
    <ModuleArt id={id} profile={screens} live={hardware.live} dialState={dialState} content={displays.live} notice={notice} selected={panel === 'light' ? lightTarget : panel ? null : selected} dragged={dragged?.type ?? null} dropTarget={tools.over ?? dropTarget} moved={tools.from}
      names={names} onSelect={panel === 'light' ? (control) => { if (control in LIGHTS) setLightTarget(control); } : select} onDragOver={setDropTarget}
      onDrop={(control) => { if (dragged) assign(control, dragged.type, control === selected && !isMenuSlot(gesture) ? gesture : undefined, dragged.ready); setDragged(null); setDropTarget(null); }} />
  );

  const moduleNote = (id: ModuleId) => {
    const device = hardware.devices.find((item) => item.id === id);
    if (!device || hardware.phase !== 'on' || device.state === 'ready') return '';
    return deviceStateLabel(device).toLowerCase();
  };

  return (
    <div className={`studio ${panel ? 'wide' : ''} ${arranging && !onBase ? 'arranging' : ''}`}>
      <section className="stage" aria-label={t('Moduły')}>
        <ArtDefs />
        {!panel && <PageStrip profile={profile} profiles={profiles} pageId={pageId} onPage={onPage} edit={editProfile} />}
        <div className="stage-area" ref={areaRef} onPointerDown={tools.onPointerDown} onContextMenu={tools.onContextMenu}>{tools.overlay}<div className={`rig ${beside ? 'beside' : ''}`} style={{ gap }}>
          {onBase ? (
            <div className="base-grid" style={{ width: baseWidth * scale, height: baseHeight * scale }}>
              <div className="base-plate" style={cells(onBase.base)}>{screens.lights.base && <BaseLight light={screens.lights.base} />}</div>
              {onBase.modules.map(({ id, turn, ...box }) => {
                // A narrow gap shows where one module ends.
                const [width, height] = MODULE_CELLS[id].map((size) => size * CELL * scale * 0.98);
                return (
                  <figure key={id} data-module={id} aria-label={MODULE_LABELS[id]} className={`module on-base ${!panel && moduleOf(selected) === id ? 'current' : ''}`} style={cells(box)}>
                    <div className="module-art" style={{ height: '100%' }} onDoubleClick={follow}>
                      <div style={{ position: 'absolute', left: '50%', top: '50%', width, height, transform: `translate(-50%, -50%) rotate(${turn}deg)` }}>{artOf(id)}</div>
                    </div>
                  </figure>
                );
              })}
            </div>
          ) : screens.lights.base && <BaseLight light={screens.lights.base} />}
          {rows.map((row) => (
            <div className="module-row" key={row.join()} style={{ gap }}>
              {row.map((id) => {
                const [width, height] = moduleSize(id, profile).map((size) => size * scale);
                const note = moduleNote(id);
                const turn = turnOf(profile, id);
                const art: CSSProperties = turn
                  ? { position: 'absolute', left: '50%', top: '50%', width: turn % 180 ? height : width, height: turn % 180 ? width : height, transform: `translate(-50%, -50%) rotate(${turn}deg)` }
                  : { width, height };
                return (
                  <figure key={id} data-module={id} draggable={arranging && !onBase} style={{ width }}
                    className={`module ${draggedModule === id ? 'dragged' : ''} ${!panel && moduleOf(selected) === id ? 'current' : ''}`}
                    onDragStart={(event) => { event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; setDraggedModule(id); }}
                    onDragEnd={() => setDraggedModule(null)}
                    onDragOver={(event) => { if (draggedModule) event.preventDefault(); }}
                    onDrop={(event) => { if (draggedModule) { event.preventDefault(); dropModule(id); setDraggedModule(null); } }}>
                    <div className="module-art" style={{ height }} onDoubleClick={follow}>
                      <div style={art}>
                        {artOf(id)}
                      </div>
                    </div>
                    <figcaption style={{ height: CAPTION_HEIGHT }}><span>{MODULE_LABELS[id]}</span>{note && <small>{note}</small>}</figcaption>
                  </figure>
                );
              })}
            </div>
          ))}
        </div></div>
      </section>
      {panel === 'layout' && <LayoutPanel profile={profiles.find((item) => item.id === profile.id) ?? profile} edit={editProfile} upright={hardware.upright} placed={places.length > 0} settings={settings} onSettings={onSettings} />}
      {panel === 'light' && <LightPanel levels={settings.modules} onLevels={(modules) => onSettings({ ...settings, modules })} profile={profile} edit={editProfile} target={lightTarget} onTarget={setLightTarget} />}
      {!panel && <>
          {tab === 'look' ? <ContentLibrary key={chosenLook} current={profile.looks[chosenLook]?.show} onPick={pickContent} /> : <Library key={isMenuSlot(gesture) ? 'any' : kindOf(gesture)} screen={hasScreen(selected)} kind={second ? 'press' : isMenuSlot(gesture) ? 'any' : kindOf(gesture)} alternate={second} startSearch={startSearch} onStarted={() => setStartSearch('')} current={second ? profile.bindings[selected]?.[gesture]?.second?.type : profile.bindings[selected]?.[gesture]?.type}
            onPick={(type, ready) => { setTab('actions'); if (second) assignSecond(type, ready); else assign(selected, type, gesture, ready); }} onDragStart={(type, ready) => setDragged({ type, ready })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} />}
          <Inspector second={second} onSecond={(on) => setPart({ place, second: on })} tab={tab} onTab={setTab} dialState={dialState} control={selected} gesture={gesture} onGesture={setGesture} profile={profile} profiles={profiles} names={names} pageId={pageId} isBack={selected === back} onPage={onPage} displays={displays} value={hardware.live[selected]?.value} edit={edit} macros={macros} onMacro={onMacro} settings={settings} onSettings={onSettings} notify={notify} />
        </>}
    </div>
  );
}

const ORIENTATIONS: [Orientation, string][] = [['landscape', 'Poziomo'], ['portrait', 'Na lewym boku'], ['portraitRight', 'Na prawym boku'], ['flipped', 'Do góry nogami'], ['auto', 'Automatycznie']];

interface LayoutPanelProps {
  profile: Profile;
  edit: EditProfile;
  /** The base stands on its left side. */
  upright: boolean | null;
  /** The base told where the modules are. */
  placed: boolean;
  settings: Settings;
  onSettings: (settings: Settings) => void;
}

function LayoutPanel({ profile, edit, upright, placed, settings, onSettings }: LayoutPanelProps) {
  const onBase = profile.rows === 'base';
  const follow = t('Dopasuj ekrany do modułów wpiętych bokiem');
  return (
    <section className="drawer" aria-label={t('Układ modułów')}>
      <div className="drawer-head"><h2>{t('Układ modułów')}</h2><span className="hint">{!onBase ? t('Przeciągnij moduł w nowe miejsce.') : placed ? t('Moduły są tam, gdzie stoją na bazie.') : t('Połącz sprzęt, a moduły pojawią się tam, gdzie stoją na bazie.')}</span></div>
      <div className="layout-settings">
        <Segmented label={t('Ustawienie')} value={profile.rows} options={[[1, t('Jeden rząd')], [2, t('Dwa rzędy')], ['base', t('Jak na bazie')]]} onChange={(rows) => edit((current) => ({ ...current, rows }), {})} />
        <label className="setting"><span>{t('Położenie bazy')}{profile.orientation === 'auto' && upright !== null && <small>{upright ? t('Baza stoi na lewym boku') : t('Baza leży')}</small>}</span>
          <div className="select"><select className="input" value={profile.orientation} onChange={(event) => { const orientation = event.target.value as Orientation; edit((current) => ({ ...current, orientation }), {}); }}>
            {ORIENTATIONS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select><ChevronDown size={16} /></div>
        </label>
        <div className="setting"><span>{follow}</span><Switch label={follow} checked={settings.followBase} onChange={(followBase) => onSettings({ ...settings, followBase })} /></div>
        {!onBase && <label className="setting"><span>{t('Odstęp')}</span>
          <input type="range" {...GAP_RANGE} value={profile.moduleGap} onChange={(event) => { const moduleGap = Number(event.target.value); edit((current) => ({ ...current, moduleGap }), { group: 'gap' }); }} />
        </label>}
      </div>
    </section>
  );
}

interface LibraryProps {
  /** Only actions that can take turns with another one. */
  alternate: boolean;
  kind: ActionKind | 'any';
  /** The control has a screen to draw on. */
  screen: boolean;
  current?: ActionType;
  startSearch: string;
  onStarted: () => void;
  onPick: (type: ActionType, ready?: Action) => void;
  onDragStart: (type: ActionType, ready?: Action) => void;
  onDragEnd: () => void;
}

function Library({ kind, screen, alternate, ...library }: LibraryProps) {
  const types = ACTION_TYPES.filter((type) => {
    const action = ACTIONS[type];
    return (!alternate || canAlternate(type)) && (screen || !action.display) && (kind === 'any' || (!action.menuOnly && action.kind === kind));
  });
  return <section className="drawer" aria-label={t('Biblioteka akcji')}><ActionLibrary title={t('Wybierz akcję')} types={types} {...library} /></section>;
}

export type InspectorTab = 'actions' | 'look' | 'settings';

interface InspectorProps {
  /** The action of every other press is being edited. */
  second: boolean;
  onSecond: (on: boolean) => void;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  dialState: DialState;
  control: string;
  gesture: Gesture;
  onGesture: (gesture: Gesture) => void;
  profile: Profile;
  profiles: Profile[];
  names: NameLookup;
  pageId: string;
  /** The key that leads out of the open folder. */
  isBack: boolean;
  onPage: (id: string) => void;
  displays: Displays;
  value?: number;
  edit: EditProfile;
  macros: Macro[];
  onMacro: (id: string) => void;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  notify: (message: string) => void;
}

/** Lets the user try the timer and explains what the module does with it. */
function TimerHelp({ press, restarts, onPress }: { press: boolean; restarts: boolean; onPress: (reset: boolean) => void }) {
  return (
    <>
      <div className="field-row timer-buttons">
        <button className="button field-button" onClick={() => onPress(false)}><Play size={18} />{t('Start / pauza')}</button>
        <button className="button field-button" onClick={() => onPress(true)}><RotateCcw size={18} />{t('Od nowa')}</button>
      </div>
      <p className="hint">{t('Uruchamia i wstrzymuje.')}{restarts && ` ${t('Przytrzymanie ustawia czas od nowa.')}`}{!restarts && ` ${t('Od nowa ustawisz go tylko w tym oknie.')}`}{!press && ` ${t('Czas pojawi się na ekranie po uruchomieniu. Żeby widzieć go zawsze, wybierz Minutnik lub stoper w zakładce Wygląd.')}`}</p>
    </>
  );
}

function Inspector({ second, onSecond, tab, onTab, dialState, control, gesture, onGesture, profile, profiles, names, pageId, isBack, onPage, displays, value, edit, macros, onMacro, settings, onSettings, notify }: InspectorProps) {
  const bindings = profile.bindings[control] ?? {};
  const first = bindings[gesture];
  const action = second ? first?.second : first;
  const param = action && ACTIONS[action.type].param;
  const press = bindings.press;
  const obs = useContext(ObsContext);
  const wrong = useProblem(action?.type === 'macro' && !macros.some((item) => item.id === action.param) ? { type: 'macro' } : action);
  const problem = wrong ?? obsProblem(action, obs);
  const isDial = control === 'dial';

  /** Changes the action that is being edited: the first one or the second one. */
  const changeAction = (current: Profile, change: (action: Action) => Action): Profile => {
    const own = current.bindings[control]![gesture]!;
    const { second: other, ...alone } = own;
    const next = second ? { ...own, second: change(other!) } : { ...change(alone), ...(other ? { second: other } : {}) };
    return { ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: next } } };
  };
  const setParam = (text: string, name?: string) => edit((current) => changeAction(current, (own) => withParam(own, text, name)), { group: `param:${control}:${gesture}:${second}` });
  const setTurning = (name: 'fast' | 'reverse', on: boolean) => edit((current) => {
    const { [name]: _, ...rest } = current.bindings[control]![gesture]!;
    return { ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: on ? { ...rest, [name]: true } : rest } } };
  }, { group: `${name}:${control}:${gesture}` });
  const dropSecond = () => {
    onSecond(false);
    if (first?.second) edit((current) => {
      const { second: _, ...alone } = current.bindings[control]![gesture]!;
      return { ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: alone } } };
    }, { message: t('Usunięto drugą akcję: {0}', controlName(control)) });
  };
  /** Points the action at a page. An empty value adds a new one. */
  const setPageTarget = (value: string) => {
    if (value) { setParam(value); return; }
    edit((current) => {
      const page = newPage(`page-${Date.now()}`, freeName(t('Strona {0}', topPages(current).length + 2), current.pages.map((item) => item.name)));
      return changeAction({ ...current, pages: [...current.pages, page] }, () => ({ type: 'page', param: page.id }));
    }, { message: t('Dodano nową stronę przycisków') });
  };
  const macro = action?.type === 'macro' ? macros.find((item) => item.id === action.param) : undefined;
  /** A new macro is assigned here at once. */
  const addMacro = () => {
    const added = newMacro(`macro-${Date.now()}`, freeName(t('Nowe makro'), macros.map((item) => item.name)));
    edit((current) => changeAction(current, () => ({ type: 'macro', param: added.id })), { message: t('Dodano makro: {0}', added.name), macros: [...macros, added] });
    onMacro(added.id);
  };
  const setFolderName = (name: string) => edit((current) => ({ ...current, pages: current.pages.map((page) => page.id === action?.param ? { ...page, name } : page) }), { group: `folder:${action?.param}` });
  const remove = (target: Gesture) => {
    const { [target]: _, ...rest } = bindings;
    onGesture(isMenuSlot(target) ? menuSlots(rest)[0] ?? nextSlot(rest) : target);
    edit((current) => {
      const next = { ...current.bindings[control] };
      delete next[target];
      const looks = { ...current.looks };
      if (isMenuSlot(target)) delete looks[lookKey(control, target)];
      return { ...current, looks, bindings: { ...current.bindings, [control]: next } };
    }, { message: t('Usunięto akcję: {0}', controlName(control)) });
  };

  const move = (slot: MenuSlot, by: 1 | -1) => {
    onGesture(moveSlot(profile, slot, by).slot);
    edit((current) => moveSlot(current, slot, by).profile, { message: t('Zmieniono kolejność funkcji') });
  };
  const setMenu = (on: boolean) => {
    if (on === profile.dialMenu) return;
    const next = setDialMenu(profile, on);
    onGesture(firstGesture(next, 'dial'));
    edit((current) => setDialMenu(current, on), { message: on ? t('Dial: wiele funkcji') : t('Dial: jedna funkcja') });
  };
  const isMenu = isDial && profile.dialMenu;
  const functions = menuSlots(bindings);
  const slots: [Gesture, string][] = isMenu ? functions.map((slot, index) => [slot, t('Funkcja {0}', index + 1)]) : gesturesOf(control);
  const adding = isMenu && !action;

  const state = isMenu ? { index: Math.max(0, functions.indexOf(gesture as MenuSlot)), active: false } : dialState;
  const preview = hasScreen(control) && <div className={`screen-preview ${isDial ? 'round' : ''}`}><ScreenFace face={faceOf(profile, control, state, names, displays.live(control, state))} size={74} withImage /></div>;

  const others = profiles.filter((item) => item.id !== profile.id);
  if (isBack) return (
    <aside className="inspector" aria-label={t('Ustawienia elementu')}>
      <div className="inspector-head">{preview}<div><h1>{controlName(control)}</h1><small>{t('Powrót z folderu')}</small></div></div>
      <p className="hint">{t('Ten przycisk zawsze wraca o poziom wyżej, dlatego nie można go zmienić.')}</p>
      <button className="button try-button" onClick={() => onPage(targetPage(profile, pageId, PARENT_PAGE)!)}><ActionIcon action={press!} size={18} />{t('Wróć')}</button>
    </aside>
  );
  return (
    <aside className="inspector" aria-label={t('Ustawienia elementu')}>
      <div className="inspector-head">
        {preview}
        <div><h1>{controlName(control)}</h1><small>{MODULE_LABELS[moduleOf(control)]}{value != null && ` · ${value}%`}</small></div>
      </div>
      {hasScreen(control) && <div className="inspector-tabs" role="tablist">
        {([['actions', t('Akcje')], ['look', t('Wygląd')], ...(control === 'dial' ? [['settings', t('Ustawienia')] as const] : [])] as const).map(([id, name]) => <button key={id} role="tab" data-tab={id} aria-selected={tab === id} onClick={() => onTab(id)}>{name}</button>)}
      </div>}
      {tab === 'settings' ? <DialSettings settings={settings} onSettings={onSettings} /> : tab === 'look' ? <Appearance control={control} gesture={gesture} onGesture={onGesture} profile={profile} names={names} displays={displays} state={state} edit={edit} notify={notify} /> : <>
      {isDial && <Segmented label="" value={isMenu ? 'many' : 'one'} options={[['one', t('Jedna funkcja')], ['many', t('Wiele funkcji')]]} onChange={(value) => setMenu(value === 'many')} />}
      {isMenu && <p className="hint">{t('Obrót wybiera funkcję, naciśnięcie ją uruchamia. Przy regulacji, na przykład głośności, następne naciśnięcie wraca do wyboru.')}</p>}
      <div className="slots">
        {slots.map(([id, name], index) => {
          const assigned = bindings[id];
          return (
            <div key={id} className={`slot ${gesture === id ? 'selected' : ''}`}>
              <button className="slot-main" data-gesture={id} aria-pressed={gesture === id} onClick={() => onGesture(id)}>
                {assigned ? <ActionIcon action={assigned} /> : <Plus size={20} />}
                <span><small>{name}</small><b>{assigned ? actionTitle(assigned) + (assigned.second ? ` / ${actionTitle(assigned.second)}` : '') : t('Brak akcji')}</b></span>
              </button>
              {isMenuSlot(id) && gesture === id && <>
                {index > 0 && <button className="icon-button" title={t('Przesuń wyżej')} aria-label={`${t('Przesuń wyżej')}: ${name}`} onClick={() => move(id, -1)}><ChevronUp size={18} /></button>}
                {index < functions.length - 1 && <button className="icon-button" title={t('Przesuń niżej')} aria-label={`${t('Przesuń niżej')}: ${name}`} onClick={() => move(id, 1)}><ChevronDown size={18} /></button>}
              </>}
              {assigned && <button className="icon-button" title={t('Usuń akcję')} aria-label={`${t('Usuń akcję')}: ${name}`} onClick={() => remove(id)}><Trash2 size={18} /></button>}
            </div>
          );
        })}
        {isMenu && functions.length < MENU_LIMIT && <div className={`slot ${adding ? 'selected' : ''}`}>
          <button className="slot-main" data-gesture="add" aria-pressed={adding} onClick={() => onGesture(nextSlot(bindings))}><Plus size={20} /><span><b>{t('Dodaj funkcję')}</b>{adding && <small>{t('Wybierz akcję z listy na dole')}</small>}</span></button>
        </div>}
      </div>
      {(gesture === 'hold' || gesture === 'double') && action && <p className="hint">{t(gesture === 'hold' ? 'Czas przytrzymania zmienisz w Ustawieniach.' : 'Czas dwukliku zmienisz w Ustawieniach.')}</p>}
      {isHeld(action) && <p className="hint">{t('Mikrofon zmienia stan od razu po naciśnięciu i wraca po puszczeniu.')}{gesture === 'press' && (bindings.hold || bindings.double) && ` ${t('Dwuklik i przytrzymanie tego elementu wtedy nie działają.')}`}</p>}
      {first && canAlternate(first.type) && !isHeld(first) && (second || first.second
        ? <div className="alternate"><Segmented label="" value={second ? 2 : 1} options={[[1, t('1. naciśnięcie')], [2, t('2. naciśnięcie')]]} onChange={(part) => onSecond(part === 2)} />
          <button className="icon-button" title={t('Usuń drugą akcję')} aria-label={t('Usuń drugą akcję')} onClick={dropSecond}><Trash2 size={18} /></button></div>
        : <button className="button field-button" data-field="second" onClick={() => onSecond(true)}><Repeat2 size={18} />{t('Druga akcja na zmianę')}</button>)}
      {second && !action && <p className="hint">{t('Wybierz z listy na dole, co ma zrobić co drugie naciśnięcie.')}</p>}
      {param && (action.type === 'keyFolder' ? <div className="field"><span>{t(param.label)}</span><div className="field-row">
        <input className="input" aria-label={t(param.label)} maxLength={24} value={names('page', action.param ?? '') ?? ''} placeholder="Folder" onChange={(event) => setFolderName(event.target.value)} />
        <button className="button field-button" onClick={() => onPage(action.param!)}><FolderOpen size={18} />{t('Otwórz')}</button>
      </div></div>
        : action.type === 'page' ? <label className="field"><span>{t('Dokąd')}</span>
        <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setPageTarget(event.target.value)}>
          {[{ id: ROOT_PAGE, name: t('Główna') }, ...profile.pages.filter((page) => !page.parent || page.id === action.param)].filter((page) => page.id !== pageId || page.id === action.param).map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
          {PAGE_TARGETS.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          <option value="">{t('+ Nowa strona')}</option>
        </select><ChevronDown size={18} /></div></label>
        : action.type === 'macro' ? <div className="field"><span>{t(param.label)}</span><div className="field-row">
          <div className="select"><select className="input" aria-label={t(param.label)} value={macro?.id ?? ''} onChange={(event) => setParam(event.target.value)}>
            <option value="">{t('Wybierz makro')}</option>
            {macros.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select><ChevronDown size={18} /></div>
          <button className="button field-button" data-field="macro" onClick={() => macro ? onMacro(macro.id) : addMacro()}>{macro ? <Pencil size={18} /> : <Plus size={18} />}{macro ? t('Edytuj') : t('Nowe')}</button>
        </div></div>
        : action.type === 'timer' ? <TimerFields param={action.param} onChange={setParam} />
        : <ParamField key={`${control}:${gesture}:${second}`} action={action} profiles={others} onChange={setParam} notify={notify} />)}
      {action?.type === 'away' && <p className="hint">{t('Wycisza mikrofon, zatrzymuje odtwarzanie, chowa okna i wycisza programy, które jeszcze grają. Drugie naciśnięcie przywraca wszystko oprócz mikrofonu.')}</p>}
      {action?.type === 'otherVolume' && <p className="hint">{t('Zmienia wszystkie programy z dźwiękiem oprócz tych, które mają na tej stronie własny fader lub pokrętło.')}</p>}
      {action && ACTIONS[action.type].kind === 'turn' && moduleOf(control) !== 'faders' && <div className="turn-options">
        {canSpeedUp(action.type) && <div className="setting"><span>{t('Szybki obrót działa mocniej')}</span><Switch label={t('Szybki obrót działa mocniej')} checked={action.fast === true} onChange={(on) => setTurning('fast', on)} /></div>}
        <div className="setting"><span>{t('Odwróć kierunek')}</span><Switch label={t('Odwróć kierunek')} checked={action.reverse === true} onChange={(on) => setTurning('reverse', on)} /></div>
      </div>}
      {action?.type === 'screen' && <p className="hint">{t('Naciśnięcie nic nie robi. Co ma być widać, wybierzesz w zakładce Wygląd.')}</p>}
      {isTimer(action) && <TimerHelp press={gesture !== 'double' && gesture !== 'hold'} restarts={gesture !== 'hold' && !bindings.hold && (gesture !== 'double' || !isTimer(bindings.press))} onPress={(reset) => displays.press(control, gesture, reset)} />}
      {problem && <p className="problem" role="status">{localize(problem)}</p>}
      {/* A shortcut started from here would only reach this window. */}
      {action && !problem && !isHeld(action) && ACTIONS[action.type].kind === 'press' && action.type !== 'keys' && action.type !== 'text' && action.type !== 'keyFolder' && !ACTIONS[action.type].display && inDesktopApp()
        && <button className="button try-button" onClick={() => { tryAction(action).catch((error) => notify(errorText(error))); }}><Play size={18} />{t('Wypróbuj')}</button>}
      </>}
    </aside>
  );
}
