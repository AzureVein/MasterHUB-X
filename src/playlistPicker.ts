import type { PlaylistMove } from './lib.ts';
import type { Face } from './ScreenFace.tsx';
import type { Playlist } from './spotify.ts';
import { t } from './i18n.ts';

/** The dial takes its screen back this long after the last movement. */
export const PICK_TIME = 8000;
const COLOR = '#1ed760';

/** The list has no end: after the last playlist comes the first one. */
export function movedTo(index: number, count: number, { by, to }: PlaylistMove): number {
  if (!count) return 0;
  return to !== null ? Math.round(to / 100 * (count - 1)) : (((index + (by ?? 0)) % count) + count) % count;
}

/** The cover is always large here, because it says the most about a playlist. */
export function playlistFace(lists: Playlist[] | undefined, index: number, { cover, playing, failed, turn }: { cover?: string; /** Id. */ playing?: string | null; failed?: boolean; turn: number }): Face {
  const list = lists?.[index];
  const title = list?.name ?? (failed ? t('Brak odpowiedzi') : lists ? t('Brak playlist') : t('Wczytuję…'));
  const detail = list ? [`${index + 1} / ${lists!.length}`, list.id === playing ? t('gra teraz') : ''].filter(Boolean).join(' · ') : 'Spotify';
  return {
    screen: 'dial', turn, color: '#ffffff', ...(cover ? { image: cover } : {}),
    moment: { kind: 'playlist', action: { type: 'spotifyPick' }, style: 'cover', title, detail, ...(list ? { press: t('odtwórz') } : {}), ring: list ? (index + 1) / lists!.length : 0, color: COLOR, count: 1, at: 0 },
  };
}
