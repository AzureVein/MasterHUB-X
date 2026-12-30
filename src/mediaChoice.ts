/** What counts as a song for the screens and for the message about a new one. Keys that stop and skip work with everything that plays. */
export interface MediaChoice {
  pages: Record<PageKind, boolean>;
  /** Players of films, games and the like. */
  others: boolean;
  /** Files of programs that always count. */
  programs: string[];
  /** Seconds. Shorter recordings do not count, unless a program for music plays them. */
  least: number;
}
export type PageKind = 'music' | 'youtube' | 'twitch' | 'social' | 'page';
export const PAGE_KINDS: [PageKind, name: string, detail?: string][] = [
  ['music', 'Muzyka w przeglądarce', 'YouTube Music, SoundCloud, Deezer, TIDAL i podobne'], ['youtube', 'YouTube'], ['twitch', 'Twitch'], ['social', 'Media społecznościowe', 'Facebook, Instagram, TikTok i Reddit'], ['page', 'Inne strony', 'Także strony, których nie udało się rozpoznać'],
];
export const LEAST_RANGE = { min: 0, max: 180 };
export const DEFAULT_MEDIA: MediaChoice = { pages: { music: true, youtube: false, twitch: false, social: false, page: false }, others: false, programs: [], least: 30 };

export interface Playing { source?: 'music' | 'browser' | 'other'; site?: 'music' | 'youtube' | 'twitch' | 'social' | null; player?: string; time: [number, number] | null }

export function countsAsSong({ source, site, player = '', time }: Playing, { pages, others, programs, least }: MediaChoice): boolean {
  if (!source || source === 'music') return true;
  // Windows knows many programs by the name of their file.
  const stem = (file: string) => file.toLowerCase().replace(/\.exe$/, '');
  if (programs.some((program) => player.toLowerCase().includes(stem(program)))) return true;
  // Live streams have no end.
  if (time && time[1] > 0 && time[1] < least) return false;
  return source === 'browser' ? pages[site ?? 'page'] : others;
}
