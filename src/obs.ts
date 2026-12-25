import { t } from './i18n.ts';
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
}
export const NO_OBS: ObsState = { phase: 'off', scene: null, scenes: [], inputs: [], record: null, stream: null, virtualCamera: null, replay: null };

/** Settings of an action, kept in lines because names in OBS may have any other character. */
export const obsParts = (param = '') => param.split('\n');

/** Texts are compared by `switch` in crates/action-engine. */
export const OUTPUT_SWITCH = ['Przełącz', 'Rozpocznij', 'Zatrzymaj'];
export const SOURCE_SWITCH = ['Przełącz', 'Pokaż', 'Ukryj'];
export const MUTE_SWITCH = ['Przełącz', 'Wycisz', 'Wyłącz wyciszenie'];

/** `missing` means that the action cannot work now: OBS is closed, or it has no such scene or source. */
export type ObsStatus = 'on' | 'off' | 'missing';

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
    case 'scene': return known(obs.scenes.some(({ name, group }) => !group && name === action.param) ? obs.scene === action.param : null);
    case 'sourceVisibility': return known(sourceOf(obs, obsParts(action.param))?.visible);
    case 'obsMute': case 'obsVolume': return known(inputOf(obs, action)?.muted);
    default: return undefined;
  }
}

/** The output whose time the action shows. */
const outputOf = (action: Action | undefined, obs: ObsState) => action?.type === 'record' ? obs.record : action?.type === 'stream' ? obs.stream : null;
export const countsTime = (action: Action | undefined, obs: ObsState) => { const output = outputOf(action, obs); return Boolean(output?.active && !output.paused); };

/** The time of a recording or a stream, or the volume of a source. Only what OBS has confirmed. */
export function obsWidget(action: Action | undefined, obs: ObsState, now: number): Widget | undefined {
  if (action?.type === 'obsVolume') {
    const input = inputOf(obs, action);
    return input && { label: input.name, value: String(input.level), unit: '%', fraction: input.level / 100, ...(input.muted ? { detail: t('Wyciszone'), alert: true } : {}) };
  }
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
  if (action.type === 'replaySave' && obs.replay === false) return t('Bufor powtórek w OBS nie jest uruchomiony.');
  if (action.type === 'replayBuffer' || action.type === 'replaySave') return t('Włącz bufor powtórek w ustawieniach OBS, w części Wyjście.');
  if (action.type === 'scene') return t('W OBS nie ma teraz sceny: {0}', first);
  if (action.type === 'sourceVisibility') return t('W OBS nie ma teraz źródła {0} w scenie: {1}', second ?? '', first);
  return action.type === 'obsMute' || action.type === 'obsVolume' ? t('W OBS nie ma teraz źródła dźwięku: {0}', first) : null;
}
