import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';

/** The same as `Phase` in crates/spotify-client. */
export type SpotifyPhase = 'off' | 'connected' | 'refused';
export interface SpotifyState { phase: SpotifyPhase; /** Null while nothing plays. */ liked: boolean | null }
export interface Playlist { id: string; name: string }
export const NO_SPOTIFY: SpotifyState = { phase: 'off', liked: null };

/** The id of a playlist from a link to it. The same is in crates/action-engine. */
export function playlistId(text = ''): string {
  const trimmed = text.trim();
  const rest = trimmed.startsWith('spotify:playlist:') ? trimmed.slice(17) : trimmed.split('/playlist/')[1] ?? trimmed;
  const id = rest.split(/[?/#]/)[0];
  return /^[A-Za-z0-9]+$/.test(id) ? id : '';
}

/** Nothing for actions of other programs. */
export function spotifyStatus(action: Action | undefined, { phase, liked }: SpotifyState): ObsStatus | undefined {
  if (!action?.type.startsWith('spotify')) return undefined;
  if (phase !== 'connected') return 'missing';
  return action.type === 'spotifyLike' && liked ? 'on' : 'off';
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
