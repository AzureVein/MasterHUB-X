import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronUp, FolderOpen, ImagePlus, Keyboard, Play, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { MENU_LIMIT, isMenuSlot, menuSlots, moveSlot, nextSlot, setDialMenu, type DialState } from './dialMenu';
import { ActionIcon } from './icons';
import { readPicture } from './faces';
import { PAGE_TARGETS, PARENT_PAGE, ROOT_PAGE, backKey, newFolder, newPage, targetPage, topPages } from './keyPages';
import { checkAction, inDesktopApp, listAudioPrograms, pickPath, tryAction } from './lib';
import { LIGHTS } from './light';
import { BaseLight } from './LightGlow';
import { LightPanel, type LightTarget } from './LightPanel';
import {
  ACTIONS, ACTION_TYPES, CATEGORIES, KEY_COLORS, MODULE_LABELS, controlName, defaultCaption, deviceStateLabel,
  gestureFor, gesturesOf, hasDisplay, keyColor, kindOf, moduleOf, programName, type ActionKind, type NameLookup,
} from './model';
import { ART_SIZE, ArtDefs, ModuleArt } from './ModuleArt';
import { PageStrip } from './PageStrip';
import { shortcutText } from './shortcut';
import { GAP_RANGE } from './storage';
import type { Action, ActionType, Gesture, KeyLook, MenuSlot, ModuleId, Profile } from './types';
import { Segmented, freeName } from './ui';
import type { Displays } from './useDisplays';
import type { Hardware } from './useHardware';
import { METRICS } from './widgets';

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

export function Studio({ profile, profiles, names, pageId, onPage, hardware, dialState, displays, panel, edit, editProfile, notify }: StudioProps) {
  const arranging = panel === 'layout';
  const [selected, setSelected] = useState('button-2');
  const [wantedGesture, setGesture] = useState<Gesture>('press');
  // Undo or another profile may turn the list of the dial on or off.
  const gesture = isMenuSlot(wantedGesture) === (selected === 'dial' && profile.dialMenu) ? wantedGesture : firstGesture(profile, selected);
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
    if (isMenuSlot(target) && !dial?.[target] && menuSlots(dial).length >= MENU_LIMIT) { notify(`Dial mieści najwyżej ${MENU_LIMIT} funkcji.`); return; }
    setSelected(control);
    setGesture(target);
    if (profile.bindings[control]?.[target]?.type === type) return;
    if (control === back) { notify('W folderze ten przycisk zawsze wraca o poziom wyżej.'); return; }
    const { name, param } = ACTIONS[type];
    edit((current) => {
      // A new action brings its own icon and caption. A picture stays.
      const looks = target === 'press' ? withoutCaption(current.looks, control) : current.looks;
      if (type === 'keyFolder') {
        const folder = newFolder(`page-${Date.now()}`, freeName('Folder', current.pages.map((page) => page.name)), pageId);
        return { ...current, looks, pages: [...current.pages, folder], bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, param: folder.id } } } };
      }
      if (type === 'page') {
        const elsewhere = topPages(current).find((page) => page.id !== pageId);
        const page = elsewhere ?? newPage(`page-${Date.now()}`, 'Strona 2');
        const param = pageId === ROOT_PAGE ? page.id : ROOT_PAGE;
        const pages = param === page.id && !elsewhere ? [...current.pages, page] : current.pages;
        return { ...current, looks, pages, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, param } } } };
      }
      return { ...current, looks, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [target]: { type, ...(param?.options || param?.initial ? { param: param.initial ?? param.options![0] } : {}) } } } };
    }, { message: `${name}: ${controlName(control)}` });
  };

  const dropModule = (target: ModuleId) => {
    if (!draggedModule || draggedModule === target) return;
    edit((current) => {
      const order = current.moduleOrder.filter((id) => id !== draggedModule);
      order.splice(current.moduleOrder.indexOf(target), 0, draggedModule);
      return { ...current, moduleOrder: order };
    }, { message: 'Zmieniono kolejność modułów' });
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
      <section className="stage" aria-label="Moduły">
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
                        <ModuleArt id={id} profile={profile} live={hardware.live} dialState={dialState} widget={displays.widget} selected={panel === 'light' ? lightTarget : panel ? null : selected} dragged={dragged} dropTarget={dropTarget}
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
          <Library key={isMenuSlot(gesture) ? 'any' : kindOf(gesture)} displays={hasDisplay(selected, gesture)} kind={isMenuSlot(gesture) ? 'any' : kindOf(gesture)} current={profile.bindings[selected]?.[gesture]?.type}
            onPick={(type) => assign(selected, type, gesture)} onDragStart={setDragged} onDragEnd={() => { setDragged(null); setDropTarget(null); }} />
          <Inspector control={selected} gesture={gesture} onGesture={setGesture} profile={profile} profiles={profiles} names={names} pageId={pageId} isBack={selected === back} onPage={onPage} displays={displays} value={hardware.live[selected]?.value} edit={edit} notify={notify} />
        </>}
    </div>
  );
}

