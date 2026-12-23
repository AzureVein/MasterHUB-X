import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronUp, FolderOpen, Keyboard, Play, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Appearance, ContentLibrary } from './Appearance';
import { MENU_LIMIT, isMenuSlot, lookKey, menuSlots, moveSlot, nextSlot, setDialMenu, type DialState } from './dialMenu';
import { ActionIcon } from './icons';
import { PAGE_TARGETS, PARENT_PAGE, ROOT_PAGE, backKey, newFolder, newPage, targetPage, topPages } from './keyPages';
import { checkAction, inDesktopApp, listAudioPrograms, pickPath, tryAction } from './lib';
import { LIGHTS } from './light';
import { BaseLight } from './LightGlow';
import { changeLook, faceOf } from './looks';
import { LightPanel, type LightTarget } from './LightPanel';
import {
  ACTIONS, ACTION_TYPES, actionName, CATEGORIES, MODULE_LABELS, controlName, deviceStateLabel,
  gestureFor, gesturesOf, hasScreen, isTimer, kindOf, moduleOf, programName, type ActionKind, type NameLookup,
} from './model';
import { ART_SIZE, ArtDefs, ModuleArt } from './ModuleArt';
import { PageStrip } from './PageStrip';
import { ScreenFace, type Face } from './ScreenFace';
import { shortcutText } from './shortcut';
import { GAP_RANGE } from './storage';
import type { Action, ActionType, Gesture, MenuSlot, ModuleId, Profile, Show } from './types';
import { freeName } from './names';
import { Segmented } from './ui';
import type { Displays } from './useDisplays';
import type { Hardware } from './useHardware';
import { errorText, localize, t } from './i18n';

const CAPTION_HEIGHT = 30;

export type StudioPanel = 'layout' | 'light';

/** Changes the active profile. `message` offers undo; changes with the same `group` are undone together. */
export type EditProfile = (change: (profile: Profile) => Profile, options: { message?: string; group?: string }) => void;

interface StudioProps {
  /** The active profile with the keys of the open page. */
  profile: Profile;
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
  notify: (message: string) => void;
}

