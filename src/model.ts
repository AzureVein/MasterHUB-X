import { CLOCK_STYLES, METRICS, isMetric } from './widgets.ts';
import type { Action, ActionType, DeviceStatus, Gesture, HardwareEventPayload, KeyLook, ModuleId } from './types.ts';

export const MODULE_LABELS: Record<ModuleId, string> = {
  dial: 'IPS Dial', knobs: '3 Knobs', keys: '15 IPS Buttons', faders: '5 Faders', roller: 'Dual Roller',
};
export const DEFAULT_ORDER: ModuleId[] = ['dial', 'knobs', 'keys', 'faders', 'roller'];

/** `press` actions fire once, `turn` actions follow a continuous movement. */
export type ActionKind = 'press' | 'turn';
export const CATEGORIES = ['Wszystkie', 'Wskaźniki', 'Programy', 'System', 'Multimedia', 'Streaming'] as const;

export interface ActionDefinition {
  name: string;
  kind: ActionKind;
  category?: string;
  /** Default caption on a key. */
  short?: string;
  /** Can be assigned, but does nothing yet. The engine knows this as well (`plan` in crates/action-engine). */
  soon?: boolean;
  /** Draws its own screen, so it belongs only where the screen shows it. */
  display?: boolean;
  param?: { label: string; placeholder?: string; options?: string[]; initial?: string };
}

export const ACTIONS: Record<ActionType, ActionDefinition> = {
  app: { name: 'Uruchom program', kind: 'press', category: 'Programy', short: 'Program', param: { label: 'Program', placeholder: 'np. C:\\Program Files\\OBS\\obs64.exe' } },
  keys: { name: 'Skrót klawiszowy', kind: 'press', category: 'System', short: 'Skrót', param: { label: 'Skrót', placeholder: 'np. Ctrl + Z' } },
  macro: { name: 'Makro', soon: true, kind: 'press', category: 'System', short: 'Makro', param: { label: 'Nazwa makra', placeholder: 'np. Eksport filmu' } },
  folder: { name: 'Folder na komputerze', kind: 'press', category: 'Programy', short: 'Folder', param: { label: 'Folder', placeholder: 'np. D:\\Materiały' } },
  web: { name: 'Strona internetowa', kind: 'press', category: 'Programy', short: 'WWW', param: { label: 'Adres', placeholder: 'np. https://youtube.com' } },
  script: { name: 'Uruchom skrypt', kind: 'press', category: 'System', short: 'Skrypt', param: { label: 'Plik', placeholder: 'np. C:\\Skrypty\\kopia.ps1' } },
  play: { name: 'Odtwarzaj / pauza', kind: 'press', category: 'Multimedia', short: 'Play' },
  next: { name: 'Następny utwór', kind: 'press', category: 'Multimedia', short: 'Dalej' },
  mute: { name: 'Wycisz mikrofon', kind: 'press', category: 'Multimedia', short: 'Mikrofon' },
  record: { name: 'Nagraj w OBS', soon: true, kind: 'press', category: 'Streaming', short: 'REC' },
  scene: { name: 'Scena w OBS', soon: true, kind: 'press', category: 'Streaming', short: 'Scena', param: { label: 'Nazwa sceny', placeholder: 'np. Kamera' } },
  profile: { name: 'Zmień profil', kind: 'press', category: 'System', short: 'Profil', param: { label: 'Profil' } },
  keyFolder: { name: 'Folder przycisków', kind: 'press', category: 'System', short: 'Folder', param: { label: 'Nazwa folderu' } },
  page: { name: 'Strona przycisków', kind: 'press', category: 'System', short: 'Strona', param: { label: 'Strona' } },
  gauge: { name: 'Wskaźnik komputera', display: true, kind: 'press', category: 'Wskaźniki', short: 'Wskaźnik', param: { label: 'Co pokazywać', initial: 'cpu' } },
  clock: { name: 'Zegar', display: true, kind: 'press', category: 'Wskaźniki', param: { label: 'Wygląd', options: CLOCK_STYLES } },
  timer: { name: 'Minutnik', display: true, kind: 'press', category: 'Wskaźniki', param: { label: 'Liczba minut', initial: '5' } },
  stopwatch: { name: 'Stoper', display: true, kind: 'press', category: 'Wskaźniki' },
  volume: { name: 'Głośność', kind: 'turn', param: { label: 'Co regulować', options: ['Cały system', 'Aktywny program'] } },
  appVolume: { name: 'Głośność programu', kind: 'turn', param: { label: 'Program' } },
  microphone: { name: 'Poziom mikrofonu', kind: 'turn' },
  brightness: { name: 'Jasność ekranu', soon: true, kind: 'turn' },
  scroll: { name: 'Przewijanie', kind: 'turn' },
  zoom: { name: 'Powiększenie', kind: 'turn' },
  timeline: { name: 'Oś czasu', kind: 'turn' },
};
export const ACTION_TYPES = Object.keys(ACTIONS) as ActionType[];

export const KEY_COLORS: [string, string][] = [
  ['#f1eff7', 'Biały'], ['#a98bff', 'Fioletowy'], ['#5fb4ff', 'Niebieski'], ['#5fc78e', 'Zielony'], ['#f5b556', 'Żółty'], ['#f4525a', 'Czerwony'],
];
export const RECORD_COLOR = '#f4525a';

export const kindOf = (gesture: Gesture): ActionKind => gesture === 'turn' ? 'turn' : 'press';