function withoutCaption(looks: Profile['looks'], control: string): Profile['looks'] {
  const { [control]: old, ...rest } = looks;
  return old?.image ? { ...rest, [control]: { image: old.image } } : rest;
}

function LayoutPanel({ profile, edit }: { profile: Profile; edit: EditProfile }) {
  return (
    <section className="drawer" aria-label="Układ modułów">
      <div className="drawer-head"><h2>Układ modułów</h2><span className="hint">Przeciągnij moduł w nowe miejsce.</span></div>
      <div className="layout-settings">
        <Segmented label="Ustawienie" value={profile.rows} options={[[1, 'Jeden rząd'], [2, 'Dwa rzędy']]} onChange={(rows) => edit((current) => ({ ...current, rows }), {})} />
        <Segmented label="Obrót" value={profile.orientation} options={[['landscape', 'Poziomo'], ['portrait', 'Pionowo']]} onChange={(orientation) => edit((current) => ({ ...current, orientation }), {})} />
        <label className="setting"><span>Odstęp</span>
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
  /** The chosen action has a screen to draw on. */
  displays: boolean;
  current?: ActionType;
  onPick: (type: ActionType) => void;
  onDragStart: (type: ActionType) => void;
  onDragEnd: () => void;
}

function Library({ kind, displays, current, onPick, onDragStart, onDragEnd }: LibraryProps) {
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [search, setSearch] = useState('');
  const categories = kind === 'any' ? [CATEGORIES[0], TURN_CATEGORY, ...CATEGORIES.slice(1)] : CATEGORIES;
  const shown = ACTION_TYPES.filter((type) => {
    const action = ACTIONS[type];
    return (displays || !action.display) && (kind === 'any' || action.kind === kind) && (kind === 'turn' || category === CATEGORIES[0] || (action.category ?? TURN_CATEGORY) === category)
      && action.name.toLowerCase().includes(search.trim().toLowerCase());
  });
  const startDrag = (event: DragEvent, type: ActionType) => {
    event.dataTransfer.setData('text/plain', ACTIONS[type].name);
    event.dataTransfer.effectAllowed = 'copy';
    onDragStart(type);
  };
  return (
    <section className="drawer" aria-label="Biblioteka akcji">
      <div className="drawer-head">
        <h2>Wybierz akcję</h2>
        {kind !== 'turn' && categories.filter((name) => displays || name !== 'Wskaźniki').map((name) => <button key={name} className="chip" aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
        <label className="search"><Search size={18} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Szukaj" aria-label="Szukaj akcji" /></label>
      </div>
      <div className="tiles">
        {shown.map((type) => (
          <button key={type} data-action={type} draggable aria-pressed={current === type} onClick={() => onPick(type)} onDragStart={(event) => startDrag(event, type)} onDragEnd={onDragEnd}>
            <ActionIcon action={{ type }} /><span>{ACTIONS[type].name}{ACTIONS[type].soon && <small>wkrótce</small>}</span>
          </button>
        ))}
        {!shown.length && <p className="hint">Nie ma takiej akcji. Spróbuj innego słowa albo kategorii.</p>}
      </div>
    </section>
  );
}

interface InspectorProps {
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

/** What a press does, and why a value is missing. */
function DisplayHelp({ action, holds, isMissing, onPress }: { action: Action; holds: boolean; isMissing: (metric: string) => boolean; onPress: (reset: boolean) => void }) {
  if (action.type === 'clock') return null;
  if (action.type === 'gauge') return (
    <>
      {isMissing(action.param ?? '') && <p className="problem" role="status">{action.param === 'cpuTemp'
        ? 'Windows nie udostępnia tej temperatury. Zainstaluj bezpłatny LibreHardwareMonitor i włącz w nim Options > Remote Web Server > Run.'
        : 'Ten komputer nie podaje tej wartości.'}</p>}
      <p className="hint">Naciśnięcie otwiera Menedżera zadań.</p>
    </>
  );
  return (
    <>
      <div className="field-row timer-buttons">
        <button className="button field-button" onClick={() => onPress(false)}><Play size={18} />Start / pauza</button>
        <button className="button field-button" onClick={() => onPress(true)}><RotateCcw size={18} />Od nowa</button>
      </div>
      <p className="hint">Naciśnięcie uruchamia i wstrzymuje.{!holds && ' Przytrzymanie ustawia czas od nowa.'}</p>
    </>
  );
}

function PathField({ action, onChange, notify }: { action: Action; onChange: (text: string) => void; notify: (message: string) => void }) {
  const { label, placeholder } = ACTIONS[action.type].param!;
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path);
    } catch (error) { notify(String(error)); }
  };
  return (
    <div className="field"><span>{label}</span><div className="field-row">
      <input className="input" aria-label={label} value={action.param ?? ''} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()}><FolderOpen size={18} />Wybierz</button>}
    </div></div>
  );
}