const moduleSize = (id: ModuleId, profile: Profile): [number, number] => {
  const [width, height] = ART_SIZE[id];
  return profile.orientation === 'portrait' ? [height, width] : [width, height];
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

const firstGesture = (profile: Profile, control: string): Gesture => {
  if (control !== 'dial' || !profile.dialMenu) return gesturesOf(control)[0][0];
  return menuSlots(profile.bindings.dial)[0] ?? nextSlot(profile.bindings.dial);
};

export function Studio({ profile, profiles, names, pageId, onPage, hardware, dialState, displays, notice, panel, edit, editProfile, notify }: StudioProps) {
  const arranging = panel === 'layout';
  const [selected, setSelected] = useState('button-2');
  const [wantedGesture, setGesture] = useState<Gesture>('press');
  // Undo or another profile may turn the list of the dial on or off.
  const gesture = isMenuSlot(wantedGesture) === (selected === 'dial' && profile.dialMenu) ? wantedGesture : firstGesture(profile, selected);
  const [wantedTab, setTab] = useState<InspectorTab>('actions');
  const tab = hasScreen(selected) ? wantedTab : 'actions';
  const [lightTarget, setLightTarget] = useState<LightTarget>('all');
  const [dragged, setDragged] = useState<ActionType | null>(null);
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

  const assign = (control: string, type: ActionType, preferred?: Gesture) => {
    const dial = profile.bindings.dial;
    const target = control === 'dial' && profile.dialMenu ? preferred ?? nextSlot(dial) : gestureFor(control, type, preferred);
    if (!target) return;
    if (isMenuSlot(target) && !dial?.[target] && menuSlots(dial).length >= MENU_LIMIT) { notify(t('Dial mieści najwyżej {0} funkcji.', MENU_LIMIT)); return; }
    setSelected(control);
    setGesture(target);
    if (profile.bindings[control]?.[target]?.type === type) return;
    if (control === back) { notify(t('W folderze ten przycisk zawsze wraca o poziom wyżej.')); return; }
    const { param } = ACTIONS[type];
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
        return { ...current, pages, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, param } } } };
      }
      const looks = type === 'screen' ? { ...current.looks, [lookKey(control, target)]: { show: { type: 'gauge', metric: 'cpu' } as const } } : current.looks;
      return { ...current, looks, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, ...(param?.options || param?.initial ? { param: param.initial ?? param.options![0] } : {}) } } } };
    }, { message: `${actionName(type)}: ${controlName(control)}` });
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

  const rows = splitRows(profile);
  const gap = profile.moduleGap;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const scale = Math.max(0.3, Math.min(1.7,
    ...rows.map((row) => (area.width - 56 - gap * (row.length - 1)) / sum(row.map((id) => moduleSize(id, profile)[0]))),
    (area.height - 48 - gap * (rows.length - 1) - CAPTION_HEIGHT * rows.length) / sum(rows.map((row) => Math.max(...row.map((id) => moduleSize(id, profile)[1])))),
  ));

  const moduleNote = (id: ModuleId) => {
    const device = hardware.devices.find((item) => item.id === id);
    if (!device || hardware.phase !== 'on' || device.state === 'ready') return '';
    return deviceStateLabel(device).toLowerCase();
  };

  return (
    <div className={`studio ${panel ? 'wide' : ''} ${arranging ? 'arranging' : ''}`}>
      <section className="stage" aria-label={t('Moduły')}>
        <ArtDefs />
        {!panel && <PageStrip profile={profile} pageId={pageId} onPage={onPage} edit={editProfile} />}
        <div className="stage-area" ref={areaRef}><div className="rig" style={{ gap }}>
          {profile.lights.base && <BaseLight light={profile.lights.base} />}
          {rows.map((row) => (
            <div className="module-row" key={row.join()} style={{ gap }}>
              {row.map((id) => {
                const [width, height] = moduleSize(id, profile).map((size) => size * scale);
                const note = moduleNote(id);
                const art: CSSProperties = profile.orientation === 'portrait'
                  ? { position: 'absolute', left: '50%', top: '50%', width: height, height: width, transform: 'translate(-50%, -50%) rotate(90deg)' }
                  : { width, height };
                return (
                  <figure key={id} data-module={id} draggable={arranging} style={{ width }}
                    className={`module ${draggedModule === id ? 'dragged' : ''} ${!panel && moduleOf(selected) === id ? 'current' : ''}`}
                    onDragStart={(event) => { event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; setDraggedModule(id); }}
                    onDragEnd={() => setDraggedModule(null)}
                    onDragOver={(event) => { if (draggedModule) event.preventDefault(); }}
                    onDrop={(event) => { if (draggedModule) { event.preventDefault(); dropModule(id); setDraggedModule(null); } }}>
                    <div className="module-art" style={{ height }} onDoubleClick={follow}>
                      <div style={art}>
                        <ModuleArt id={id} profile={profile} live={hardware.live} dialState={dialState} widget={displays.widget} notice={notice} selected={panel === 'light' ? lightTarget : panel ? null : selected} dragged={dragged} dropTarget={dropTarget}
                          names={names} onSelect={panel === 'light' ? (control) => { if (control in LIGHTS) setLightTarget(control); } : select} onDragOver={setDropTarget}
                          onDrop={(control) => { if (dragged) assign(control, dragged, control === selected && !isMenuSlot(gesture) ? gesture : undefined); setDragged(null); setDropTarget(null); }} />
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
      {panel === 'layout' && <LayoutPanel profile={profile} edit={editProfile} />}
      {panel === 'light' && <LightPanel profile={profile} edit={editProfile} target={lightTarget} onTarget={setLightTarget} />}
      {!panel && <>
          {tab === 'look' ? <ContentLibrary key={chosenLook} current={profile.looks[chosenLook]?.show} onPick={pickContent} /> : <Library key={isMenuSlot(gesture) ? 'any' : kindOf(gesture)} screen={hasScreen(selected)} kind={isMenuSlot(gesture) ? 'any' : kindOf(gesture)} current={profile.bindings[selected]?.[gesture]?.type}
            onPick={(type) => assign(selected, type, gesture)} onDragStart={setDragged} onDragEnd={() => { setDragged(null); setDropTarget(null); }} />}
          <Inspector tab={tab} onTab={setTab} dialState={dialState} control={selected} gesture={gesture} onGesture={setGesture} profile={profile} profiles={profiles} names={names} pageId={pageId} isBack={selected === back} onPage={onPage} displays={displays} value={hardware.live[selected]?.value} edit={edit} notify={notify} />
        </>}
    </div>
  );
}

function LayoutPanel({ profile, edit }: { profile: Profile; edit: EditProfile }) {
  return (
    <section className="drawer" aria-label={t('Układ modułów')}>
      <div className="drawer-head"><h2>{t('Układ modułów')}</h2><span className="hint">{t('Przeciągnij moduł w nowe miejsce.')}</span></div>
      <div className="layout-settings">
        <Segmented label={t('Ustawienie')} value={profile.rows} options={[[1, t('Jeden rząd')], [2, t('Dwa rzędy')]]} onChange={(rows) => edit((current) => ({ ...current, rows }), {})} />
        <Segmented label={t('Obrót')} value={profile.orientation} options={[['landscape', t('Poziomo')], ['portrait', t('Pionowo')]]} onChange={(orientation) => edit((current) => ({ ...current, orientation }), {})} />
        <label className="setting"><span>{t('Odstęp')}</span>
          <input type="range" {...GAP_RANGE} value={profile.moduleGap} onChange={(event) => { const moduleGap = Number(event.target.value); edit((current) => ({ ...current, moduleGap }), { group: 'gap' }); }} />
        </label>
      </div>
    </section>
  );
}

/** Actions for turning, on a list that has both kinds. */
const TURN_CATEGORY = 'Regulacja';

interface LibraryProps {
  kind: ActionKind | 'any';
  /** The control has a screen to draw on. */
  screen: boolean;
  current?: ActionType;
  onPick: (type: ActionType) => void;
  onDragStart: (type: ActionType) => void;
  onDragEnd: () => void;
}

function Library({ kind, screen, current, onPick, onDragStart, onDragEnd }: LibraryProps) {
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [search, setSearch] = useState('');
  const categories = kind === 'any' ? [CATEGORIES[0], TURN_CATEGORY, ...CATEGORIES.slice(1)] : CATEGORIES;
  const shown = ACTION_TYPES.filter((type) => {
    const action = ACTIONS[type];
    return (screen || !action.display) && (kind === 'any' || !action.menuOnly) && (kind === 'any' || action.kind === kind) && (kind === 'turn' || category === CATEGORIES[0] || (action.category ?? TURN_CATEGORY) === category)
      && actionName(type).toLowerCase().includes(search.trim().toLowerCase());
  });
  const startDrag = (event: DragEvent, type: ActionType) => {
    event.dataTransfer.setData('text/plain', actionName(type));
    event.dataTransfer.effectAllowed = 'copy';
    onDragStart(type);
  };
  return (
    <section className="drawer" aria-label={t('Biblioteka akcji')}>
      <div className="drawer-head">
        <h2>{t('Wybierz akcję')}</h2>
        {kind !== 'turn' && categories.map((name) => <button key={name} className="chip" aria-pressed={category === name} onClick={() => setCategory(name)}>{t(name)}</button>)}
        <label className="search"><Search size={18} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('Szukaj')} aria-label={t('Szukaj akcji')} /></label>
      </div>
      <div className="tiles">
        {shown.map((type) => (
          <button key={type} data-action={type} draggable aria-pressed={current === type} onClick={() => onPick(type)} onDragStart={(event) => startDrag(event, type)} onDragEnd={onDragEnd}>
            <ActionIcon action={{ type }} /><span>{actionName(type)}{ACTIONS[type].soon && <small>{t('wkrótce')}</small>}</span>
          </button>
        ))}
        {!shown.length && <p className="hint">{t('Nie ma takiej akcji. Spróbuj innego słowa albo kategorii.')}</p>}
      </div>
    </section>
  );
}

export type InspectorTab = 'actions' | 'look';

interface InspectorProps {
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
  notify: (message: string) => void;
}

/** Asks the action engine whether the action can work, so the user does not find out only on the hardware. */
function useProblem(action?: Action): string | null {
  const [problem, setProblem] = useState<string | null>(null);
  const { type, param } = action ?? {};
  useEffect(() => {
    setProblem(null);
    if (!type || !inDesktopApp()) return;
    let current = true;
    checkAction({ type, param }).then((result) => { if (current) setProblem(result); }, () => {});
    return () => { current = false; };
  }, [type, param]);
  return problem;
}

/** Lets the user try the timer and explains what the module does with it. */
function TimerHelp({ press, restarts, onPress }: { press: boolean; restarts: boolean; onPress: (reset: boolean) => void }) {
  return (
    <>
      <div className="field-row timer-buttons">
        <button className="button field-button" onClick={() => onPress(false)}><Play size={18} />{t('Start / pauza')}</button>
        <button className="button field-button" onClick={() => onPress(true)}><RotateCcw size={18} />{t('Od nowa')}</button>
      </div>
      <p className="hint">{t('Uruchamia i wstrzymuje.')}{restarts && ` ${t('Przytrzymanie ustawia czas od nowa.')}`}{!press && ` ${t('Żeby widzieć czas, wybierz Minutnik lub stoper w zakładce Wygląd.')}`}</p>
    </>
  );
}

function PathField({ action, onChange, notify }: { action: Action; onChange: (text: string) => void; notify: (message: string) => void }) {
  const { label, placeholder } = ACTIONS[action.type].param!;
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path);
    } catch (error) { notify(errorText(error)); }
  };
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={action.param ?? ''} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()}><FolderOpen size={18} />{t('Wybierz')}</button>}
    </div></div>
  );
}

