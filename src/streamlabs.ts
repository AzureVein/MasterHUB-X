import { t } from './i18n.ts';
import { MODE_SWITCH, MUTE_SWITCH, NO_OBS, OUTPUT_SWITCH, SOURCE_SWITCH, countsTime, obsParts, obsStatus, obsWidget, type ObsState, type ObsStatus } from './obs.ts';
import type { Action, ActionType } from './types.ts';
import type { Widget } from './widgets.ts';

/** The same as `Phase` in crates/streamlabs-client. */
export type StreamlabsPhase = 'off' | 'waiting' | 'connected' | 'needsToken' | 'wrongToken';
interface Output { active: boolean; /** In milliseconds, or 0 when it is unknown. */ since: number }
export interface StreamlabsState {
  phase: StreamlabsPhase;
  scene: string | null;
  scenes: { name: string; sources: { name: string; visible: boolean }[] }[];
  inputs: { name: string; muted: boolean; level: number }[];
  record: Output | null;
  stream: Output | null;
  replay: boolean | null;
  studio: boolean | null;
}
export const NO_STREAMLABS: StreamlabsState = { phase: 'off', scene: null, scenes: [], inputs: [], record: null, stream: null, replay: null, studio: null };

/** Streamlabs is made from OBS, so its functions show the same things. The settings of both are written in the same way. */
const LIKE_OBS: Partial<Record<ActionType, ActionType>> = {
  streamlabsRecord: 'record', streamlabsStream: 'stream', streamlabsReplay: 'replayBuffer', streamlabsReplaySave: 'replaySave', streamlabsStudio: 'obsStudio',
  streamlabsTransition: 'obsTransition', streamlabsScene: 'scene', streamlabsSource: 'sourceVisibility', streamlabsMute: 'obsMute', streamlabsVolume: 'obsVolume',
};
export const STREAMLABS_SWITCHES: Partial<Record<ActionType, string[]>> = {
  streamlabsRecord: OUTPUT_SWITCH, streamlabsStream: OUTPUT_SWITCH, streamlabsReplay: OUTPUT_SWITCH, streamlabsStudio: MODE_SWITCH, streamlabsSource: SOURCE_SWITCH, streamlabsMute: MUTE_SWITCH,
};

function asObs(action: Action | undefined, state: StreamlabsState): [Action | undefined, ObsState] {
  const type = action && LIKE_OBS[action.type];
  const output = (value: Output | null) => value && { ...value, paused: false, elapsed: 0 };
  return [type && { ...action, type }, { ...NO_OBS, phase: state.phase === 'connected' ? 'connected' : 'waiting', scene: state.scene, scenes: state.scenes.map((scene) => ({ ...scene, group: false })), inputs: state.inputs, record: output(state.record), stream: output(state.stream), replay: state.replay, studio: state.studio }];
}

/** Nothing for actions of other programs. */
export const streamlabsStatus = (action: Action | undefined, state: StreamlabsState): ObsStatus | undefined => obsStatus(...asObs(action, state));
const outputOf = (action: Action | undefined, { record, stream }: StreamlabsState) => action?.type === 'streamlabsRecord' ? record : action?.type === 'streamlabsStream' ? stream : null;
export const countsStreamlabsTime = (action: Action | undefined, state: StreamlabsState) => Boolean(outputOf(action, state)?.since) && countsTime(...asObs(action, state));
export const streamlabsWidget = (action: Action | undefined, state: StreamlabsState, now: number): Widget | undefined => outputOf(action, state)?.since === 0 ? undefined : obsWidget(...asObs(action, state), now);
export const streamlabsWorks = ({ record, stream }: StreamlabsState) => Boolean(record?.active || stream?.active);

export function streamlabsPhaseText(phase: StreamlabsPhase): string {
  switch (phase) {
    case 'off': return t('Wyłączone');
    case 'waiting': return t('Czeka na Streamlabs');
    case 'connected': return t('Połączono');
    case 'needsToken': return t('Potrzebny token');
    case 'wrongToken': return t('Zły token');
  }
}

/** Why the action does not work now, or null. */
export function streamlabsProblem(action: Action | undefined, state: StreamlabsState): string | null {
  if (!action || streamlabsStatus(action, state) !== 'missing') return null;
  switch (state.phase) {
    case 'off': return t('Włącz połączenie ze Streamlabs w zakładce Integracje.');
    case 'waiting': return t('Streamlabs nie jest połączony. Akcja zadziała, gdy go uruchomisz.');
    case 'connected': break;
    default: return t('Streamlabs nie przyjął tokenu. Sprawdź go w zakładce Integracje.');
  }
  const [first, second] = obsParts(action.param);
  switch (action.type) {
    case 'streamlabsReplaySave': return t('Bufor powtórek w Streamlabs nie jest uruchomiony.');
    case 'streamlabsTransition': return t('To działa w trybie studia. Włącz go w Streamlabs albo przyciskiem „Tryb studia w Streamlabs”.');
    case 'streamlabsScene': return first ? t('W Streamlabs nie ma teraz sceny: {0}', first) : null;
    case 'streamlabsSource': return second ? t('W Streamlabs nie ma teraz źródła {0} w scenie: {1}', second, first) : null;
    case 'streamlabsMute': case 'streamlabsVolume': return first ? t('W Streamlabs nie ma teraz źródła dźwięku: {0}', first) : null;
    default: return null;
  }
}