/** Programs that play sound now, the chosen one even when it is closed, or any file. */
function ProgramField({ action, onChange, notify }: { action: Action; onChange: (text: string) => void; notify: (message: string) => void }) {
  const [running, setRunning] = useState<string[]>([]);
  const refresh = () => { if (inDesktopApp()) listAudioPrograms().then(setRunning, (error) => notify(String(error))); };
  useEffect(refresh, []);
  const chosen = action.param ?? '';
  const options = [...new Set([...running, ...(chosen ? [chosen] : [])])];
  const browse = async () => {
    try {
      const path = await pickPath(action.type);
      if (path) onChange(path.split('\\').pop()!.toLowerCase());
    } catch (error) { notify(String(error)); }
  };
  return (
    <div className="field"><span>Program</span><div className="field-row">
      <div className="select"><select className="input" aria-label="Program" value={chosen} onFocus={refresh} onChange={(event) => onChange(event.target.value)}>
        <option value="">Wybierz program</option>
        {options.map((file) => <option key={file} value={file}>{programName(file)}</option>)}
      </select><ChevronDown size={18} /></div>
      {inDesktopApp() && <button className="button field-button" onClick={() => void browse()} title="Wybierz plik programu" aria-label="Wybierz plik programu"><FolderOpen size={18} /></button>}
    </div>
    <p className="hint field-hint">Na liście są programy, które mają teraz dźwięk. Przypisanie zostaje na stałe, także gdy program jest zamknięty.</p></div>
  );
}