/** Programs that play sound now, the chosen one even when it is closed, or any file. */
function ProgramField({ action, onChange, notify }: { action: Action; onChange: (text: string) => void; notify: (message: string) => void }) {
  const [running, setRunning] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listAudioPrograms().then(setRunning, (error) => notify(errorText(error))); };
  useEffect(refresh, []);
  const chosen = action.param ?? '';
  const options = [...new Set([...running, ...(chosen ? [chosen] : [])])];
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path.split('\\').pop()!.toLowerCase());
    } catch (error) { notify(errorText(error)); }
  };
  return (
    <div className="field"><span>Program</span><div className="field-row">
      <div className="select"><select className="input" aria-label="Program" value={chosen} onFocus={refresh} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('Wybierz program')}</option>
        {options.map((file) => <option key={file} value={file}>{programName(file)}</option>)}
      </select><ChevronDown size={18} /></div>
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()} title={t('Wybierz plik programu')} aria-label={t('Wybierz plik programu')}><FolderOpen size={18} /></button>}
    </div>
    <p className="hint field-hint">{t('Na liście są programy, które mają teraz dźwięk. Przypisanie zostaje na stałe, także gdy program jest zamknięty.')}</p></div>
  );
}

function ShortcutField({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const { label, placeholder } = ACTIONS.keys.param!;
  const [recording, setRecording] = useState(false);
  return (
    <div className="field"><span>{t(label)}</span><div className="field-row">
      <input className="input" aria-label={t(label)} value={action.param ?? ''} placeholder={placeholder && t(placeholder)} onChange={(event) => onChange(event.target.value)} />
      <button className="button field-button" aria-pressed={recording} onClick={() => setRecording(!recording)} onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          const text = shortcutText(event);
          if (text) { onChange(text); setRecording(false); }
        }}><Keyboard size={18} />{recording ? t('Naciśnij skrót') : t('Nagraj')}</button>
    </div></div>
  );
}

