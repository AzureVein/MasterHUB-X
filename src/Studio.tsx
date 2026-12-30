import type { DialState } from './dialMenu';
import { controlsIn, isDial, kindOfModule, moduleWith } from './units';
import { changeSeveral } from './severalKeys';
import { stateOf } from './deck';
import { useContext, useEffect, useState, type MouseEvent } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, FolderOpen, Pencil, Play, Plus, Repeat2, RotateCcw, Trash2 } from 'lucide-react';
import { WindowListFields } from './WindowListFields';
import { GameField, HeldField, ParamField, RunningField, StartField, TimerFields, useProblem } from './ActionFields';
import { freeKeys } from './fitModules';
import { fillKeys, suggestions } from './suggest';
import { ActionLibrary } from './ActionLibrary';
import { Appearance, type SeveralKeys } from './Appearance';
import { DialSettings } from './DialSettings';
import { changeBack, sideAction, turnedOver } from './sides';
import { MENU_LIMIT, hasMenu, isMenuSlot, lookKey, menuSlots, moveSlot, nextSlot, setDialMenu } from './dialMenu';
import type { Place } from './find';
import { errorText, localize, t } from './i18n';
import { aboutAction } from './actionHelp';
import { ActionIcon } from './icons';
import { withoutSong } from './songTile';
import { PAGE_TARGETS, PARENT_PAGE, ROOT_PAGE, backKey, macroPage, newFolder, newPage, pageName, pageRoute, targetPage, topPages } from './keyPages';
import { LayoutPanel } from './LayoutPanel';
import { inDesktopApp, tryAction } from './lib';
import { LIGHTS } from './light';
import { changeLook, faceOf } from './looks';
import { changesTurn, freeTurnSlot, isTurnSlot, turnSlots } from './knobTurns';
import { newMacro } from './macros';
import {
  ACTIONS, ACTION_TYPES, MODULE_LABELS, actionName, actionTitle, canAlternate, canStart, goesToRunning, canSpeedUp, controlName, gestureFor, gesturesOf, hasScreen,
  isHeld, isTimer, kindOf, moduleOf, withParam,
  STEP_SIZES, usualStep,
} from './model';
import { freeName } from './names';
import { homeProblem } from './home';
import { obsProblem } from './obs';
import { spotifyProblem } from './spotify';
import { claudeProblem } from './claude';
import { ScreenFace } from './ScreenFace';
import { SheetPanel } from './SheetPanel';
import { Stage, type StageProps } from './Stage';
import type { Settings } from './storage';
import { themeName } from './themes';
import type { Action, ActionType, EditProfile, Gesture, KeyLook, Macro, MenuSlot, Profile, Theme } from './types';
import { Segmented, Switch } from './ui';
import { useControlTools } from './useControlTools';
import { ClaudeContext } from './useClaude';
import { HomeContext } from './useHome';
import { ObsContext } from './useObs';
import { SpotifyContext } from './useSpotify';
import { streamlabsProblem } from './streamlabs';
import { twitchProblem } from './twitch';
import { StreamlabsContext, TwitchContext } from './useStreaming';
import { useTouched } from './useTouched';

interface StudioProps extends StageProps {
  /** Where the search has led. */
  start?: Place;
  profiles: Profile[];
  pageId: string;
  onPage: (id: string) => void;
  /** The modules are being arranged. */
  arranging: boolean;
  /** Changes the controls of the open page. */
  edit: EditProfile;
  /** Changes the whole profile, all pages included. */
  editProfile: EditProfile;
  /** The theme of the open page. */
  theme: Theme;
  /** Opens the theme to change it, at the light of the given control if there is one. */
  onTheme: (light?: string) => void;
  /** Makes a theme out of the look of one key. */
  onNewTheme: (look: KeyLook) => void;
  macros: Macro[];
  /** Opens the macro in the Automation page. */
  onMacro: (id: string) => void;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** The key whose other side is being changed. */
  onSide: (control?: string) => void;
  notify: (message: string) => void;
}

/** The control selected last, also after coming back from another page. */
let lastControl = 'button-2';
/** A place for an action found by the search: the selected control, or a knob when the action needs turning. */
export const controlFor = (type: ActionType) => {
  const control = [lastControl, 'button-2', 'knob-1', 'dial'].find((id) => gestureFor(id, type) !== undefined && (hasScreen(id) || !ACTIONS[type].display)) ?? lastControl;
  return { control, gesture: gestureFor(control, type) };
};

