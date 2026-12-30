import { controlsIn, moduleWith } from './units.ts';
import { PARENT_PAGE } from './keyPages.ts';
import { turnOf } from './orientation.ts';
import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action, KeyLook, Profile, Show, SongDetail } from './types.ts';
import type { Widget } from './widgets.ts';

/** The largest size of the playing song. A module on its side has the numbers the other way round. */
export const TILE_LIMIT = 5;
export const CELL = 72;
const MARGIN = 4;

type SongShow = Extract<Show, { type: 'song' }>;

/** The key shows the song because of its look, or because that is what its action does. */
export function songShow(profile: Profile, control: string): SongShow | undefined {
  const { show } = profile.looks[control] ?? {};
  if (show) return show.type === 'song' ? show : undefined;
  return profile.bindings[control]?.press?.type === 'song' ? { type: 'song' } : undefined;
}

/** Column and row of a key as the user sees them, and the number of both. */
export function keyCell(index: number, turn: number): { col: number; row: number } {
  const [col, row] = [index % 5, Math.floor(index / 5)];
  return turn === 90 ? { col: 2 - row, row: col } : turn === 180 ? { col: 4 - col, row: 2 - row } : turn === 270 ? { col: row, row: 4 - col } : { col, row };
}
export const keyGrid = (turn: number): { cols: number; rows: number } => turn % 180 === 0 ? { cols: 5, rows: 3 } : { cols: 3, rows: 5 };

export interface SongTile {
  /** The key that the song was chosen for. */
  anchor: string;
  cols: number;
  rows: number;
  /** Place of this key in the tile. */
  col: number;
  row: number;
  /** Place of the first key of the tile on the module. */
  left: number;
  top: number;
}

const indexOf = (control: string) => Number(/^button-(\d+)$/.exec(control)?.[1] ?? 0) - 1;
const KEYS = controlsIn('keys');

/** The tile of several keys that this key belongs to. The way back from a folder always stays visible. */
export function tileOf(profile: Profile, control: string): SongTile | undefined {
  const index = indexOf(control);
  const { press } = profile.bindings[control] ?? {};
  if (index < 0 || (press?.type === 'page' && press.param === PARENT_PAGE)) return undefined;
  const module = moduleWith(control);
  const turn = turnOf(profile, module);
  const grid = keyGrid(turn);
  const cell = keyCell(index % KEYS.length, turn);
  for (const anchor of controlsIn(module)) {
    const show = songShow(profile, anchor);
    if (!show) continue;
    const [cols, rows] = [Math.min(grid.cols, show.cols ?? 1), Math.min(grid.rows, show.rows ?? 1)];
    if (cols * rows === 1) continue;
    // Near the edge the tile moves back, so that it always has the chosen size.
    const start = keyCell(indexOf(anchor) % KEYS.length, turn);
    const [left, top] = [Math.min(start.col, grid.cols - cols), Math.min(start.row, grid.rows - rows)];
    const [col, row] = [cell.col - left, cell.row - top];
    if (col >= 0 && col < cols && row >= 0 && row < rows) return { anchor, cols, rows, col, row, left, top };
  }
  return undefined;
}

/** Numbers of the keys inside a part of the tile. */
export const keysWithin = ({ left, top }: SongTile, cols: number, rows: number, turn: number): number[] => KEYS.map((_, index) => index).filter((index) => {
  const { col, row } = keyCell(index, turn);
  return col >= left && col < left + cols && row >= top && row < top + rows;
});

/** What one key of the tile shows over the picture. */
export interface SongPart {
  /** Changes with the song, also on the keys that show only the cover. */
  track: string;
  /** A sign in the middle of the cover. */
  mark?: 'note' | 'paused';
  /** The track is liked. */
  liked?: true;
  /** The area with the text, in keys, and the place of this key in it. */
  text?: { cols: number; rows: number; col: number; row: number; title: string; artist: string };
  /** The text lies on the cover. */
  over?: true;
  /** Pixels of the progress bar that are filled on this key. */
  bar?: number;
  /** Times under the bar: from the start on the first key and of the whole song on the last one. */
  start?: string;
  end?: string;
}

export const songTime = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, String(whole % 60).padStart(2, '0')];
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};

interface Playing { title: string; artist: string; playing: boolean; time: [number, number] | null; liked?: boolean }

export const SONG_DETAILS: [SongDetail, string][] = [['title', 'Tytuł'], ['artist', 'Wykonawca'], ['time', 'Czas utworu'], ['bar', 'Pasek postępu'], ['like', 'Serce']];
/** Parts of the song that the dial does not show. A caption that was turned off before 0.31.3 took all texts with it. */
export const hiddenDetails = ({ song, place }: KeyLook): SongDetail[] => song?.hide ?? (place === 'none' ? ['title', 'artist', 'time'] : []);

/** Where the song is now, for turning it back and forth. */
export function songPlace(song?: Playing): Widget | undefined {
  if (!song?.time || song.time[1] <= 0) return undefined;
  const [now, whole] = song.time;
  return { label: song.title || song.artist, value: songTime(now), unit: `/ ${songTime(whole)}`, fraction: Math.min(1, now / whole) };
}

interface Player { shuffle: boolean | null; repeat: 'off' | 'track' | 'list' | null }
/** Whether the order is mixed and whether something is repeated. */
export function playerStatus(action?: Action, song?: Player): ObsStatus | undefined {
  if (action?.type === 'shuffle') return song?.shuffle ? 'on' : 'off';
  return action?.type === 'repeat' ? song?.repeat && song.repeat !== 'off' ? 'on' : 'off' : undefined;
}
export const repeatCaption = (action?: Action, song?: Player): string | undefined => action?.type !== 'repeat' ? undefined : song?.repeat === 'track' ? t('1 utwór') : song?.repeat === 'list' ? t('Cała lista') : undefined;