function Inspector({ tab, onTab, dialState, control, gesture, onGesture, profile, profiles, names, pageId, isBack, onPage, displays, value, edit, notify }: InspectorProps) {
  const bindings = profile.bindings[control] ?? {};
  const action = bindings[gesture];
  const param = action && ACTIONS[action.type].param;
  const problem = useProblem(action);
  const press = bindings.press;
  const isDial = control === 'dial';

  const setParam = (text: string) => edit((current) => ({
    ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: { ...current.bindings[control]![gesture]!, param: text } } },
  }), { group: `param:${control}:${gesture}` });
  /** Points the action at a page. An empty value adds a new one. */
  const setPageTarget = (value: string) => {
    if (value) { setParam(value); return; }
    edit((current) => {
      const page = newPage(`page-${Date.now()}`, freeName(t('Strona {0}', topPages(current).length + 2), current.pages.map((item) => item.name)));
      return { ...current, pages: [...current.pages, page], bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: { type: 'page', param: page.id } } } };
    }, { message: t('Dodano nową stronę przycisków') });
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
  const preview = hasScreen(control) && <div className={`screen-preview ${isDial ? 'round' : ''}`}><ScreenFace face={faceOf(profile, control, state, names, displays.widget(control, state))} size={74} withImage /></div>;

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
        {([['actions', t('Akcje')], ['look', t('Wygląd')]] as const).map(([id, name]) => <button key={id} role="tab" data-tab={id} aria-selected={tab === id} onClick={() => onTab(id)}>{name}</button>)}
      </div>}
      {tab === 'look' ? <Appearance control={control} gesture={gesture} onGesture={onGesture} profile={profile} names={names} displays={displays} edit={edit} notify={notify} /> : <>
      {isDial && <Segmented label="" value={isMenu ? 'many' : 'one'} options={[['one', t('Jedna funkcja')], ['many', t('Wiele funkcji')]]} onChange={(value) => setMenu(value === 'many')} />}
      {isMenu && <p className="hint">{t('Obrót wybiera funkcję, naciśnięcie ją uruchamia. Przy regulacji, na przykład głośności, następne naciśnięcie wraca do wyboru.')}</p>}
      <div className="slots">
        {slots.map(([id, name], index) => {
          const assigned = bindings[id];
          return (
            <div key={id} className={`slot ${gesture === id ? 'selected' : ''}`}>
              <button className="slot-main" data-gesture={id} aria-pressed={gesture === id} onClick={() => onGesture(id)}>
                {assigned ? <ActionIcon action={assigned} /> : <Plus size={20} />}
                <span><small>{name}</small><b>{assigned ? actionName(assigned.type) : t('Brak akcji')}</b></span>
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
        : action.type === 'appVolume' ? <ProgramField key={control} action={action} onChange={setParam} notify={notify} />
        : action.type === 'timer' ? <label className="field"><span>{t(param.label)}</span>
          <input className="input" type="number" min={1} max={599} step={1} value={action.param ?? ''} onChange={(event) => setParam(event.target.value)} /></label>
        : action.type === 'profile' || param.options
        ? <label className="field"><span>{t(param.label)}</span>
          <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setParam(event.target.value)}>
            {action.type === 'profile' && <option value="">{others.length ? t('Wybierz profil') : t('Najpierw dodaj drugi profil')}</option>}
            {action.type === 'profile' ? others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : param.options!.map((name) => <option key={name} value={name}>{t(name)}</option>)}
          </select><ChevronDown size={18} /></div></label>
        : action.type === 'keys' ? <ShortcutField key={`${control}:${gesture}`} action={action} onChange={setParam} />
          : ['app', 'folder', 'script'].includes(action.type) ? <PathField key={`${control}:${gesture}`} action={action} onChange={setParam} notify={notify} />
            : <label className="field"><span>{t(param.label)}</span><input className="input" value={action.param ?? ''} placeholder={param.placeholder && t(param.placeholder)} onChange={(event) => setParam(event.target.value)} /></label>)}
      {action?.type === 'screen' && <p className="hint">{t('Naciśnięcie nic nie robi. Co ma być widać, wybierzesz w zakładce Wygląd.')}</p>}
      {isTimer(action) && <TimerHelp press={gesture !== 'double' && gesture !== 'hold'} restarts={gesture !== 'double' && gesture !== 'hold' && !bindings.hold} onPress={(reset) => displays.press(control, gesture, reset)} />}
      {problem && <p className="problem" role="status">{localize(problem)}</p>}
      {/* A shortcut started from here would only reach this window. */}
      {action && !problem && ACTIONS[action.type].kind === 'press' && action.type !== 'keys' && action.type !== 'keyFolder' && !ACTIONS[action.type].display && inDesktopApp()
        && <button className="button try-button" onClick={() => { tryAction(action).catch((error) => notify(errorText(error))); }}><Play size={18} />{t('Wypróbuj')}</button>}
      </>}
    </aside>
  );
}
