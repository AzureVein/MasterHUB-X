import { locale, t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action, ActionType, LookCondition, Macro, Profile, Rule } from './types.ts';
import type { Widget } from './widgets.ts';

/** The same as `Phase` in crates/home-assistant. */
export type HomePhase = 'off' | 'waiting' | 'connected' | 'needsToken' | 'wrongToken' | 'unsupported' | 'certificate';
export interface HomeDevice { state: string; name: string; unit?: string; /** What a sensor measures or guards. */ class?: string; /** Percent. */ level?: number }
export interface HomeEntity { id: string; name: string }
export interface HomeState {
  phase: HomePhase;
  /** Only the devices that the actions use, by their ids. */
  devices: Record<string, HomeDevice>;
  /** Everything that can be chosen. */
  entities: HomeEntity[];
}
export const NO_HOME: HomeState = { phase: 'off', devices: {}, entities: [] };

/** Settings of an action in lines: the entity and what to do with it, or the name of a service and its data. */
export const homeParts = (param = '') => { const [first = '', ...rest] = param.split('\n'); return [first, rest.join('\n')]; };
/** Texts are compared by `switch` in crates/action-engine. */
export const HOME_SWITCH = ['Przełącz', 'Włącz', 'Wyłącz'];

export const domainOf = (entity: string) => entity.split('.')[0];
export const isEntity = (text: string) => /^[a-z0-9_]+\.[a-z0-9_]+$/.test(text);

/** What each action can control. Without a list it is anything. */
export const HOME_DOMAINS: Partial<Record<ActionType, string[]>> = {
  haSwitch: ['light', 'switch', 'input_boolean', 'fan', 'cover', 'valve', 'media_player', 'climate', 'humidifier', 'siren', 'remote', 'group'],
  haRun: ['scene', 'script', 'automation', 'button', 'input_button'],
  haLevel: ['light', 'media_player', 'cover', 'valve', 'fan'],
};
const DOMAIN_NAMES: Record<string, string> = {
  light: 'Światła', switch: 'Gniazdka i przełączniki', input_boolean: 'Przełączniki pomocnicze', fan: 'Wentylatory', cover: 'Rolety i bramy', valve: 'Zawory', media_player: 'Odtwarzacze', climate: 'Ogrzewanie i klimatyzacja',
  humidifier: 'Nawilżacze', siren: 'Syreny', remote: 'Piloty', group: 'Grupy', scene: 'Sceny', script: 'Skrypty', automation: 'Automatyzacje', button: 'Przyciski', input_button: 'Przyciski pomocnicze',
  sensor: 'Czujniki', binary_sensor: 'Czujniki dwustanowe', person: 'Osoby', weather: 'Pogoda', lock: 'Zamki',
};
/** Entities that fit the action, in groups. The most useful groups are first. */
export function homeGroups(entities: HomeEntity[], type: ActionType, search: string): { title: string; items: HomeEntity[] }[] {
  const wanted = search.trim().toLowerCase();
  const allowed = HOME_DOMAINS[type];
  const known = allowed ?? ['sensor', 'binary_sensor', 'light', 'switch', 'climate', 'cover', 'lock', 'person', 'weather', 'media_player'];
  const fitting = entities.filter(({ id, name }) => (!allowed || allowed.includes(domainOf(id))) && `${name} ${id}`.toLowerCase().includes(wanted));
  const groups = known.map((domain) => ({ title: t(DOMAIN_NAMES[domain]), items: fitting.filter(({ id }) => domainOf(id) === domain) }));
  return [...groups, { title: t('Pozostałe'), items: fitting.filter(({ id }) => !known.includes(domainOf(id))) }].filter(({ items }) => items.length);
}

