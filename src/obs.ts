import { locale, t } from './i18n.ts';
import type { Action } from './types.ts';
import { duration, type Widget } from './widgets.ts';

/** The same as `Phase` in crates/obs-client. */
export type ObsPhase = 'off' | 'waiting' | 'connected' | 'needsPassword' | 'wrongPassword' | 'unsupported';

/** Recording or streaming. `since` is a time in milliseconds, `elapsed` is known only during a pause. */
export interface ObsOutput { active: boolean; paused: boolean; since: number; elapsed: number }

/** What OBS says about itself. Lists are empty and the rest is null while it is not known. */
export interface ObsState {
  phase: ObsPhase;
  scene: string | null;
  /** From the top. Groups can hide and show their sources like scenes. */
  scenes: { name: string; group: boolean; sources: { name: string; visible: boolean }[] }[];
  /** Sources with sound. */
  inputs: { name: string; muted: boolean; level: number }[];
  record: ObsOutput | null;
  stream: ObsOutput | null;
  virtualCamera: boolean | null;
  /** Null while it is turned off in the settings of OBS. */
  replay: boolean | null;
  studio: boolean | null;
  /** The scene prepared in the studio mode. */
  preview: string | null;
  transition: string | null;
  transitions: string[];
  collection: string | null;
  collections: string[];
  profile: string | null;
  profiles: string[];
  /** Only sources and scenes with filters. */
  filters: { source: string; filters: { name: string; on: boolean }[] }[];
  special: { name: string; kind: 'media' | 'browser' | 'text'; playing: boolean }[];
  hotkeys: string[];
  monitors: string[];
  /** Frames and the processor are in tenths, the free space in gigabytes. */
  stats: { fps: number; cpu: number; free: number; rendering: number; encoding: number } | null;
  network: { dropped: number; speed: number };
  /** Frames were lost a moment ago while something is recorded or sent. */
  losing: boolean;
}
export const NO_OBS: ObsState = { phase: 'off', scene: null, scenes: [], inputs: [], record: null, stream: null, virtualCamera: null, replay: null, studio: null, preview: null, transition: null, transitions: [], collection: null, collections: [], profile: null, profiles: [], filters: [], special: [], hotkeys: [], monitors: [], stats: null, network: { dropped: 0, speed: 0 }, losing: false };

/** Settings of an action, kept in lines because names in OBS may have any other character. */
export const obsParts = (param = '') => param.split('\n');

/** Texts are compared by `switch` in crates/action-engine. */
export const OUTPUT_SWITCH = ['Przełącz', 'Rozpocznij', 'Zatrzymaj'];
export const SOURCE_SWITCH = ['Przełącz', 'Pokaż', 'Ukryj'];
export const MUTE_SWITCH = ['Przełącz', 'Wycisz', 'Wyłącz wyciszenie'];

export const MODE_SWITCH = ['Przełącz', 'Włącz', 'Wyłącz'];
export const TRANSITION_WAYS = ['Wybierz i przejdź', 'Tylko wybierz'];
export const MEDIA_STEPS = ['Odtwórz lub wstrzymaj', 'Od początku', 'Zatrzymaj', 'Następny', 'Poprzedni'];
export const PROJECTORS = ['Program', 'Podgląd', 'Wszystkie sceny'];
export const SCENE_PLACES = ['Na wizji', 'W podglądzie'];
export const OBS_STATS = ['Zgubione klatki', 'Klatki na sekundę', 'Użycie procesora', 'Szybkość wysyłania', 'Wolne miejsce na nagrania'];

/** `missing` means that the action cannot work now: OBS is closed, or it has no such scene or source. */
export type ObsStatus = 'on' | 'off' | 'missing';

