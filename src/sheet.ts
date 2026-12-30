import { t } from './i18n.ts';
import { PARENT_PAGE } from './keyPages.ts';
import { programName } from './model.ts';
import { turnOf } from './orientation.ts';
import { controlsIn, moduleWith } from './units.ts';
import type { InstalledGame } from './lib.ts';
import type { Bindings, IconShape, KeyLook, Profile } from './types.ts';
import type { BrowserTab, Clip, OpenWindow } from './windows.ts';

/** What takes all keys for a while. */
export type SheetKind = 'windows' | 'clips' | 'games' | 'tabs';
export interface SheetThings { windows: OpenWindow[]; clips: Clip[]; games: InstalledGame[]; tabs?: BrowserTab[] }
/** What the window has to know about the list on the keys. */
export interface OpenSheet { kind: SheetKind; page: number; pages: number; close: () => void }
export const SHEET_NAMES: Record<SheetKind, string> = { windows: 'Otwarte okna', clips: 'Ostatnio skopiowane', games: 'Gry', tabs: 'Karty przeglądarki' };
const [COLUMNS, ROWS] = [5, 3];
/** `trash-can` of Font Awesome Free. */
const CLEAR: IconShape = { name: 'trash-can', width: 448, height: 512, path: 'M136.7 5.9C141.1-7.2 153.3-16 167.1-16l113.9 0c13.8 0 26 8.8 30.4 21.9L320 32 416 32c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 96C14.3 96 0 81.7 0 64S14.3 32 32 32l96 0 8.7-26.1zM32 144l384 0 0 304c0 35.3-28.7 64-64 64L96 512c-35.3 0-64-28.7-64-64l0-304zm88 64c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24z' };

/** The keys as they are read, from the upper left one, for each turn of the module. */
export function keysInOrder(turn: number, module = 'keys'): string[] {
  const keys = controlsIn(module);
  const across = turn % 180 === 0;
  const [width, height] = across ? [COLUMNS, ROWS] : [ROWS, COLUMNS];
  return Array.from({ length: width * height }, (_, index) => {
    const [x, y] = [index % width, Math.floor(index / width)];
    const [column, row] = turn === 90 ? [y, ROWS - 1 - x] : turn === 180 ? [COLUMNS - 1 - x, ROWS - 1 - y] : turn === 270 ? [COLUMNS - 1 - y, x] : [x, y];
    return keys[row * COLUMNS + column];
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

/** The frame of a copied thing that stays on the list, and of a tab that is open now. */
const PINNED = '#a98bff';
const clipEntries = (clips: Clip[]): Entry[] => clips.map(({ pinned }, index) => ({ bindings: { press: { type: 'clips', param: String(index) }, hold: { type: 'clips', param: `${index}\npin` } }, ...(pinned ? { look: { frame: PINNED } } : {}) }));

/** The last line tells that the window shows this tab, so its picture is live. */
const tabEntries = (tabs: BrowserTab[]): Entry[] => tabs.map(({ id, program, title, active }) => ({
  bindings: { press: { type: 'tabs', param: `${id}\n${program}${active ? '\nactive' : ''}`, name: title.slice(0, 24) || programName(program) }, hold: { type: 'tabs', param: `${id}\nclose` } }, ...(active ? { look: { frame: PINNED } } : {}),
}));

const gameEntries = (games: InstalledGame[]): Entry[] => games.map(({ start, name }) => ({ bindings: { press: { type: 'game', param: start, name } } }));

/** How many pages of keys there are. The first key leads back, and with more pages the last one leads on. `taken` are keys with functions of their own. */
export function sheetPages(count: number, taken = 0): number { return count <= 14 - taken ? 1 : Math.ceil(count / (13 - taken)); }

/** The profile with the sheet on its keys. Everything else works as before. */
export function sheetView(profile: Profile, kind: SheetKind, page: number, { windows, clips, games, tabs = [] }: SheetThings, module = 'keys'): Profile {
  const isKey = (control: string) => moduleWith(control) === module;
  const others = <T>(items: Record<string, T>) => Object.fromEntries(Object.entries(items).filter(([control]) => !isKey(control)));
  const entries = kind === 'windows' ? windowEntries(windows) : kind === 'games' ? gameEntries(games) : kind === 'tabs' ? tabEntries(tabs) : clipEntries(clips);
  const clears = kind === 'clips' && clips.length > 0;
  const pages = sheetPages(entries.length, clears ? 1 : 0);
  const [back, ...free] = keysInOrder(turnOf(profile, module), module);
  // In the lower right corner, with the way to the next page beside it.
  const clear = clears ? free.pop() : undefined;
  const forward = pages > 1 ? free.pop() : undefined;
  const at = page % pages;
  const shown = entries.slice(at * free.length, (at + 1) * free.length);
  const bindings: Record<string, Bindings> = { ...others(profile.bindings), [back]: { press: { type: 'page', param: PARENT_PAGE } } };
  const looks: Record<string, KeyLook> = others(profile.looks);
  shown.forEach((entry, index) => { bindings[free[index]] = entry.bindings; if (entry.look) looks[free[index]] = entry.look; });
  if (forward) { bindings[forward] = { press: { type: 'page', param: 'next' } }; looks[forward] = { label: `${at + 1} / ${pages}` }; }
  if (clear) { bindings[clear] = { press: { type: 'clips', param: 'clear', name: t('Wyczyść') } }; looks[clear] = { show: { type: 'icon', ...CLEAR } }; }
  if (!shown.length) looks[free[6]] = { label: kind === 'windows' ? t('Brak okien') : kind === 'tabs' ? t('Brak kart') : kind === 'games' ? t('Brak gier') : t('Jeszcze nic'), place: 'middle' };
  return { ...profile, bindings, looks };
}
