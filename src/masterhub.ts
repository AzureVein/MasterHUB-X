import { t } from './i18n.ts';
import { LONGEST_TIMER, timerParam } from './widgets.ts';
import { MUTE_SWITCH } from './obs.ts';
import { EFFECT, LIGHT_IDS } from './light.ts';
import { ROOT_PAGE, newFolder } from './keyPages.ts';
import { STEP_ACTIONS, STEP_LIMIT, newMacro } from './macros.ts';
import type { Action, ActionType, Bindings, KeyLook, KeyPage, Light, Macro, MacroStep, Profile } from './types.ts';

/** `open_profiles_file` in src-tauri wraps the contents of a `.mhz` file in this format. */
export const MASTERHUB_FORMAT = 'masterhub-original';

/** An assignment of the original program that needs the attention of the user. */
export interface Leftover { control: string; page?: string; action: string; reason: string }
export interface Converted { profile: Profile; macros: Macro[]; leftovers: Leftover[] }

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => value && typeof value === 'object' && !Array.isArray(value) ? value as Raw : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const KEY_COUNT = 15;
/** The original waits this long between the actions of one key. */
const STEP_PAUSE = 280;
/** A darker light would look broken. */
const LOWEST_BRIGHTNESS = 5;
const USUAL_BRIGHTNESS = 50;

/** Names from the original program that differ from ours. */
const KEY_NAMES: Record<string, string> = {
  control: 'Ctrl', leftcontrol: 'Ctrl', rightcontrol: 'Ctrl', ctrl: 'Ctrl', shift: 'Shift', leftshift: 'Shift', rightshift: 'Shift', alt: 'Alt', leftalt: 'Alt', rightalt: 'Alt',
  meta: 'Win', win: 'Win', leftsuper: 'Win', rightsuper: 'Win', add: 'Plus', equal: 'Plus', '=': 'Plus', '+': 'Plus', plus: 'Plus', subtract: 'Minus', minus: 'Minus', '-': 'Minus', _: 'Minus',
  left: 'Lewo', arrowleft: 'Lewo', right: 'Prawo', arrowright: 'Prawo', up: 'Góra', arrowup: 'Góra', down: 'Dół', arrowdown: 'Dół',
  space: 'Spacja', '': 'Spacja', escape: 'Esc', esc: 'Esc', enter: 'Enter', return: 'Enter', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
  pageup: 'PageUp', 'page up': 'PageUp', pagedown: 'PageDown', 'page down': 'PageDown', print: 'PrintScreen', printscreen: 'PrintScreen',
  comma: ',', period: '.', slash: '/', semicolon: ';', quote: "'", backslash: '\\', leftbracket: '[', rightbracket: ']', grave: '`',
  '<': ',', '>': '.', '?': '/', ':': ';', '"': "'", '|': '\\', '{': '[', '}': ']', '~': '`',
};
const MODIFIERS = ['Ctrl', 'Shift', 'Alt', 'Win'];