const isScene = (obs: ObsState, wanted?: string) => obs.scenes.some(({ name, group }) => !group && name === wanted);
const filterOf = (obs: ObsState, [source, filter]: string[]) => obs.filters.find((item) => item.source === source)?.filters.find(({ name }) => name === filter);
export const SPECIAL = { obsMedia: 'media', obsRefresh: 'browser', obsText: 'text' } as const;
const sourceOf = (obs: ObsState, [scene, source]: string[]) => obs.scenes.find(({ name }) => name === scene)?.sources.find(({ name }) => name === source);
const inputOf = (obs: ObsState, action: Action) => obs.inputs.find(({ name }) => name === obsParts(action.param)[0]);

/** Nothing for actions of other programs. */
export function obsStatus(action: Action | undefined, obs: ObsState): ObsStatus | undefined {
  const known = (on: boolean | null | undefined): ObsStatus => on == null ? 'missing' : on ? 'on' : 'off';
  switch (action?.type) {
    case 'record': return known(obs.record?.active);
    case 'recordPause': return known(obs.record?.paused);
    case 'stream': return known(obs.stream?.active);
    case 'virtualCamera': return known(obs.virtualCamera);
    case 'replayBuffer': return known(obs.replay);
    case 'replaySave': return known(obs.replay || null) === 'missing' ? 'missing' : 'off';
    case 'scene': return known(isScene(obs, action.param) ? obs.scene === action.param : null);
    case 'sourceVisibility': return known(sourceOf(obs, obsParts(action.param))?.visible);
    case 'obsMute': case 'obsVolume': return known(inputOf(obs, action)?.muted);
    case 'obsStudio': return known(obs.studio);
    case 'obsPreview': return known(obs.studio && isScene(obs, action.param) ? obs.preview === action.param : null);
    case 'obsTransition': {
      const [name, way] = obsParts(action.param);
      const chooses = way === TRANSITION_WAYS[1];
      return known((name && !obs.transitions.includes(name)) || (!chooses && !obs.studio) ? null : chooses && obs.transition === name);
    }
    case 'obsScenes': return known((action.param === SCENE_PLACES[1] ? obs.studio : obs.scenes.length > 0) ? false : null);
    case 'obsFilter': return known(filterOf(obs, obsParts(action.param))?.on);
    case 'obsCollection': return known(obs.collections.includes(action.param ?? '') ? obs.collection === action.param : null);
    case 'obsProfile': return known(obs.profiles.includes(action.param ?? '') ? obs.profile === action.param : null);
    case 'obsMedia': case 'obsRefresh': case 'obsText': return known(obs.special.find(({ name, kind }) => kind === SPECIAL[action.type as keyof typeof SPECIAL] && name === obsParts(action.param)[0])?.playing);
    case 'obsHotkey': return known(obs.hotkeys.includes(action.param ?? '') ? false : null);
    case 'obsSplit': case 'obsChapter': return known(obs.record?.active ? false : null);
    case 'obsScreenshot': case 'obsProjector': return known(obs.phase === 'connected' ? false : null);
    case 'obsStats': return known(obs.stats ? false : null);
    default: return undefined;
  }
}

/** The output whose time the action shows. */
const outputOf = (action: Action | undefined, obs: ObsState) => action?.type === 'record' ? obs.record : action?.type === 'stream' ? obs.stream : null;
export const countsTime = (action: Action | undefined, obs: ObsState) => { const output = outputOf(action, obs); return Boolean(output?.active && !output.paused); };

const inLanguage = (value: number) => value.toLocaleString(locale(), { maximumFractionDigits: 1 });

function statsWidget(what: string | undefined, { stats, network, losing, stream }: ObsState): Widget | undefined {
  if (!stats) return undefined;
  switch (OBS_STATS.indexOf(what ?? '')) {
    case 1: return { label: t('Klatki'), value: String(Math.round(stats.fps / 10)), unit: 'FPS', state: true };
    case 2: return { label: 'OBS', value: inLanguage(stats.cpu / 10), unit: '%', fraction: Math.min(1, stats.cpu / 1000) };
    case 3: return { label: 'Stream', value: stream?.active ? inLanguage(network.speed / 1000) : '–', unit: 'Mb/s', ...(losing ? { alert: true } : {}) };
    case 4: return { label: t('Wolne miejsce'), value: String(stats.free), unit: 'GB', ...(stats.free < 10 ? { alert: true } : {}) };
    default: return { label: t('Zgubione klatki'), value: String(stats.rendering + stats.encoding + network.dropped), ...(losing ? { alert: true } : { state: true }) };
  }
}