/** The cover is a square of whole keys, and the text takes what is left. On a square tile the text lies on the last row of the cover. */
export function songPart(tile: SongTile, song: Playing, hasCover: boolean): SongPart & { onCover: boolean; side: number } {
  const { cols, rows, col, row } = tile;
  const side = Math.min(cols, rows);
  const [square, beside] = [cols === rows, cols > rows];
  const onCover = col < side && row < side;
  const area = square ? { cols, rows: 1, col, row: row - (rows - 1) } : beside ? { cols: cols - side, rows, col: col - side, row } : { cols, rows: rows - side, col, row: row - side };
  const inside = area.col >= 0 && area.row >= 0;
  const middle = Math.floor((side - 1) / 2);
  const mark = col !== middle || row !== middle ? undefined : !song.playing ? 'paused' : hasCover ? undefined : 'note';
  const part = { track: `${song.title}\n${song.artist}`, side, onCover, ...(mark ? { mark } as const : {}), ...(song.liked && col === side - 1 && row === 0 ? { liked: true } as const : {}) };
  if (!inside) return part;
  const last = area.row === area.rows - 1;
  const { time } = song;
  const length = time && time[1] > 0 ? time[1] : 0;
  const filled = length ? Math.round(Math.min(1, Math.max(0, time![0] / length)) * (area.cols * CELL - 2 * MARGIN)) : 0;
  // Only the numbers that this key shows, so that the other ones are not drawn again every second.
  const [from, to] = [area.col === 0 ? MARGIN : 0, area.col === area.cols - 1 ? CELL - MARGIN : CELL];
  const before = Math.max(0, area.col * CELL - MARGIN);
  return {
    ...part, text: { ...area, title: song.title || song.artist, artist: song.title ? song.artist : '' }, ...(square ? { over: true } as const : {}),
    ...(last && length ? { bar: Math.min(to - from, Math.max(0, filled - before)), ...(area.col === 0 ? { start: songTime(time![0]) } : {}), ...(area.col === area.cols - 1 ? { end: songTime(length) } : {}) } : {}),
  };
}

/** Smaller letters, at most by a quarter, when that lets the longest word stay on one screen. `measure` is for a size of 1. */
export function fitSize(text: string, size: number, measure: (text: string) => number): number {
  const longest = Math.max(0, ...text.split(/\s+/).map(measure));
  const fitting = (CELL - 2 * MARGIN) / longest;
  return fitting < size && fitting >= size * 0.75 ? fitting : size;
}

export interface Piece { text: string; x: number }

/**
 * Puts words on several screens next to each other. A word that fits on one screen never runs over its edge,
 * because the frame between the keys would cut it in half. `measure` gives the width of a text.
 */
export function flowText(text: string, cols: number, lines: number, measure: (text: string) => number): Piece[][] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const [room, space, right] = [CELL - 2 * MARGIN, measure(' ') || 4, cols * CELL - MARGIN];
  const result: Piece[][] = [[]];
  let x = MARGIN;
  const shorten = (word: string, width: number) => {
    let shown = word;
    while (shown && measure(`${shown}…`) > width) shown = shown.slice(0, -1);
    return `${shown.trimEnd()}…`;
  };
  for (let word = words.shift(); word; word = words.shift()) {
    const width = measure(word);
    const place = (at: number): number => {
      const cell = Math.floor(at / CELL);
      return width <= room && at + width > (cell + 1) * CELL - MARGIN / 2 ? (cell + 1) * CELL + MARGIN : at;
    };
    let at = place(x);
    if (at + width > right && result.length < lines && result.at(-1)!.length) {
      result.push([]);
      at = MARGIN;
    }
    const line = result.at(-1)!;
    // A word longer than the whole line goes on in the next one.
    if (at + width > right && !line.length && result.length < lines) {
      let shown = word;
      while (shown.length > 1 && measure(`${shown}-`) > right - MARGIN) shown = shown.slice(0, -1);
      line.push({ text: `${shown}-`, x: MARGIN });
      words.unshift(word.slice(shown.length));
      result.push([]);
      x = MARGIN;
      continue;
    }
    // The last line also has to have room for the sign that something is missing.
    if (at + width > right) {
      const left = right - x;
      const last = line.at(-1);
      if (!last || left > 2 * space + measure('…') + measure(word[0])) line.push({ text: shorten(word, left), x });
      else last.text = shorten(last.text, Math.floor(last.x / CELL) * CELL + CELL - MARGIN / 2 - last.x < measure(last.text) ? right - last.x : Math.floor(last.x / CELL) * CELL + CELL - MARGIN / 2 - last.x);
      return result;
    }
    line.push({ text: word, x: at });
    x = at + width + space;
    if (x >= right && words.length && result.length < lines) { result.push([]); x = MARGIN; }
  }
  return result;
}

/** `undefined` for one key, so that profiles from before stay as they were. */
export const sizedShow = (cols: number, rows: number): SongShow => cols * rows === 1 ? { type: 'song' } : { type: 'song', cols, rows };

/** Without the song. Used when the action that shows it goes away. */
export function withoutSong(look: KeyLook | undefined): KeyLook | undefined {
  if (look?.show?.type !== 'song') return look;
  const { show: _, ...rest } = look;
  return rest;
}