function PictureField({ screen, image, onChange, notify }: { screen: 'key' | 'dial'; image?: string; onChange: (image?: string) => void; notify: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const load = async (file?: File) => {
    if (!file) return;
    try { onChange(await readPicture(file, screen)); } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  };
  return (
    <div className="field"><span>{screen === 'key' ? 'Obrazek na przycisku' : 'Obrazek na ekranie dialu'}</span><div className="field-row">
      {image && <img className={`picture ${screen}`} src={image} alt="" />}
      <button className="button field-button" onClick={() => input.current?.click()}><ImagePlus size={18} />{image ? 'Zmień' : 'Wybierz obrazek'}</button>
      {image && <button className="button field-button" onClick={() => onChange(undefined)} aria-label="Usuń obrazek" title="Usuń obrazek"><Trash2 size={18} /></button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
    </div></div>
  );
}

function ShortcutField({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const { label, placeholder } = ACTIONS.keys.param!;
  const [recording, setRecording] = useState(false);
  return (
    <div className="field"><span>{label}</span><div className="field-row">
      <input className="input" aria-label={label} value={action.param ?? ''} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      <button className="button field-button" aria-pressed={recording} onClick={() => setRecording(!recording)} onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording) return;
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          const text = shortcutText(event);
          if (text) { onChange(text); setRecording(false); }
        }}><Keyboard size={18} />{recording ? 'Naciśnij skrót' : 'Nagraj'}</button>
    </div></div>
  );
}