/** The time of a recording or a stream, or the volume of a source. Only what OBS has confirmed. */
export function obsWidget(action: Action | undefined, obs: ObsState, now: number): Widget | undefined {
  if (action?.type === 'obsVolume') {
    const input = inputOf(obs, action);
    return input && { label: input.name, value: String(input.level), unit: '%', fraction: input.level / 100, ...(input.muted ? { detail: t('Wyciszone'), alert: true } : {}) };
  }
  if (action?.type === 'obsStats') return statsWidget(action.param, obs);
  const output = outputOf(action, obs);
  if (!output?.active) return undefined;
  const value = duration(Math.floor(Math.max(0, output.paused ? output.elapsed : now - output.since) / 1000));
  return output.paused ? { label: t('Pauza'), state: true, value } : { label: action!.type === 'record' ? 'REC' : 'LIVE', value, alert: true };
}

export function phaseText(phase: ObsPhase): string {
  switch (phase) {
    case 'off': return t('Wyłączone');
    case 'waiting': return t('Czeka na OBS');
    case 'connected': return t('Połączono');
    case 'needsPassword': return t('Potrzebne hasło');
    case 'wrongPassword': return t('Złe hasło');
    case 'unsupported': return t('Nieobsługiwana wersja');
  }
}

/** Why the action does not work now, or null. Settings that are still empty are checked by the action engine. */
export function obsProblem(action: Action | undefined, obs: ObsState): string | null {
  if (!action || obsStatus(action, obs) !== 'missing') return null;
  switch (obs.phase) {
    case 'off': return t('Włącz połączenie z OBS w zakładce Integracje.');
    case 'waiting': return t('OBS nie jest połączony. Akcja zadziała, gdy go uruchomisz.');
    case 'connected': break;
    default: return t('OBS nie przyjął połączenia. Sprawdź je w zakładce Integracje.');
  }
  const [first, second] = obsParts(action.param);
  const inStudio = action.type === 'obsPreview' || (action.type === 'obsTransition' && second !== TRANSITION_WAYS[1]) || action.type === 'obsScenes';
  if (inStudio && !obs.studio) return t('To działa w trybie studia. Włącz go w OBS albo przyciskiem „Tryb studia w OBS”.');
  if (action.type === 'obsSplit' || action.type === 'obsChapter') return t('OBS teraz nie nagrywa.');
  if (action.type === 'obsFilter') return t('W OBS nie ma teraz filtra {0} w źródle: {1}', second ?? '', first);
  if (action.type === 'obsPreview') return t('W OBS nie ma teraz sceny: {0}', first);
  if (action.type === 'obsTransition' || action.type === 'obsCollection' || action.type === 'obsProfile' || action.type === 'obsHotkey' || action.type in SPECIAL) return t('W OBS nie ma teraz: {0}', first);
  if (action.type === 'replaySave' && obs.replay === false) return t('Bufor powtórek w OBS nie jest uruchomiony.');
  if (action.type === 'replayBuffer' || action.type === 'replaySave') return t('Włącz bufor powtórek w ustawieniach OBS, w części Wyjście.');
  if (action.type === 'scene') return t('W OBS nie ma teraz sceny: {0}', first);
  if (action.type === 'sourceVisibility') return t('W OBS nie ma teraz źródła {0} w scenie: {1}', second ?? '', first);
  return action.type === 'obsMute' || action.type === 'obsVolume' ? t('W OBS nie ma teraz źródła dźwięku: {0}', first) : null;
}