const firstGesture = (profile: Profile, control: string): Gesture => {
  if (!hasMenu(profile, control)) return gesturesOf(control)[0][0];
  return menuSlots(profile.bindings[control])[0] ?? nextSlot(profile.bindings[control]);
};


export function Studio({ start, profiles, pageId, onPage, arranging, edit, editProfile, theme, onTheme, onNewTheme, macros, onMacro, settings, onSettings, onSide, notify, ...stage }: StudioProps) {
  const { profile, names, dialStates, displays, hardware, sheet, screens } = stage;
  const [selected, setSelected] = useState(start?.control ?? lastControl);
  useEffect(() => { lastControl = selected; }, [selected]);
  const [wantedGesture, setWantedGesture] = useState<Gesture>(start?.gesture ?? 'press');
  // Undo or another profile may turn the list of the dial on or off.
  const gesture = isMenuSlot(wantedGesture) === hasMenu(profile, selected) ? wantedGesture : firstGesture(profile, selected);
  const place = [profile.id, pageId, selected, gesture].join('/');
  /** What the panel shows: the action of every other press, or the list of actions. It holds for one place only. */
  const [part, setPart] = useState<{ place: string; second?: boolean; listing?: boolean }>({ place, listing: Boolean(start?.search) });
  const [startSearch, setStartSearch] = useState(start?.search ?? '');
  const own = part.place === place ? part : { place };
  const first = profile.bindings[selected]?.[gesture];
  const second = own.second === true && first !== undefined && canAlternate(first.type);
  const [settingDial, setSettingDial] = useState(start?.dialSettings === true);
  const [dragged, setDragged] = useState<{ type: ActionType; ready?: Action } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const back = backKey(profile, pageId);
  /** The page that a key opens. A macro opens it by one of its steps. */
  const pageOf = (action?: Action): string | null => {
    if (action?.type === 'macro') return macroPage(profile, macros.find(({ id }) => id === action.param));
    return action?.param && ['page', 'keyFolder'].includes(action.type) ? targetPage(profile, pageId, action.param) : null;
  };
  /** Double click goes where the key leads. */
  const follow = (event: MouseEvent) => {
    const control = (event.target as Element).closest('[data-control]')?.getAttribute('data-control');
    const action = control ? profile.bindings[control]?.press : undefined;
    const target = arranging || (sheet && control?.startsWith('button-')) ? null : pageOf(action);
    if (target) onPage(target);
  };
  const setGesture = (next: Gesture) => { setPart({ place: '' }); setWantedGesture(next); };
  /** Keys whose look changes together. Null while the look of one key is changed. */
  const [several, setSeveral] = useState<string[] | null>(null);
  const isKey = (control: string) => moduleOf(control) === 'keys' && control !== back;
  const found = hardware.devices.filter(({ id }) => kindOfModule(id) === 'keys').map(({ id }) => id);
  const keyModules = found.length ? found : ['keys'];
  const also = several?.filter((control) => control !== selected && isKey(control)) ?? [];
  useEffect(() => setSeveral(null), [profile.id, pageId, stage.focus, arranging, sheet !== undefined]);
  const pageOfKeys = () => keyModules.flatMap((id) => controlsIn(id)).filter((control) => control !== back);
  /** The look of all chosen keys. */
  const editLook: EditProfile = (change, options) => edit(!also.length ? change : (current) => changeSeveral(current, change(current), selected, also), { ...options, ...(options.message && also.length ? { message: t('{0} (przyciski: {1})', options.message, also.length + 1) } : {}) });
  const select = (control: string, more = false) => {
    if ((more || several) && isKey(control) && isKey(selected)) {
      const now = new Set(several ?? [selected]);
      if (control === selected) return;
      if (now.has(control)) now.delete(control); else now.add(control);
      setSeveral([...now]);
      return;
    }
    setSeveral(null);
    setSelected(control);
    setGesture(firstGesture(profile, control));
  };
  useTouched(settings.followTouch && !arranging, (global, touched) => {
    const place = stage.locate(global);
    if (!place) return;
    const { hub, control } = place;
    if (hub !== stage.focus) stage.onHub(hub);
    else if (control === selected) return;
    select(control);
    if (!hasMenu(profile, control)) setGesture(touched);
  });
  const tools = useControlTools({
    profile, pageId, enabled: !arranging && !sheet, selected, gesture, back, modules: keyModules, onSelect: select, edit, notify,
    drawing: (control) => hasScreen(control) ? <ScreenFace face={faceOf(profile, control, stateOf(dialStates, control), names, displays.live(control))} size={64} withImage /> : <span>{controlName(control)}</span>,
  });

  const assign = (control: string, type: ActionType, preferred?: Gesture, ready?: Action) => {
    const dial = profile.bindings[control];
    const target = hasMenu(profile, control) ? preferred ?? nextSlot(dial) : gestureFor(control, type, preferred);
    if (!target) return;
    if (sheet && control.startsWith('button-')) { notify(t('Przyciski zajmuje teraz lista. Zamknij ją, żeby zmienić stronę.')); return; }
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
      const looks = type === 'screen' ? { ...current.looks, [lookKey(control, target)]: { show: { type: 'gauge', metric: 'cpu' } as const } }
        // Something else chosen for the screen would hide the song.
        : type === 'song' && target !== 'double' && target !== 'hold' ? { ...current.looks, [lookKey(control, target)]: changeLook(current.looks[lookKey(control, target)], { show: undefined }) } : current.looks;
      // The way of turning belongs to the knob, not to the action.
      const turning = ACTIONS[type].kind === 'turn' ? { ...(before?.reverse ? { reverse: true } as const : {}), ...(before?.fast && canSpeedUp(type) ? { fast: true } as const : {}) } : {};
      // A second function of a knob needs something that goes to it.
      const own = current.bindings[control] ?? {};
      const switching = isTurnSlot(target) && !own.press && !changesTurn(own) ? { press: { type: 'nextTurn' } as const } : {};
      return { ...current, looks, bindings: { ...current.bindings, [control]: { ...own, ...switching, [target]: { type, ...kept, ...turning, ...goesToRunning(type), ...(param?.options || param?.initial ? { param: param.initial ?? param.options![0] } : {}), ...ready } } } };
    }, { message: `${ready?.name ?? actionName(type)}: ${controlName(control)}` });
  };

  const assignSecond = (type: ActionType, ready?: Action) => {
    const { param } = ACTIONS[type];
    const initial = type === 'page' ? 'next' : param?.initial ?? param?.options?.[0];
    edit((current) => ({ ...current, bindings: { ...current.bindings, [selected]: { ...current.bindings[selected], [gesture]: { ...current.bindings[selected]![gesture]!, second: { type, ...goesToRunning(type), ...(initial ? { param: initial } : {}), ...ready } } } } }), { message: `${ready?.name ?? actionName(type)}: ${controlName(selected)}` });
  };

  const assigned = second ? first?.second : first;
  /** An empty screen that already looks like something is more likely to be changed than to get an action. */
  const styled = hasScreen(selected) && !assigned && Object.keys(profile.looks[lookKey(selected, gesture)] ?? {}).length > 0 && gesture === firstGesture(profile, selected);
  const listing = selected !== back && (own.listing ?? (!assigned && !styled));
  const kind = second ? 'press' : isMenuSlot(gesture) ? 'any' : kindOf(gesture);
  const types = ACTION_TYPES.filter((type) => {
    const action = ACTIONS[type];
    return (!second || canAlternate(type)) && (!action.knobOnly || moduleOf(selected) === 'knobs') && (!action.keyOnly || moduleOf(selected) === 'keys') && (hasScreen(selected) || !action.display) && (kind === 'any' || (!action.menuOnly && action.kind === kind) || (type === 'song' && isDial(selected) && !second));
  });
  const page = profiles.find(({ id }) => id === profile.id) ?? profile;
  const free = moduleOf(selected) === 'keys' && !assigned && listing ? freeKeys(page, pageId, back ?? undefined) : [];
  const suggested = assigned || second || !listing ? [] : suggestions(page, selected, (type) => types.includes(type));
  const fill = () => {
    const ready = fillKeys(page, free);
    edit((current) => ({ ...current, bindings: { ...current.bindings, ...Object.fromEntries(Object.entries(ready).map(([control, action]) => [control, { press: action }])) } }), { message: t('Wypełniono przyciski: {0}', Object.keys(ready).length) });
  };
  const library = <ActionLibrary suggested={suggested} onFill={free.length > 1 ? { count: Math.min(free.length, Object.keys(fillKeys(page, free)).length), run: fill } : undefined} key={`${kind}:${second}`} types={types} startSearch={startSearch} onStarted={() => setStartSearch('')} current={assigned?.type}
    onPick={(type, ready) => { setPart({ place, second }); if (second) assignSecond(type, ready); else assign(selected, type, gesture, ready); }}
    onDragStart={(type, ready) => setDragged({ type, ready })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} />;

  return (
    <div className="split">
      <Stage {...stage} selected={arranging ? null : selected} also={also} onSelect={arranging ? () => {} : select} current={arranging ? undefined : moduleWith(selected)} onReorder={arranging ? edit : undefined}
        dragged={dragged?.type ?? null} dropTarget={tools.over ?? dropTarget} moved={tools.from} onDragOver={setDropTarget}
        onDrop={(control) => { if (dragged) assign(control, dragged.type, control === selected && !isMenuSlot(gesture) ? gesture : undefined, dragged.ready); setDragged(null); setDropTarget(null); }}
        overlay={tools.overlay} onPointerDown={tools.onPointerDown} onContextMenu={tools.onContextMenu} onDoubleClick={follow} />
      {arranging ? <LayoutPanel profile={profiles.find((item) => item.id === profile.id) ?? profile} edit={editProfile} upright={hardware.upright} placed={hardware.devices.some((device) => device.place)} settings={settings} onSettings={onSettings} />
        : sheet && selected.startsWith('button-') ? <SheetPanel sheet={sheet} own={screens.bindings[selected] ?? {}} pageName={pageName(profile, pageId) ?? ''} />
        : <Inspector {...{ editLook, several: several && isKey(selected) ? { count: also.length + 1, all: () => setSeveral(pageOfKeys()), end: () => setSeveral(null) } : isKey(selected) ? { start: () => setSeveral([selected]) } : undefined, onCopyLook: tools.copyLookOf, second, listing, library, settingDial, dialState: stateOf(dialStates, selected), gesture, profile, profiles, names, pageId, onPage, displays, edit, theme, onTheme, onNewTheme, macros, onMacro, settings, onSettings, onSide, notify }} control={selected} isBack={selected === back} value={hardware.live[selected]?.value}
          onSecond={(on) => setPart({ place, second: on })} onListing={(on) => setPart({ place, second: on ? second : second && assigned !== undefined, listing: on })} onSettingDial={setSettingDial} onGesture={setGesture} />}
    </div>
  );
}