function Inspector({ control, gesture, onGesture, profile, profiles, names, pageId, isBack, onPage, displays, value, edit, notify }: InspectorProps) {
  const bindings = profile.bindings[control] ?? {};
  const look = profile.looks[control] ?? {};
  const action = bindings[gesture];
  const param = action && ACTIONS[action.type].param;
  const problem = useProblem(action);
  const press = bindings.press;
  const isKey = moduleOf(control) === 'keys';
  const isDial = control === 'dial';
  const caption = press && defaultCaption(press, names);
  const color = keyColor(press, look);

  const setParam = (text: string) => edit((current) => ({
    ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: { ...current.bindings[control]![gesture]!, param: text } } },
  }), { group: `param:${control}:${gesture}` });
  const setLook = (change: KeyLook, group: string) => edit((current) => ({
    ...current, looks: { ...current.looks, [control]: { ...current.looks[control], ...change } },
  }), { group: `${group}:${control}` });
  const setImage = (image?: string) => edit((current) => {
    const { image: _, ...rest } = current.looks[control] ?? {};
    return { ...current, looks: { ...current.looks, [control]: image ? { ...rest, image } : rest } };
  }, { message: image ? `Ustawiono obrazek: ${controlName(control)}` : `Usunięto obrazek: ${controlName(control)}` });
  /** Points the action at a page. An empty value adds a new one. */
  const setPageTarget = (value: string) => {
    if (value) { setParam(value); return; }
    edit((current) => {
      const page = newPage(`page-${Date.now()}`, freeName(`Strona ${topPages(current).length + 2}`, current.pages.map((item) => item.name)));
      return { ...current, pages: [...current.pages, page], bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: { type: 'page', param: page.id } } } };
    }, { message: 'Dodano nową stronę przycisków' });
  };
  const setFolderName = (name: string) => edit((current) => ({ ...current, pages: current.pages.map((page) => page.id === action?.param ? { ...page, name } : page) }), { group: `folder:${action?.param}` });
  const remove = (target: Gesture) => {
    const { [target]: _, ...rest } = bindings;
    onGesture(isMenuSlot(target) ? menuSlots(rest)[0] ?? nextSlot(rest) : target);
    edit((current) => {
      const next = { ...current.bindings[control] };
      delete next[target];
      const looks = target === 'press' ? withoutCaption(current.looks, control) : current.looks;
      return { ...current, looks, bindings: { ...current.bindings, [control]: next } };
    }, { message: `Usunięto akcję: ${controlName(control)}` });
  };

  const move = (slot: MenuSlot, by: 1 | -1) => {
    onGesture(moveSlot(bindings, slot, by).slot);
    edit((current) => ({ ...current, bindings: { ...current.bindings, dial: moveSlot(current.bindings.dial, slot, by).bindings } }), { message: 'Zmieniono kolejność funkcji' });
  };
  const setMenu = (on: boolean) => {
    if (on === profile.dialMenu) return;
    const next = setDialMenu(profile, on);
    onGesture(firstGesture(next, 'dial'));
    edit((current) => setDialMenu(current, on), { message: on ? 'Dial: wiele funkcji' : 'Dial: jedna funkcja' });
  };
  const isMenu = isDial && profile.dialMenu;
  const functions = menuSlots(bindings);
  const slots: [Gesture, string][] = isMenu ? functions.map((slot, index) => [slot, `Funkcja ${index + 1}`]) : gesturesOf(control);
  const adding = isMenu && !action;

  const others = profiles.filter((item) => item.id !== profile.id);
  if (isBack) return (
    <aside className="inspector" aria-label="Ustawienia elementu">
      <div className="inspector-head"><div className="key-preview"><ActionIcon action={press!} size={26} color={color} /><span>{caption}</span></div><div><h1>{controlName(control)}</h1><small>Powrót z folderu</small></div></div>
      <p className="hint">Ten przycisk zawsze wraca o poziom wyżej, dlatego nie można go zmienić.</p>
      <button className="button try-button" onClick={() => onPage(targetPage(profile, pageId, PARENT_PAGE)!)}><ActionIcon action={press!} size={18} />Wróć</button>
    </aside>
  );
  return (
    <aside className="inspector" aria-label="Ustawienia elementu">
      <div className="inspector-head">
        {isKey && <div className="key-preview" style={look.image ? { background: `center / cover url("${look.image}")` } : undefined}>{press && !look.image && <ActionIcon action={press} size={26} color={color} />}{(look.label || !look.image) && <span>{look.label || caption}</span>}</div>}
        <div><h1>{controlName(control)}</h1><small>{MODULE_LABELS[moduleOf(control)]}{value != null && ` · ${value}%`}</small></div>
      </div>
      {isDial && <Segmented label="" value={isMenu ? 'many' : 'one'} options={[['one', 'Jedna funkcja'], ['many', 'Wiele funkcji']]} onChange={(value) => setMenu(value === 'many')} />}
      {isMenu && <p className="hint">Obrót wybiera funkcję, naciśnięcie ją uruchamia. Przy regulacji, na przykład głośności, następne naciśnięcie wraca do wyboru.</p>}
      <div className="slots">
        {slots.map(([id, name], index) => {
          const assigned = bindings[id];
          return (
            <div key={id} className={`slot ${gesture === id ? 'selected' : ''}`}>
              <button className="slot-main" data-gesture={id} aria-pressed={gesture === id} onClick={() => onGesture(id)}>
                {assigned ? <ActionIcon action={assigned} /> : <Plus size={20} />}
                <span><small>{name}</small><b>{assigned ? ACTIONS[assigned.type].name : 'Brak akcji'}</b></span>
              </button>
              {isMenuSlot(id) && gesture === id && <>
                {index > 0 && <button className="icon-button" title="Przesuń wyżej" aria-label={`Przesuń wyżej: ${name}`} onClick={() => move(id, -1)}><ChevronUp size={18} /></button>}
                {index < functions.length - 1 && <button className="icon-button" title="Przesuń niżej" aria-label={`Przesuń niżej: ${name}`} onClick={() => move(id, 1)}><ChevronDown size={18} /></button>}
              </>}
              {assigned && <button className="icon-button" title="Usuń akcję" aria-label={`Usuń akcję: ${name}`} onClick={() => remove(id)}><Trash2 size={18} /></button>}
            </div>
          );
        })}
        {isMenu && functions.length < MENU_LIMIT && <div className={`slot ${adding ? 'selected' : ''}`}>
          <button className="slot-main" data-gesture="add" aria-pressed={adding} onClick={() => onGesture(nextSlot(bindings))}><Plus size={20} /><span><b>Dodaj funkcję</b>{adding && <small>Wybierz akcję z listy na dole</small>}</span></button>
        </div>}
      </div>
      {(gesture === 'hold' || gesture === 'double') && action && <p className="hint">Czas {gesture === 'hold' ? 'przytrzymania' : 'dwukliku'} zmienisz w Ustawieniach.</p>}
      {param && (action.type === 'keyFolder' ? <div className="field"><span>{param.label}</span><div className="field-row">
        <input className="input" aria-label={param.label} maxLength={24} value={names('page', action.param ?? '') ?? ''} placeholder="Folder" onChange={(event) => setFolderName(event.target.value)} />
        <button className="button field-button" onClick={() => onPage(action.param!)}><FolderOpen size={18} />Otwórz</button>
      </div></div>
        : action.type === 'page' ? <label className="field"><span>Dokąd</span>
        <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setPageTarget(event.target.value)}>
          {[{ id: ROOT_PAGE, name: 'Główna' }, ...profile.pages.filter((page) => !page.parent || page.id === action.param)].filter((page) => page.id !== pageId || page.id === action.param).map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
          {PAGE_TARGETS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          <option value="">+ Nowa strona</option>
        </select><ChevronDown size={18} /></div></label>
        : action.type === 'appVolume' ? <ProgramField key={control} action={action} onChange={setParam} notify={notify} />
        : action.type === 'gauge' ? <label className="field"><span>{param.label}</span>
          <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setParam(event.target.value)}>
            {Object.entries(METRICS).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
          </select><ChevronDown size={18} /></div></label>
        : action.type === 'timer' ? <label className="field"><span>{param.label}</span>
          <input className="input" type="number" min={1} max={599} step={1} value={action.param ?? ''} onChange={(event) => setParam(event.target.value)} /></label>
        : action.type === 'profile' || param.options
        ? <label className="field"><span>{param.label}</span>
          <div className="select"><select className="input" value={action.param ?? ''} onChange={(event) => setParam(event.target.value)}>
            {action.type === 'profile' && <option value="">{others.length ? 'Wybierz profil' : 'Najpierw dodaj drugi profil'}</option>}
            {action.type === 'profile' ? others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : param.options!.map((name) => <option key={name}>{name}</option>)}
          </select><ChevronDown size={18} /></div></label>
        : action.type === 'keys' ? <ShortcutField key={`${control}:${gesture}`} action={action} onChange={setParam} />
          : ['app', 'folder', 'script'].includes(action.type) ? <PathField key={`${control}:${gesture}`} action={action} onChange={setParam} notify={notify} />
            : <label className="field"><span>{param.label}</span><input className="input" value={action.param ?? ''} placeholder={param.placeholder} onChange={(event) => setParam(event.target.value)} /></label>)}
      {action && ACTIONS[action.type].display && <DisplayHelp action={action} holds={Boolean(bindings.hold)} isMissing={displays.isMissing} onPress={(reset) => displays.press(control, gesture, reset)} />}
      {problem && <p className="problem" role="status">{problem}</p>}
      {/* A shortcut started from here would only reach this window. */}
      {action && !problem && ACTIONS[action.type].kind === 'press' && action.type !== 'keys' && action.type !== 'keyFolder' && !ACTIONS[action.type].display && inDesktopApp()
        && <button className="button try-button" onClick={() => { tryAction(action).catch((error) => notify(String(error))); }}><Play size={18} />Wypróbuj</button>}
      {(isKey || isDial) && !isMenu && <PictureField screen={isKey ? 'key' : 'dial'} image={look.image} onChange={setImage} notify={notify} />}
      {isKey && (press || look.image) && <>
        <label className="field"><span>{press && ACTIONS[press.type].display ? 'Nazwa nad wartością' : 'Podpis na przycisku'}</span><input className="input" maxLength={24} value={look.label ?? ''} placeholder={press && ACTIONS[press.type].display ? 'Domyślna' : look.image ? 'Bez podpisu' : caption} onChange={(event) => setLook({ label: event.target.value }, 'label')} /></label>
        {!look.image && <div className="field"><span>Kolor ikony</span><div className="swatches">
          {KEY_COLORS.map(([hex, name]) => <button key={hex} style={{ background: hex }} title={name} aria-label={name} aria-pressed={color === hex} onClick={() => setLook({ color: hex }, 'color')} />)}
        </div></div>}
      </>}
    </aside>
  );
}
