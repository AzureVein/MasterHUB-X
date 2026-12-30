import { locale, t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action, ActionType } from './types.ts';
import { duration, type Widget } from './widgets.ts';

/** The same as `Phase` in crates/twitch-client. */
export type TwitchPhase = 'off' | 'connected' | 'refused';
export interface TwitchState {
  phase: TwitchPhase;
  /** The name of the channel. */
  name: string | null;
  /** Whether it is known if the channel is live. */
  known: boolean;
  live: { viewers: number; /** In milliseconds. */ since: number } | null;
  followers: number | null;
  modes: Record<'followers' | 'subscribers' | 'emotes' | 'slow' | 'shield', boolean | null>;
  title: string | null;
  category: string | null;
}
/** The same as `Wanted` in crates/twitch-client. */
export interface TwitchWanted { live: boolean; followers: boolean; modes: boolean; shield: boolean; channel: boolean }
export const NO_TWITCH: TwitchState = { phase: 'off', name: null, known: false, live: null, followers: null, modes: { followers: null, subscribers: null, emotes: null, slow: null, shield: null }, title: null, category: null };

/** Texts are the same in crates/action-engine. */
export const TWITCH_NUMBERS = ['Widzowie', 'Czas transmisji', 'Obserwujący'];
export const CHAT_MODES = ['Tylko obserwujący', 'Tylko subskrybenci', 'Tylko emotki', 'Powolny czat', 'Tarcza'];
/** The same modes, short enough for a key. */
export const CHAT_CAPTIONS = ['Followy', 'Suby', 'Emotki', 'Powolny', 'Tarcza'];
const MODE_IDS = ['followers', 'subscribers', 'emotes', 'slow', 'shield'] as const;
export const ADVERTS = ['30 s', '60 s', '90 s', '120 s', '150 s', '180 s'];
export const CLIP_LINKS = ['Skopiuj link', 'Otwórz w przeglądarce', 'Wyślij link na czat', 'Tylko zrób klip'];
/** The longest texts that Twitch takes. */
export const TWITCH_LIMITS = { message: 500, title: 140, marker: 140 };

export const twitchLines = (param = '') => param.split('\n');
const modeOf = ({ param }: Action) => MODE_IDS[Math.max(0, CHAT_MODES.indexOf(twitchLines(param)[0]))];

/** What Twitch has to be asked about for what is on the screens. */
export function twitchWanted(shown: (Action | undefined)[]): TwitchWanted {
  const of = (type: ActionType) => shown.filter((action): action is Action => action?.type === type);
  const numbers = of('twitchViewers').map(({ param }) => param === TWITCH_NUMBERS[2]);
  const modes = of('twitchMode').map(modeOf);
  return { live: numbers.includes(false), followers: numbers.includes(true), modes: modes.some((mode) => mode !== 'shield'), shield: modes.includes('shield'), channel: of('twitchTitle').length > 0 };
}

/** Nothing for actions of other programs. */
export function twitchStatus(action: Action | undefined, { phase, modes, title, category }: TwitchState): ObsStatus | undefined {
  if (!action?.type.startsWith('twitch')) return undefined;
  if (phase !== 'connected') return 'missing';
  if (action.type === 'twitchMode') return modes[modeOf(action)] ? 'on' : 'off';
  if (action.type !== 'twitchTitle') return 'off';
  const [wantedTitle = '', wantedCategory = ''] = twitchLines(action.param).map((line) => line.trim());
  return (wantedTitle || wantedCategory) && (!wantedTitle || wantedTitle === title) && (!wantedCategory || wantedCategory.toLowerCase() === category?.toLowerCase()) ? 'on' : 'off';
}

export const countsLive = (action: Action | undefined, { live }: TwitchState) => action?.type === 'twitchViewers' && action.param === TWITCH_NUMBERS[1] && Boolean(live);

export function twitchWidget(action: Action | undefined, state: TwitchState, now: number): Widget | undefined {
  if (action?.type !== 'twitchViewers' || state.phase !== 'connected') return undefined;
  const count = (value: number) => value.toLocaleString(locale());
  if (action.param === TWITCH_NUMBERS[2]) return { label: t('Obserwuje'), value: state.followers === null ? '–' : count(state.followers) };
  const time = action.param === TWITCH_NUMBERS[1];
  const label = time ? 'LIVE' : t('Widzowie');
  if (!state.live) return { label, value: '–', ...(state.known ? { detail: 'Offline' } : {}) };
  return time ? { label, value: duration(Math.floor(Math.max(0, now - state.live.since) / 1000)), alert: true } : { label, value: count(state.live.viewers) };
}

/** The app of this program at Twitch. The id is public and not a secret. */
export const TWITCH_APP = 'q19pmq3668xh9sa28tm2j699u4cxyq';
/** Older versions connected through an app of the user, and such a sign-in works only with the id of that app. */
export const twitchApp = (own: string) => own || TWITCH_APP;

export function twitchPhaseText(phase: TwitchPhase): string {
  switch (phase) {
    case 'off': return t('Niepołączone');
    case 'connected': return t('Połączono');
    case 'refused': return t('Połącz ponownie');
  }
}

/** The panel of the stream opens without a connection as well. */
export const twitchProblem = (action: Action | undefined, state: TwitchState): string | null => twitchStatus(action, state) !== 'missing' ? null
  : state.phase === 'refused' ? t('Twitch nie przyjął zapisanego logowania. Połącz go ponownie w zakładce Integracje.') : t('Najpierw połącz Twitch w zakładce Integracje.');
