import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';

/** The same as `Phase` in crates/spotify-client. */
export type SpotifyPhase = 'off' | 'connected' | 'refused';
export interface SpotifyDevice { id: string; name: string; /** Percent. Null when Spotify cannot change it. */ volume: number | null }
export interface SpotifyState {
  phase: SpotifyPhase;
  /** Null while nothing plays. */
  liked: boolean | null;
  /** The one that plays. */
  device?: SpotifyDevice | null;
  /** The track after this one. */
  upcoming?: { title: string; artist: string } | null;
  /** Id of the playlist that plays. */
  playlist?: string | null;
}
/** The same as `Wanted` in crates/spotify-client. */
export interface SpotifyWanted { like: boolean; queue: boolean; device: boolean; playlist: boolean }
export interface Playlist { id: string; name: string; /** Address of the picture. It works for less than a day. */ cover: string | null }
export const NO_SPOTIFY: SpotifyState = { phase: 'off', liked: null };

/** The id of a playlist from a link to it. The same is in crates/action-engine. */
export function playlistId(text = ''): string {
  const trimmed = text.trim();
  const rest = trimmed.startsWith('spotify:playlist:') ? trimmed.slice(17) : trimmed.split('/playlist/')[1] ?? trimmed;
  const id = rest.split(/[?/#]/)[0];
  return /^[A-Za-z0-9]+$/.test(id) ? id : '';
}

/** Nothing for actions of other programs. */
export function spotifyStatus(action: Action | undefined, { phase, liked, device, playlist }: SpotifyState): ObsStatus | undefined {
  if (!action?.type.startsWith('spotify')) return undefined;
  if (phase !== 'connected') return 'missing';
  if (action.type === 'spotifyDevice') return action.param && isDevice(action, device) ? 'on' : 'off';
  if (action.type === 'spotifyPlay') return playlist && playlistId(action.param) === playlist ? 'on' : 'off';
  return action.type === 'spotifyLike' && liked ? 'on' : 'off';
}

/** A device in an action is its id and its name in two lines. The id may change. */
export const deviceParam = ({ id, name }: SpotifyDevice): string => `${id}\n${name}`;
export function isDevice({ param = '' }: Action, device?: SpotifyDevice | null): boolean {
  const [id, name] = param.split('\n');
  return Boolean(device) && (device!.id === id || device!.name === name);
}

/** Texts on a screen that change by themselves. */
export function spotifyTexts(action: Action | undefined, { device, upcoming }: SpotifyState): { caption?: string; note?: string } {
  if (action?.type === 'spotifyQueue' && upcoming) return { caption: upcoming.title, ...(upcoming.artist ? { note: upcoming.artist } : {}) };
  return action?.type === 'spotifyDevice' && !action.param && device ? { caption: device.name } : {};
}

export function spotifyPhaseText(phase: SpotifyPhase): string {
  switch (phase) {
    case 'off': return t('Niepołączone');
    case 'connected': return t('Połączono');
    case 'refused': return t('Połącz ponownie');
  }
}

export const spotifyProblem = (action: Action | undefined, state: SpotifyState): string | null => spotifyStatus(action, state) !== 'missing' ? null
  : state.phase === 'refused' ? t('Spotify nie przyjął zapisanego logowania. Połącz go ponownie w zakładce Integracje.') : t('Najpierw połącz Spotify w zakładce Integracje.');