const HOME_ACTIONS: ActionType[] = ['haSwitch', 'haRun', 'haShow', 'haLevel'];
/** Everything that the actions use, so that a state is known before its page is opened. */
export function usedEntities(profiles: Profile[], macros: Macro[], rules: Rule[]): string[] {
  const used = new Set<string>();
  const add = (action?: Action) => { for (let item = action; item; item = item.second) { const [id] = homeParts(item.param); if (HOME_ACTIONS.includes(item.type) && isEntity(id)) used.add(id); } };
  for (const place of profiles.flatMap((profile) => [profile, ...profile.pages])) {
    for (const bindings of Object.values(place.bindings)) Object.values(bindings).forEach(add);
    for (const { when } of Object.values(place.looks)) for (const { if: condition } of when ?? []) if (condition.type === 'home' && isEntity(condition.entity)) used.add(condition.entity);
  }
  for (const { steps } of macros) for (const step of steps) if ('action' in step) add(step.action);
  for (const { action } of rules) add(action);
  return [...used].sort();
}

const GONE = ['unavailable', 'unknown'];
const OFF = ['off', 'closed', 'standby', 'locked', 'not_home', 'idle', 'paused', 'docked', 'disarmed', 'below_horizon'];
/** A paused player is still on. */
const isOn = (id: string, state: string) => domainOf(id) === 'media_player' ? !['off', 'standby'].includes(state) : !OFF.includes(state);
const isNumber = (text: string) => text.trim() !== '' && Number.isFinite(Number(text));
/** Things that are only on or off, open or closed, at home or away. */
const HAS_TWO_STATES = ['light', 'switch', 'input_boolean', 'fan', 'cover', 'valve', 'media_player', 'climate', 'humidifier', 'siren', 'remote', 'group', 'binary_sensor', 'lock', 'person', 'device_tracker', 'script', 'automation', 'vacuum', 'alarm_control_panel'];

/** Whether a look with this condition is on. A device that does not answer is neither on nor off. */
export function homeMet({ entity, is, limit }: Extract<LookCondition, { type: 'home' }>, home: HomeState, was = false): boolean {
  const device = home.phase === 'connected' ? home.devices[entity] : undefined;
  if (!device || GONE.includes(device.state)) return false;
  if (is === 'on' || is === 'off') return isOn(entity, device.state) === (is === 'on');
  if (!isNumber(device.state)) return false;
  // A value near the limit would change the look back and forth.
  const rest = was ? Math.abs(limit) * 0.02 : 0;
  return is === 'above' ? Number(device.state) > limit - rest : Number(device.state) < limit + rest;
}
/** What usually has a number for its state. */
export const isMeasured = (entity: string) => ['sensor', 'number', 'input_number', 'counter'].includes(domainOf(entity));

const deviceOf = (action: Action, home: HomeState) => home.phase === 'connected' ? home.devices[homeParts(action.param)[0]] : undefined;

/** Nothing for actions of other programs and for things that are neither on nor off. */
export function homeStatus(action: Action | undefined, home: HomeState): ObsStatus | undefined {
  if (!action?.type.startsWith('ha')) return undefined;
  if (action.type === 'haService') return home.phase === 'connected' ? 'off' : 'missing';
  const device = deviceOf(action, home);
  const [id] = homeParts(action.param);
  if (!device || device.state === 'unavailable') return 'missing';
  if (action.type === 'haRun') return domainOf(id) === 'script' && device.state === 'on' ? 'on' : 'off';
  if (action.type === 'haShow' && (GONE.includes(device.state) || !HAS_TWO_STATES.includes(domainOf(id)))) return undefined;
  return isOn(id, device.state) ? 'on' : 'off';
}