interface InspectorProps extends Pick<StudioProps, 'profile' | 'profiles' | 'names' | 'pageId' | 'onPage' | 'displays' | 'edit' | 'theme' | 'onTheme' | 'onNewTheme' | 'macros' | 'onMacro' | 'settings' | 'onSettings' | 'onSide' | 'notify'> {
  dialState: DialState;
  /** The action of every other press is being edited. */
  second: boolean;
  onSecond: (on: boolean) => void;
  /** An action is being chosen. */
  listing: boolean;
  onListing: (on: boolean) => void;
  library: React.ReactNode;
  /** What the dial does in every profile is shown instead of its functions. */
  settingDial: boolean;
  onCopyLook: (control: string) => void;
  /** Changes the look of all chosen keys. */
  editLook: EditProfile;
  several?: SeveralKeys;
  onSettingDial: (on: boolean) => void;
  control: string;
  gesture: Gesture;
  onGesture: (gesture: Gesture) => void;
  /** The key that leads out of the open folder. */
  isBack: boolean;
  value?: number;
}

/** Lets the user try the timer and explains what the module does with it. */
function TimerHelp({ press, restarts, onPress }: { press: boolean; restarts: boolean; onPress: (reset: boolean) => void }) {
  return (
    <>
      <div className="field-row timer-buttons">
        <button className="button field-button" onClick={() => onPress(false)}><Play size={18} />{t('Start / pauza')}</button>
        <button className="button field-button" onClick={() => onPress(true)}><RotateCcw size={18} />{t('Od nowa')}</button>
      </div>
      <p className="hint">{t('Uruchamia i wstrzymuje.')}{restarts && ` ${t('Przytrzymanie ustawia czas od nowa.')}`}{!restarts && ` ${t('Od nowa ustawisz go tylko w tym oknie.')}`}{!press && ` ${t('Czas pojawi się na ekranie po uruchomieniu. Żeby widzieć go zawsze, wybierz Minutnik lub stoper niżej, w części Wygląd.')}`}</p>
    </>
  );
}