/** Our text of a shortcut, or null when it is empty or has a key that we do not know. */
function shortcut(keys: unknown): string | null {
  const names = list(keys).map((key) => {
    const name = typeof key === 'string' ? key.trim() : '';
    const known = (Object.hasOwn(KEY_NAMES, name.toLowerCase()) ? KEY_NAMES[name.toLowerCase()] : undefined) ?? /^(?:key|digit|num)?([a-z0-9])$/i.exec(name)?.[1].toUpperCase() ?? /^f(?:[1-9]|1\d|2[0-4])$/i.exec(name)?.[0].toUpperCase()
      ?? (/^[[\];',./\\`]$/.test(name) ? name : undefined);
    return typeof key === 'string' ? known : undefined;
  });
  if (!names.length || names.some((name) => !name)) return null;
  const all = [...new Set(names as string[])];
  const plain = all.filter((name) => !MODIFIERS.includes(name));
  return plain.length > 1 ? null : [...MODIFIERS.filter((name) => all.includes(name)), ...plain].join(' + ');
}

const OBS = /^(keypad-|record-|replay-|obs-|scene|studio-mode|transition|virtual-camera|stream$|source-|media-source|filter|audio-mixer|screenshot)/;
const TWITCH = /^(chat-message|clear-chat|followers-chat|sub-chat|emote-chat|slow-chat|shield-mode|play-ad|stream-game-title|create-stream-marker|create-clip|open-last-clip)/;
function serviceOf(name: string): string | undefined {
  if (name.startsWith('streamlabs-')) return 'Streamlabs';
  if (name.startsWith('discord-')) return 'Discord';
  if (name.startsWith('ctrl-')) return 'MasterCTRL';
  return OBS.test(name) ? 'OBS' : TWITCH.test(name) ? 'Twitch' : undefined;
}
/** The file has only the inner names of the actions. */
const NAMES: Record<string, string> = {
  'hot-key': 'Skrót klawiszowy', 'app-files': 'Uruchom program', 'web-url': 'Strona internetowa', 'play-pause': 'Odtwórz dźwięk', profile: 'Zmiana profilu',
  timer: 'Minutnik', macro: 'Makro', 'multi-tasking': 'Kilka akcji naraz', 'volume-control': 'Głośność', text: 'Wpisywanie tekstu', brightness: 'Jasność modułów',
  'lighting-effect': 'Efekt podświetlenia', 'undo-redo': 'Cofanie i ponawianie', 'switch-desktop': 'Zmiana pulpitu', 'media-track-control': 'Zmiana utworu',
  'zoom-in-out': 'Powiększenie', 'mh-zoom-in-out': 'Powiększenie', 'scroll-up-down': 'Przewijanie', stream: 'Stream', 'virtual-camera': 'Wirtualna kamera',
  'replay-buffer': 'Bufor powtórek', scenes: 'Scena', 'scene-collection': 'Kolekcja scen', 'source-visibility': 'Widoczność źródła', 'obs-profile': 'Profil OBS',
  'audio-mixer': 'Mikser dźwięku', 'media-source': 'Źródło mediów', 'studio-mode': 'Tryb studyjny', transition: 'Przemiana', 'scene-transition': 'Przejście sceny',
  filter: 'Filtr', screenshot: 'Zrzut ekranu OBS', 'chat-message': 'Wiadomość na czacie', 'clear-chat': 'Wyczyść czat', 'followers-chat': 'Czat obserwujących',
  'sub-chat': 'Czat subskrybentów', 'emote-chat': 'Czat emotek', 'slow-chat': 'Wolny czat', 'shield-mode': 'Tryb tarczy', 'play-ad': 'Odtwórz reklamę',
  'stream-game-title': 'Tytuł strumienia i gry', 'create-stream-marker': 'Utwórz znacznik strumienia', 'create-clip': 'Utwórz klip',
  'open-last-clip': 'Otwórz ostatni klip',
};
/** One that is not listed is shown as it is, `record-start` as `Record start`. */
const readable = (name: string) => Object.hasOwn(NAMES, name) ? t(NAMES[name]) : (name.charAt(0).toUpperCase() + name.slice(1)).replaceAll('-', ' ');

/** The action, and what the user has to know or do about it. */
interface Result { action?: Action; note?: string }
const plain = (type: ActionType, param?: string): Result => ({ action: { type, ...(param ? { param } : {}) } });
function missing(name: string): Result {
  const service = serviceOf(name);
  return { note: service ? t('wymaga połączenia z {0}, którego jeszcze nie ma', service) : t('tej akcji jeszcze nie ma w MasterHUB X') };
}
const noKeys = (): Result => ({ note: t('w oryginale nie było ustawionych klawiszy albo są nieobsługiwane') });

/** The file has only the number of the source. */
const sourceAgain = () => t('wybierz źródło jeszcze raz, bo plik zna tylko jego numer');
const NAMED_IN_OBS: Record<string, ActionType> = { 'scene-transition': 'obsTransition', 'scene-collection': 'obsCollection', 'obs-profile': 'obsProfile', 'media-source': 'obsMedia', filter: 'obsFilter' };
/** Actions of OBS that work here as well. */
function obsAction(item: Raw, name: string): Result | undefined {
  switch (name) {
    case 'record-start-stop': return plain('record', 'Przełącz');
    case 'record-continue-pause': return plain('recordPause');
    case 'stream': return plain('stream', 'Przełącz');
    case 'virtual-camera': return plain('virtualCamera', 'Przełącz');
    case 'scenes': return text(item.selectSceneId) ? plain('scene', text(item.selectSceneId)) : { action: { type: 'scene' }, note: t('w oryginale nie była wybrana scena') };
    case 'source-visibility': return { action: { type: 'sourceVisibility' }, note: sourceAgain() };
    case 'replay-buffer': return plain('replayBuffer', 'Przełącz');
    case 'studio-mode': return plain('obsStudio', 'Przełącz');
    case 'screenshot': return plain('obsScreenshot');
    case 'transition': return plain('obsTransition');
    case 'scene-transition': case 'scene-collection': case 'obs-profile': case 'media-source': case 'filter': return { action: { type: NAMED_IN_OBS[name] }, note: t('wybierz nazwę jeszcze raz, bo plik jej nie zapamiętał') };
    case 'audio-mixer': return item.TypeID === 'Mute' ? { action: { type: 'obsMute', param: `\n${MUTE_SWITCH[Number(item.MuteMode) - 1] ?? MUTE_SWITCH[0]}` }, note: sourceAgain() }
      : { note: t('na przycisku można wyciszyć źródło, a głośność ustawia pokrętło, fader albo makro') };
  }
}

/** Actions with two directions. The original keeps the chosen one as a number. */
const PAIRS: Record<string, { press: Result[]; turn: ActionType }> = {
  'undo-redo': { press: [plain('undo'), plain('redo')], turn: 'turnUndo' },
  'switch-desktop': { press: [plain('desktop', 'Następny'), plain('desktop', 'Poprzedni')], turn: 'turnDesktop' },
  'media-track-control': { press: [plain('play'), plain('play'), plain('previous'), plain('next'), plain('play'), plain('stop')], turn: 'turnTrack' },
  'zoom-in-out': { press: [plain('zoomIn'), plain('zoomOut')], turn: 'zoom' },
  'mh-zoom-in-out': { press: [plain('zoomIn'), plain('zoomOut')], turn: 'zoom' },
  'scroll-up-down': { press: [plain('scrollUp'), plain('scrollDown')], turn: 'scroll' },
};

/** `sides` are the settings for turning left and right. A fader has none. */
function turnAction(name: string, item: Raw, sides?: [unknown, unknown]): Result {
  if (name === 'volume-control') {
    // A process number means nothing after the program is started again.
    return Number(item.volumeControlProcessId) > 0 ? { action: { type: 'appVolume' }, note: t('wybierz program jeszcze raz, bo plik go nie zapamiętał') } : plain('volume', 'Cały system');
  }
  if (name === 'audio-mixer') return { action: { type: 'obsVolume' }, note: sourceAgain() };
  if (Object.hasOwn(PAIRS, name)) return plain(PAIRS[name].turn);
  if (!sides || serviceOf(name)) return missing(name);
  const keys = sides.map((side) => list(record(record(side).hotkey).key));
  if (name !== 'hot-key' && !keys.some((side) => side.length)) return missing(name);
  const [left, right] = keys.map((side) => side.length ? shortcut(side) : '');
  return (left || right) && left !== null && right !== null ? plain('turnKeys', `${left} | ${right}`) : noKeys();
}

const IMAGE_TYPES: [string, string][] = [['/9j/', 'jpeg'], ['iVBOR', 'png'], ['UklGR', 'webp'], ['R0lGO', 'gif']];
function pictureUrl(base64: string): string | undefined {
  const type = IMAGE_TYPES.find(([start]) => base64.startsWith(start))?.[1];
  return type && `data:image/${type};base64,${base64}`;
}
/** Pictures are also kept as lists of bytes. */
function bufferUrl(buffer: unknown): string | undefined {
  const bytes = list(record(buffer).data);
  if (!bytes.length || !bytes.every((byte) => Number.isInteger(byte))) return undefined;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode((byte as number) & 255);
  return pictureUrl(btoa(binary));
}

const DIAL_GAUGES = { 'CPU Usage': 'cpu', 'GPU Usage': 'gpu', 'CPU Temperature': 'cpuTemp', 'GPU Temperature': 'gpuTemp' } as const;

/** The file remembers modules that are no longer used, so the one with most assignments wins. */
function busiest(modules: unknown, count: (module: unknown) => number): unknown {
  return Object.values(record(modules)).map((module) => ({ module, uses: count(module) })).sort((a, b) => b.uses - a.uses)[0]?.module;
}
const uses = (item: unknown) => text(record(item).btnFunc) ? 1 : 0;
const total = (items: unknown[]) => items.reduce<number>((sum, item) => sum + uses(item), 0);

function readLights(raw: Raw): Record<string, Light> {
  const effects = record(raw.deviceLightingEffect);
  const devices = record(raw.devices);
  const light = (value: unknown): Light | null => {
    const { effect, color, brightness } = record(value);
    if (effect === undefined || effect === '' || typeof color !== 'string') return null;
    const percent = Number(brightness);
    return { effect: Number(effect), color, color2: '#ff40a0', reverse: false, brightness: percent >= LOWEST_BRIGHTNESS && percent <= 100 ? percent : USUAL_BRIGHTNESS, speed: 50 };
  };
  const own = (kind: string) => {
    const all = record(effects[kind]);
    const serials = list(devices[kind]).map((device) => text(record(device).serialNumber));
    return light(all[serials.find((serial) => all[serial]) ?? '']);
  };
  const whole = effects.currentLightingEffectDevice === 'whole' ? light(effects.wholeDevice) : null;
  const lights: Record<string, Light> = {};
  for (const id of LIGHT_IDS) {
    const found = whole ?? own(id === 'base' ? 'basex64' : id.startsWith('knob-') ? 'm003' : 'slider');
    // The next reading of the profile checks the rest.
    if (found && found.effect !== EFFECT.position && found.effect !== EFFECT.level) lights[id] = found;
  }
  return lights;
}

/** Turns one exported profile of the original MasterHUB into ours. Whatever does not fit is listed, never dropped in silence. */
export function convertMasterHub(source: unknown, empty: Profile): Converted | null {
  const raw = record(source);
  if (!('keypad' in raw) && !('knobsList' in raw) && !('sliders5List' in raw)) return null;
  const profile: Profile = { ...empty, name: text(raw.profileName) || 'MasterHUB', theme: '', lights: readLights(raw) };
  const macros: Macro[] = [];
  const leftovers: Leftover[] = [];

  const assign = (bindings: Record<string, Bindings>, control: string, gesture: 'press' | 'turn', name: string, { action, note }: Result, page?: string) => {
    if (action) bindings[control] = { ...bindings[control], [gesture]: action };
    if (note) leftovers.push({ control, ...(page ? { page } : {}), action: readable(name), reason: note });
  };
  const addMacro = (steps: MacroStep[], name: string): Result => {
    if (!steps.length) return missing(name);
    const macro = { ...newMacro(`macro-mh-${macros.length + 1}`, `${profile.name}: ${t('makro {0}', macros.length + 1)}`), onError: 'continue' as const, steps: steps.slice(0, STEP_LIMIT) };
    macros.push(macro);
    return plain('macro', macro.id);
  };

  const pressAction = (item: Raw, name: string): Result => {
    const option = Number(item.dropdownOption) || 0;
    if (Object.hasOwn(PAIRS, name)) return PAIRS[name].press[option] ?? missing(name);
    const own = obsAction(item, name);
    if (own) return own;
    const path = text(item.appFilePath);
    switch (name) {
      case 'app-files':
        if (!path) return { note: t('w oryginale nie był wybrany żaden plik') };
        return item.actionAppMode === 'Close' ? { note: t('zamykania programu jeszcze nie ma w MasterHUB X') } : plain('app', path);
      case 'web-url': return text(item.url) ? plain('web', text(item.url)) : { note: t('w oryginale nie było adresu') };
      case 'play-pause': return path ? plain('sound', path) : { note: t('w oryginale nie był wybrany żaden plik') };
      case 'screen-capture': return plain('screenshot', 'Wybrany fragment');
      case 'next-page': return plain('page', 'next');
      case 'previous-page': return plain('page', 'previous');
      case 'profile': return { action: { type: 'profile' }, note: t('wybierz profil jeszcze raz') };
      case 'timer': {
        const seconds = Number(item.countDownSecondDuration) || 60;
        return plain('timer', timerParam(Math.min(LONGEST_TIMER, Math.max(1, Math.round(seconds)))));
      }
      case 'macro': {
        const keys = text(item.macro).split(',').filter((part) => part.trim()).map((part) => shortcut(part.split('+')));
        return keys.length && keys.every((key) => key !== null) ? addMacro(keys.map((param) => ({ action: { type: 'keys', param: param! } })), name) : noKeys();
      }
      case 'multi-tasking': {
        const steps = list(item.actionList).map(record).map((step) => pressAction(step, text(step.btnFunc)));
        const kept = steps.flatMap(({ action }) => action && STEP_ACTIONS.includes(action.type) ? [action] : []);
        const result = addMacro(kept.flatMap((action, index) => [...(index ? [{ wait: STEP_PAUSE }] : []), { action }]), name);
        return result.action && kept.length < steps.length ? { ...result, note: t('pominięto kroki, których nie da się przenieść: {0}', steps.length - kept.length) } : result;
      }
    }
    if (item.hotKeySettingMode === 'macro' && list(record(item.hotkeyMacro).keys).length) return { note: t('nagraj to makro jeszcze raz w Automatyzacjach') };
    const keys = list(record(item.hotkey).key);
    if (serviceOf(name) || (name !== 'hot-key' && !keys.length)) return missing(name);
    // Photoshop, Illustrator and Premiere actions are plain shortcuts.
    const param = shortcut(keys);
    return param ? plain('keys', param) : noKeys();
  };

  /** Fills one set of keys, and the folders that it opens. `keys` of a folder starts with the way back. */
  const readKeys = (keys: unknown[], target: Pick<KeyPage, 'bindings' | 'looks'>, id: string, page?: string) => {
    for (const [index, item] of keys.slice(0, KEY_COUNT).map(record).entries()) {
      const isBack = index === 0 && profile.pages.some((folder) => folder.id === id && folder.parent !== undefined);
      if (isBack) continue;
      const control = `button-${index + 1}`;
      const name = text(item.btnFunc);
      const title = text(item.title);
      const image = pictureUrl(text(item.imageIcon)) ?? bufferUrl(item.bigImageBuffer);
      if (name === 'new-folder') {
        const folder = newFolder(`page-mh-${profile.pages.length + 1}`, title || 'Folder', id);
        profile.pages.push(folder);
        assign(target.bindings, control, 'press', name, plain('keyFolder', folder.id));
        readKeys(list(item.folder), folder, folder.id, folder.name);
      } else if (name) assign(target.bindings, control, 'press', name, pressAction(item, name), page);
      // The title is already a part of the picture. Without a function the original shows neither.
      const look: KeyLook = image ? { image } : name && item.enableTitle === true && title ? { label: title } : {};
      if (Object.keys(look).length) target.looks[control] = look;
    }
  };
  const keypad = list(busiest(raw.keypad, (pages) => total(list(pages).flatMap(list))));
  keypad.map(list).forEach((keys, index) => {
    if (index === 0) { readKeys(keys, profile, ROOT_PAGE); return; }
    const page: KeyPage = { id: `page-mh-${profile.pages.length + 1}`, name: t('Strona {0}', index + 1), bindings: {}, looks: {} };
    profile.pages.push(page);
    readKeys(keys, page, page.id, page.name);
  });

  /** Several functions can be switched in the original. The one in use is moved. */
  const readTurn = (control: string, holder: Raw, sides: [string, string]) => {
    const functions = list(holder.functionList).map(record);
    const item = functions[Number(holder.functionIndex) || 0] ?? holder;
    const name = text(item.btnFunc);
    if (!name) return;
    assign(profile.bindings, control, 'turn', name, turnAction(name, item, [item[sides[0]], item[sides[1]]]));
    for (const other of functions) if (other !== item && text(other.btnFunc)) assign(profile.bindings, control, 'turn', text(other.btnFunc), { note: t('ten element ma tu jedną funkcję obrotu, przeniesiono tę, która była włączona') });
  };
  const knobs = record(busiest(raw.knobsList, (module) => total(Object.values(record(module)))));
  // The order of the encoders in the reports of the module: lower left, lower right, top.
  for (const [part, control] of [['rotateB', 'knob-2'], ['rotateR', 'knob-3'], ['rotateG', 'knob-1']]) readTurn(control, record(knobs[part]), ['left', 'right']);
  const rollers = record(busiest(raw.rollerBlock, (module) => total([record(module).left, record(module).right])));
  for (const [part, control] of [['left', 'roller-1'], ['right', 'roller-2']]) readTurn(control, record(rollers[part]), ['down', 'up']);
  const faders = record(busiest(raw.sliders5List, (module) => total(Object.values(record(module)))));
  for (let index = 0; index < 5; index += 1) {
    const item = record(faders[index]);
    const name = text(item.btnFunc);
    if (name) assign(profile.bindings, `fader-${index + 1}`, 'turn', name, turnAction(name, item));
  }

  const dial = record(busiest(raw.dialEncoder, (module) => uses(module) + (text(record(module).imageName) ? 1 : 0)));
  readTurn('dial', dial, ['left', 'right']);
  const mode = text(dial.lcdDisplayMode);
  if (Object.hasOwn(DIAL_GAUGES, mode)) profile.looks.dial = { show: { type: 'gauge', metric: DIAL_GAUGES[mode as keyof typeof DIAL_GAUGES] } };
  else if (text(dial.imageName) || text(dial.filepath)) {
    const image = bufferUrl(dial.imageBuffer);
    if (image) profile.looks.dial = { image };
  }
  return { profile, macros, leftovers };
}