const OPENED = ['door', 'window', 'garage', 'garage_door', 'opening', 'gate'];
const WORDS: Record<string, string> = {
  on: 'Włączone', off: 'Wyłączone', open: 'Otwarte', closed: 'Zamknięte', opening: 'Otwiera się', closing: 'Zamyka się', locked: 'Zamknięte', unlocked: 'Otwarte', playing: 'Gra', paused: 'Pauza', idle: 'Bezczynne', standby: 'Czuwanie',
  home: 'W domu', not_home: 'Poza domem', heat: 'Grzanie', cool: 'Chłodzenie', heat_cool: 'Automatycznie', auto: 'Automatycznie', dry: 'Osuszanie', fan_only: 'Wentylator', unavailable: 'Niedostępne', unknown: 'Brak danych',
  sunny: 'Słonecznie', 'clear-night': 'Pogodna noc', cloudy: 'Pochmurno', partlycloudy: 'Częściowe chmury', rainy: 'Deszcz', pouring: 'Ulewa', snowy: 'Śnieg', fog: 'Mgła', windy: 'Wietrznie', lightning: 'Burza',
};
export function stateText({ state, class: kind = '' }: HomeDevice): string {
  const two = state === 'on' ? 0 : state === 'off' ? 1 : -1;
  if (two >= 0 && OPENED.includes(kind)) return t(['Otwarte', 'Zamknięte'][two]);
  if (two >= 0 && ['motion', 'occupancy', 'presence'].includes(kind)) return t(['Ruch', 'Brak ruchu'][two]);
  if (two >= 0 && kind === 'moisture') return t(['Woda', 'Sucho'][two]);
  if (two >= 0 && ['smoke', 'gas', 'problem', 'safety'].includes(kind)) return t(['Alarm', 'W porządku'][two]);
  return Object.hasOwn(WORDS, state) ? t(WORDS[state]) : state.replaceAll('_', ' ');
}

/** A measurement, or the level that a knob changes. */
export function homeWidget(action: Action | undefined, home: HomeState): Widget | undefined {
  const device = action && deviceOf(action, home);
  if (!device) return undefined;
  const label = action.name || device.name;
  if (action.type === 'haLevel') return device.level === undefined ? undefined : { label, value: String(device.level), unit: '%', fraction: device.level / 100 };
  if (action.type !== 'haShow' || !isNumber(device.state)) return undefined;
  const number = Number(device.state);
  const value = new Intl.NumberFormat(locale(), { maximumFractionDigits: Math.abs(number) >= 100 ? 0 : 1, useGrouping: false }).format(number);
  return { label, value, ...(device.unit ? { unit: device.unit } : {}), ...(device.unit === '%' ? { fraction: Math.max(0, Math.min(1, number / 100)) } : {}) };
}

/** A state in words, to stand under the name. */
export function homeNote(action: Action | undefined, home: HomeState): string | undefined {
  const device = action?.type === 'haShow' ? deviceOf(action, home) : undefined;
  return device && !isNumber(device.state) ? stateText(device) : undefined;
}

/** From the id, while no name is known. */
export const entityName = (id: string) => id.slice(id.indexOf('.') + 1).replaceAll('_', ' ');

export function homePhaseText(phase: HomePhase): string {
  switch (phase) {
    case 'off': return t('Wyłączone');
    case 'waiting': return t('Szuka Home Assistant');
    case 'connected': return t('Połączono');
    case 'needsToken': return t('Potrzebny token');
    case 'wrongToken': return t('Zły token');
    case 'unsupported': return t('Zły adres lub wersja');
    case 'certificate': return t('Niezaufany certyfikat');
  }
}

/** Why the action does not work now, or null. Empty settings are checked by the action engine. */
export function homeProblem(action: Action | undefined, home: HomeState): string | null {
  if (!action || homeStatus(action, home) !== 'missing') return null;
  if (home.phase === 'off') return t('Włącz połączenie z Home Assistant w zakładce Integracje.');
  if (home.phase === 'waiting') return t('Home Assistant nie odpowiada. Akcja zadziała, gdy wróci połączenie.');
  if (home.phase !== 'connected') return t('Home Assistant nie przyjął połączenia. Sprawdź je w zakładce Integracje.');
  const [id] = homeParts(action.param);
  if (!isEntity(id)) return null;
  return home.devices[id] ? t('To urządzenie jest teraz niedostępne: {0}', action.name || id) : t('Home Assistant nie ma teraz takiego urządzenia: {0}', id);
}