/** Everything about the selected control: first what it does, then what it looks like. */
function Inspector({ onCopyLook, editLook, several, second, onSecond, listing, onListing, library, settingDial, onSettingDial, control, gesture, onGesture, isBack, value, profile, profiles, names, pageId, onPage, displays, edit, dialState, theme, onTheme, onNewTheme, macros, onMacro, settings, onSettings, onSide, notify }: InspectorProps) {
  const bindings = profile.bindings[control] ?? {};
  const [backOf, setBackOf] = useState<string>();
  const turns = sideAction(bindings) !== undefined && !(several && 'count' in several);
  /** The other side of the key is being changed. The module shows it for that time. */
  const onBack = turns && backOf === control;
  useEffect(() => { onSide(onBack ? control : undefined); return () => onSide(undefined); }, [onBack, control, onSide]);
  const seen = onBack ? turnedOver(profile, [control]) : profile;
  const first = bindings[gesture];
  const action = second ? first?.second : first;
  const param = action && ACTIONS[action.type].param;
  const press = bindings.press;
  const obs = useContext(ObsContext);
  const home = useContext(HomeContext);
  const spotify = useContext(SpotifyContext);
  const twitch = useContext(TwitchContext);
  const streamlabs = useContext(StreamlabsContext);
  const { setup: claude, others: { setups: otherAi } } = useContext(ClaudeContext);
  const wrong = useProblem(action?.type === 'macro' && !macros.some((item) => item.id === action.param) ? { type: 'macro' } : action);
  const problem = wrong ?? obsProblem(action, obs) ?? homeProblem(action, home) ?? spotifyProblem(action, spotify) ?? twitchProblem(action, twitch) ?? streamlabsProblem(action, streamlabs) ?? claudeProblem(action, claude, otherAi);
  const onDial = isDial(control);

  /** Changes the action that is being edited: the first one or the second one. */
  const changeAction = (current: Profile, change: (action: Action) => Action): Profile => {
    const own = current.bindings[control]![gesture]!;
    const { second: other, ...alone } = own;
    const next = second ? { ...own, second: change(other!) } : { ...change(alone), ...(other ? { second: other } : {}) };
    return { ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [gesture]: next } } };
  };
  const setParam = (text: string, name?: string) => edit((current) => changeAction(current, (own) => withParam(own, text, name)), { group: `param:${control}:${gesture}:${second}` });
  const setStart = (start: string) => edit((current) => changeAction(current, ({ start: before, running, ...own }) => ({ ...own, ...(start ? { start, ...(running || !before ? { running: true } : {}) } : {}) })), { group: `start:${control}:${gesture}` });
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
  const macroOpens = macroPage(profile, macro);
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
      else if (current.bindings[control]?.[target]?.type === 'song' && looks[control]) looks[control] = withoutSong(looks[control])!;
      return { ...current, looks, bindings: { ...current.bindings, [control]: next } };
    }, { message: t('Usunięto akcję: {0}', controlName(control)) });
  };

  const move = (slot: MenuSlot, by: 1 | -1) => {
    onGesture(moveSlot(profile, slot, by, control).slot);
    edit((current) => moveSlot(current, slot, by, control).profile, { message: t('Zmieniono kolejność funkcji') });
  };
  const setMenu = (on: boolean) => {
    if (on === hasMenu(profile, control)) return;
    const next = setDialMenu(profile, on, control);
    onGesture(firstGesture(next, control));
    edit((current) => setDialMenu(current, on, control), { message: on ? t('Dial: wiele funkcji') : t('Dial: jedna funkcja') });
  };
  const isMenu = hasMenu(profile, control);
  const isKnob = moduleOf(control) === 'knobs';
  const nextTurnSlot = freeTurnSlot(bindings);
  const severalTurns = isKnob && turnSlots(bindings).length > 1;
  const functions = menuSlots(bindings);
  const slots: [Gesture, string][] = isMenu ? functions.map((slot, index) => [slot, t('Funkcja {0}', index + 1)]) : gesturesOf(control).filter(([id]) => !isTurnSlot(id) || bindings[id] || id === gesture);
  const adding = isMenu && !action;

  const state = isMenu ? { index: Math.max(0, functions.indexOf(gesture as MenuSlot)), active: false } : dialState;
  const preview = hasScreen(control) && <div className={`screen-preview ${onDial ? 'round' : ''}`}><ScreenFace face={faceOf(seen, control, state, names, displays.live(control, state))} size={56} withImage /></div>;

  const others = profiles.filter((item) => item.id !== profile.id);
  const head = (note: string) => <header className="side-head">{preview}<div><h1>{controlName(control)}</h1><small>{note}</small></div></header>;
  if (isBack) return (
    <aside className="side" aria-label={t('Ustawienia elementu')}>
      {head(t('Powrót z folderu'))}
      <div className="side-scroll">
        <p className="hint">{t('Ten przycisk zawsze wraca o poziom wyżej, dlatego nie można go zmienić.')}</p>
        <button className="button" onClick={() => onPage(targetPage(profile, pageId, PARENT_PAGE)!)}><ActionIcon action={press!} size={18} />{t('Wróć')}</button>
      </div>
    </aside>
  );
  const gestures = <div className={`gestures ${slots.length === 1 && !isMenu ? 'one' : slots.length > 3 || isMenu ? 'two' : ''}`} role="group" aria-label={isMenu ? t('Funkcje Diala') : t('Gesty')}>
    {slots.map(([id, name]) => {
      const assigned = bindings[id];
      const title = assigned ? actionTitle(assigned) + (assigned.second ? ` / ${actionTitle(assigned.second)}` : '') : t('Brak akcji');
      return <button key={id} data-gesture={id} title={title} aria-pressed={gesture === id} data-empty={!assigned || undefined} onClick={() => onGesture(id)}>{assigned ? <ActionIcon action={assigned} size={18} /> : <Plus size={18} />}<span>{isMenu && assigned ? actionTitle(assigned) : name}</span></button>;
    })}
    {isMenu && functions.length < MENU_LIMIT && <button data-gesture="add" data-empty aria-pressed={adding} onClick={() => onGesture(nextSlot(bindings))}><Plus size={18} /><span>{t('Dodaj funkcję')}</span></button>}
    {isKnob && bindings.turn && nextTurnSlot && !isTurnSlot(gesture === nextTurnSlot ? gesture : '') && <button data-gesture="add-turn" data-empty onClick={() => onGesture(nextTurnSlot)}><Plus size={18} /><span>{t('Dodaj obrót')}</span></button>}
  </div>;
  const mode = onDial && <Segmented label="" value={isMenu ? 'many' : 'one'} options={[['one', t('Jedna funkcja')], ['many', t('Wiele funkcji')]]} onChange={(value) => setMenu(value === 'many')} />;
  const parts = first && canAlternate(first.type) && !isHeld(first) && (second || first.second) && <div className="line"><Segmented label="" value={second ? 2 : 1} options={[[1, t('1. naciśnięcie')], [2, t('2. naciśnięcie')]]} onChange={(part) => onSecond(part === 2)} />
    <button className="icon-button" title={t('Usuń drugą akcję')} aria-label={t('Usuń drugą akcję')} onClick={dropSecond}><Trash2 size={18} /></button></div>;
  const index = isMenuSlot(gesture) ? functions.indexOf(gesture) : -1;
  // A shortcut started from here would only reach this window.
  const usual = action && usualStep(action.type);
  const triable = action && !problem && !isHeld(action) && ACTIONS[action.type].kind === 'press' && !['keys', 'text', 'keyFolder', 'crank', 'otherSide'].includes(action.type) && !ACTIONS[action.type].display && inDesktopApp();
  const hasLook = hasScreen(control) && (!isMenu || first !== undefined);
  return (
    <aside className="side" aria-label={t('Ustawienia elementu')}>
      {head(`${MODULE_LABELS[moduleOf(control)]}${value != null ? ` · ${value}%` : ''}`)}
      {onDial && <div className="tabs side-tabs" role="tablist">
        <button className="tab" role="tab" data-tab="actions" aria-selected={!settingDial} aria-current={!settingDial || undefined} onClick={() => onSettingDial(false)}>{t('Ten element')}</button>
        <button className="tab" role="tab" data-tab="settings" aria-selected={settingDial} aria-current={settingDial || undefined} onClick={() => onSettingDial(true)}>{t('Zachowanie')}</button>
      </div>}
      {onDial && settingDial ? <div className="side-scroll"><DialSettings settings={settings} picture={displays.song?.picture} onSettings={onSettings} notify={notify} /></div> : listing ? <>
        <div className="side-fixed">{mode}{gestures}{parts}</div>
        <div className="side-list">
          <div className="choose">
            {action && <button className="icon-button" data-field="keep-action" title={t('Wróć bez zmiany')} aria-label={t('Wróć bez zmiany')} onClick={() => onListing(false)}><ArrowLeft size={18} /></button>}
            <h2>{action ? t('Zmień akcję') : second ? t('Co ma zrobić co drugie naciśnięcie') : t('Wybierz akcję')}</h2>
            {!action && !second && hasLook && <button className="button quiet small" data-field="only-look" onClick={() => onListing(false)}>{t('Sam wygląd')}</button>}
          </div>
          {library}
        </div>
      </> : <div className="side-scroll" key={`${control}:${gesture}`}>
        {mode}{gestures}{parts}
        <div className={`does ${action ? '' : 'none'}`}>
          <i className="plate">{action ? <ActionIcon action={action} /> : <Plus size={20} />}</i>
          <span><b>{action ? actionTitle(action) : t('Brak akcji')}</b>{action && actionTitle(action) !== actionName(action.type) && <small>{actionName(action.type)}</small>}</span>
          <button className="button small" data-field="change-action" onClick={() => onListing(true)}>{action ? t('Zmień') : t('Wybierz')}</button>
        </div>
        {action && !(action.icon && action.name) && <p className="hint about">{aboutAction(action.type)}</p>}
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
        </div>
          {macroOpens && macroOpens !== pageId && <button className="button field-button" data-field="macro-page" onClick={() => onPage(macroOpens)}><FolderOpen size={18} />{t('Pokaż: {0}', pageRoute(profile, macroOpens))}</button>}</div>
        : action.type === 'timer' ? <TimerFields param={action.param} onChange={setParam} />
        : <ParamField key={`${control}:${gesture}:${second}`} action={action} profiles={others} onChange={setParam} notify={notify} />)}
      {action && !second && canStart(action.type) && <StartField key={`start:${control}:${gesture}`} value={action.start ?? ''} onChange={setStart} notify={notify} />}
      {action?.type === 'windows' && <WindowListFields notify={notify} />}
      {action && !second && <HeldField action={action} onChange={(next) => edit((current) => changeAction(current, () => next), {})} />}
      {action && <GameField action={action} onChange={(next) => edit((current) => changeAction(current, () => next), {})} />}
      {action && <RunningField action={action} onKey onScreen={!second && hasScreen(control)} onChange={(next) => edit((current) => changeAction(current, () => next), {})} />}
      {action && ACTIONS[action.type].kind === 'turn' && moduleOf(control) !== 'faders' && <div className="turn-options">
        {usual !== undefined && <div className="field" data-field="turn-step"><span>{t('Jeden krok obrotu')}</span><Segmented label="" value={action.step ?? usual} options={STEP_SIZES.map((step) => [step, `${step}%`])} onChange={(step) => edit((current) => changeAction(current, ({ step: _, ...rest }) => step === usual ? rest : { ...rest, step }), { group: `step:${control}:${gesture}` })} /></div>}
        {canSpeedUp(action.type) && <div className="setting"><span>{t('Szybki obrót działa mocniej')}</span><Switch label={t('Szybki obrót działa mocniej')} checked={action.fast === true} onChange={(on) => setTurning('fast', on)} /></div>}
        <div className="setting"><span>{t('Odwróć kierunek')}</span><Switch label={t('Odwróć kierunek')} checked={action.reverse === true} onChange={(on) => setTurning('reverse', on)} /></div>
      </div>}
        {isTimer(action) && <TimerHelp press={gesture !== 'double' && gesture !== 'hold'} restarts={gesture !== 'hold' && !bindings.hold && (gesture !== 'double' || !isTimer(bindings.press))} onPress={(reset) => displays.press(control, gesture, reset)} />}
        {action && isHeld(action) && <p className="hint">{action.type === 'mute' ? t('Mikrofon zmienia stan od razu po naciśnięciu i wraca po puszczeniu.') : t('Obraz okna jest na ekranie, dopóki trzymasz przycisk.')}{gesture === 'press' && (bindings.hold || bindings.double) && ` ${t('Dwuklik i przytrzymanie tego elementu wtedy nie działają.')}`}</p>}
        {(gesture === 'hold' || gesture === 'double') && action && <p className="hint">{t(gesture === 'hold' ? 'Czas przytrzymania zmienisz w Ustawieniach.' : 'Czas dwukliku zmienisz w Ustawieniach.')}</p>}
        {severalTurns && (changesTurn(bindings) ? <p className="hint">{t('To pokrętło ma kilka funkcji obrotu. Dial pokazuje, która właśnie działa.')}</p>
          : <div className="from-theme"><span>{t('Nic nie przełącza funkcji tego pokrętła.')}</span><button className="button small" data-field="use-next-turn" onClick={() => edit((current) => ({ ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], press: { type: 'nextTurn' } } } }), { message: t('Naciśnięcie przełącza teraz funkcje pokrętła') })}>{t('Przełączaj naciśnięciem')}</button></div>)}
        {isMenu && <p className="hint">{t('Obrót wybiera funkcję, naciśnięcie ją uruchamia. Przy regulacji, na przykład głośności, następne naciśnięcie wraca do wyboru.')}</p>}
        {problem && <p className="problem" role="status">{localize(problem)}</p>}
        {action && <div className="tools">
          {triable && <button className="button quiet small try-button" onClick={() => { tryAction(action).catch((error) => notify(errorText(error))); }}><Play size={16} />{t('Wypróbuj')}</button>}
          {!second && !first!.second && canAlternate(first!.type) && !isHeld(first) && <button className="button quiet small" data-field="second" title={t('Co drugie naciśnięcie zrobi coś innego')} onClick={() => onSecond(true)}><Repeat2 size={16} />{t('Druga akcja')}</button>}
          <span className="spacer" />
          {index > 0 && <button className="icon-button" title={t('Przesuń wyżej')} aria-label={t('Przesuń wyżej')} onClick={() => move(gesture as MenuSlot, -1)}><ChevronUp size={18} /></button>}
          {index >= 0 && index < functions.length - 1 && <button className="icon-button" title={t('Przesuń niżej')} aria-label={t('Przesuń niżej')} onClick={() => move(gesture as MenuSlot, 1)}><ChevronDown size={18} /></button>}
          {!second && <button className="icon-button danger" title={t('Usuń akcję')} aria-label={t('Usuń akcję')} onClick={() => remove(gesture)}><Trash2 size={18} /></button>}
        </div>}
        {turns && <><div className="field" data-field="side"><span>{t('Strona klawisza')}</span><Segmented label="" value={onBack ? 'back' : 'front'} options={[['front', t('Przód')], ['back', t('Tył')]]} onChange={(side) => setBackOf(side === 'back' ? control : undefined)} /></div>
          {onBack && <p className="hint">{t('Ustaw niżej, co przycisk pokaże po odwróceniu: obrazek, tekst, zegar albo wskaźnik. Podczas edycji moduł też pokazuje tył.')}</p>}</>}
        {hasLook && <Appearance key={onBack ? 'back' : 'front'} {...{ control, gesture, profile: seen, names, displays, state, edit: onBack ? (change, options) => editLook((current) => changeBack(current, control, change), options) : editLook, several, theme, notify, onNewTheme, onCopyLook }} onTheme={() => onTheme()} shared={!isMenu && !onDial} />}
        {control in LIGHTS && !hasScreen(control) && <section className="part"><h2>{t('Światło')}</h2>
          <div className="from-theme"><span>{t('Z motywu')} <b>{themeName(theme)}</b></span><button className="button small" data-field="theme-light" onClick={() => onTheme(control)}>{t('Zmień')}</button></div></section>}
      </div>}
    </aside>
  );
}
