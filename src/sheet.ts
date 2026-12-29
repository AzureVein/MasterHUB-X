import { t } from './i18n.ts';
import { PARENT_PAGE } from './keyPages.ts';
import { programName } from './model.ts';
import { turnOf } from './orientation.ts';
import type { InstalledGame } from './lib.ts';
import type { Bindings, KeyLook, Profile } from './types.ts';
import type { Clip, OpenWindow } from './windows.ts';

/** What takes all keys for a while. */
export type SheetKind = 'windows' | 'clips' | 'games';
export interface SheetThings { windows: OpenWindow[]; clips: Clip[]; games: InstalledGame[] }
const [COLUMNS, ROWS] = [5, 3];

/** The keys as they are read, from the upper left one, for each turn of the module. */
export function keysInOrder(turn: number): string[] {
  const across = turn % 180 === 0;
  const [width, height] = across ? [COLUMNS, ROWS] : [ROWS, COLUMNS];
  return Array.from({ length: width * height }, (_, index) => {
    const [x, y] = [index % width, Math.floor(index / width)];
    const [column, row] = turn === 90 ? [y, ROWS - 1 - x] : turn === 180 ? [COLUMNS - 1 - x, ROWS - 1 - y] : turn === 270 ? [COLUMNS - 1 - y, x] : [x, y];
    return `button-${row * COLUMNS + column + 1}`;
  });
}

interface Entry { bindings: Bindings; look?: KeyLook }

function windowEntries(windows: OpenWindow[]): Entry[] {
  return windows.map(({ id, program, title }) => {
    // The title only tells apart windows of one program.
    const alone = windows.filter((window) => window.program === program).length === 1;
    const param = `#${id}\n${program}`;
    return { bindings: { press: { type: 'windowView', param, name: (alone ? '' : title.trim().slice(0, 24)) || programName(program) }, hold: { type: 'peekWindow', param } } };
  });
}

/** The frame of a copied thing that stays on the list. */
const PINNED = '#a98bff';
const clipEntries = (clips: Clip[]): Entry[] => clips.map(({ pinned }, index) => ({ bindings: { press: { type: 'clips', param: String(index) }, hold: { type: 'clips', param: `${index}\npin` } }, ...(pinned ? { look: { frame: PINNED } } : {}) }));

const gameEntries = (games: InstalledGame[]): Entry[] => games.map(({ start, name }) => ({ bindings: { press: { type: 'game', param: start, name } } }));

/** How many pages of keys there are. The first key leads back, and with more pages the last one leads on. */
export function sheetPages(count: number): number { return count <= 14 ? 1 : Math.ceil(count / 13); }

/** The profile with the sheet on its keys. Everything else works as before. */
export function sheetView(profile: Profile, kind: SheetKind, page: number, { windows, clips, games }: SheetThings): Profile {
  const isKey = (control: string) => control.startsWith('button-');
  const others = <T>(items: Record<string, T>) => Object.fromEntries(Object.entries(items).filter(([control]) => !isKey(control)));
  const entries = kind === 'windows' ? windowEntries(windows) : kind === 'games' ? gameEntries(games) : clipEntries(clips);
  const pages = sheetPages(entries.length);
  const [back, ...free] = keysInOrder(turnOf(profile, 'keys'));
  const forward = pages > 1 ? free.pop() : undefined;
  const at = page % pages;
  const shown = entries.slice(at * free.length, (at + 1) * free.length);
  const bindings: Record<string, Bindings> = { ...others(profile.bindings), [back]: { press: { type: 'page', param: PARENT_PAGE } } };
  const looks: Record<string, KeyLook> = others(profile.looks);
  shown.forEach((entry, index) => { bindings[free[index]] = entry.bindings; if (entry.look) looks[free[index]] = entry.look; });
  if (forward) { bindings[forward] = { press: { type: 'page', param: 'next' } }; looks[forward] = { label: `${at + 1} / ${pages}` }; }
  if (!shown.length) looks[free[6]] = { label: kind === 'windows' ? t('Brak okien') : kind === 'games' ? t('Brak gier') : t('Jeszcze nic'), place: 'middle' };
  return { ...profile, bindings, looks };
}