export function moduleOf(control: string): ModuleId {
  if (control === 'dial') return 'dial';
  if (control.startsWith('knob-')) return 'knobs';
  if (control.startsWith('fader-')) return 'faders';
  if (control.startsWith('roller-')) return 'roller';
  return 'keys';
}

export function controlName(control: string): string {
  const index = control.split('-')[1];
  switch (moduleOf(control)) {
    case 'dial': return 'Dial';
    case 'knobs': return `Pokrętło ${index}`;
    case 'faders': return `Fader ${index}`;
    case 'roller': return index === '1' ? 'Lewa rolka' : 'Prawa rolka';
    default: return `Przycisk ${index}`;
  }
}

export function gesturesOf(control: string): [Gesture, string][] {
  switch (moduleOf(control)) {
    case 'keys': return [['press', 'Naciśnięcie'], ['double', 'Dwuklik'], ['hold', 'Przytrzymanie']];
    case 'faders': return [['turn', 'Przesunięcie']];
    case 'roller': return [['turn', 'Obrót']];
    default: return [['turn', 'Obrót'], ['press', 'Naciśnięcie']];
  }
}

/** Only the action of a press is shown on the screen of a key. Knobs have no screen. */
export const hasDisplay = (control: string, gesture: Gesture) => ['keys', 'dial'].includes(moduleOf(control)) && gesture !== 'double' && gesture !== 'hold';

/** The gesture a dropped or clicked action goes to, or undefined when it does not fit. */
export function gestureFor(control: string, type: ActionType, preferred?: Gesture): Gesture | undefined {
  const { kind, display } = ACTIONS[type];
  const fitting = gesturesOf(control).map(([gesture]) => gesture).filter((gesture) => kindOf(gesture) === kind && (!display || hasDisplay(control, gesture)));
  return preferred && fitting.includes(preferred) ? preferred : fitting[0];
}

/** Shown on the dial while it has no action and no picture of its own. */
export const DIAL_IDLE_IMAGE = '/dial-idle.jpg';

/** Names of profiles and pages. */
export type NameLookup = (type: 'profile' | 'page', id: string) => string | undefined;

/** `spotify.exe` or a full path as `Spotify`. */
export function programName(file: string): string {
  const name = file.replaceAll('"', '').split(/[\\/]/).pop()!.replace(/\.exe$/i, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function paramText(action: Action, names: NameLookup): string | undefined {
  if (!action.param) return undefined;
  if (action.type === 'gauge') return isMetric(action.param) ? METRICS[action.param][0] : undefined;
  if (action.type === 'profile' || action.type === 'page' || action.type === 'keyFolder') return names(action.type === 'profile' ? 'profile' : 'page', action.param);
  return action.type === 'appVolume' ? programName(action.param) : action.param;
}

export const keyColor = (action?: Action, look?: KeyLook): string => look?.color ?? (action?.type === 'record' ? RECORD_COLOR : KEY_COLORS[0][0]);

/** Caption shown on a key when the user has not typed one. */
export function defaultCaption(action: Action, names: NameLookup): string {
  const param = action.param?.trim();
  const short = ACTIONS[action.type].short ?? ACTIONS[action.type].name;
  if (action.type === 'profile' || action.type === 'page' || action.type === 'keyFolder') return (param && names(action.type === 'profile' ? 'profile' : 'page', param)) || short;
  if (!param) return short;
  if (action.type === 'app') return (/^"([^"]*)"/.exec(param)?.[1] ?? param).split(/[\\/]/).pop()!.replace(/\.(exe|lnk)$/i, '') || short;
  if (action.type === 'scene') return param;
  return short;
}

export const INITIAL_STATUSES: DeviceStatus[] = [
  { id: 'base', label: 'Base 4×6', productId: 0x01F6, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'dial', label: 'IPS Dial', productId: 0x0206, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'knobs', label: '3 Knobs', productId: 0x0202, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'keys', label: '15 IPS Buttons', productId: 0x01FE, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'faders', label: '5 Faders', productId: 0x0200, connected: false, supported: true, detail: 'Nie połączono' },
  { id: 'roller', label: 'Dual Roller', productId: 0x0204, connected: false, supported: true, detail: 'Nie połączono' },
];

export function deviceStateLabel(device: DeviceStatus): string {
  if (device.state === 'error') return 'Wymaga uwagi';
  if (device.state === 'initializing') return 'Uruchamianie…';
  return device.connected ? 'Połączony' : 'Odłączony';
}

export function describeEvent(event: HardwareEventPayload): string {
  const index = event.controlIndex ?? '';
  const turned = event.direction === 'clockwise' ? 'obrót w prawo' : event.direction === 'counterClockwise' ? 'obrót w lewo' : `obrót, kierunek ${event.rawDirection ?? '?'}`;
  switch (event.eventType) {
    case 'buttonPressed': return `${event.controlType === 'knobButton' ? 'Pokrętło' : 'Przycisk'} ${index}: naciśnięcie`;
    case 'buttonReleased': return `${event.controlType === 'knobButton' ? 'Pokrętło' : 'Przycisk'} ${index}: zwolnienie`;
    case 'faderValueChanged': return `Fader ${index}: ${event.value ?? 0}%`;
    case 'knobRotated': return `Pokrętło ${index}: ${turned}`;
    case 'rollerRotated': return `${controlName(`roller-${index}`)}: ${event.direction === 'up' ? 'w górę' : 'w dół'}`;
    case 'dialRotated': return `Dial: ${turned}`;
    case 'dialButtonPressed': return 'Dial: naciśnięcie';
    case 'dialButtonReleased': return 'Dial: zwolnienie';
    default: return `${event.deviceId}: ${event.eventType}`;
  }
}
