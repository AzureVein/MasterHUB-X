import type { Action } from './types.ts';

/** Settings of the actions for windows. The same texts are in crates/action-engine/src/windows.rs. */
export const PLACES = ['Lewa połowa', 'Prawa połowa', 'Górna połowa', 'Dolna połowa', 'Lewa górna ćwiartka', 'Prawa górna ćwiartka', 'Lewa dolna ćwiartka', 'Prawa dolna ćwiartka',
  'Lewa 1/3', 'Środkowa 1/3', 'Prawa 1/3', 'Lewe 2/3', 'Prawe 2/3', 'Środek ekranu', 'Cały ekran', 'Następny ekran', 'Schowaj okno'];
/** The same places, short enough for a key. */
const ON_KEYS = ['Lewa 1/2', 'Prawa 1/2', 'Góra', 'Dół', 'Lewa góra', 'Prawa góra', 'Lewy dół', 'Prawy dół', 'Lewa 1/3', 'Środek 1/3', 'Prawa 1/3', 'Lewe 2/3', 'Prawe 2/3', 'Środek', 'Cały ekran', 'Nast. ekran', 'Schowaj'];
export const placeOnKey = (place = '') => ON_KEYS[Math.max(0, PLACES.indexOf(place))];
export const LEAVE_WAYS = ['Wyłącz', 'Uruchom ponownie', 'Wyloguj'];
export const OTHERS = ['Zostaw pozostałe', 'Schowaj pozostałe'];

/** Parts of the width and of the height. */
export const WHOLE = 10_000;
/** Left, top, width and height. */
export type Area = [number, number, number, number];
export const FULL: Area = [0, 0, WHOLE, WHOLE];
/** A smaller part would be only a few pixels. */
const LEAST = 100;

/** The program of a window. The keys of a sheet have it in the second line, after the number of the window. */
export function programOfWindow(param = ''): string | undefined {
  const [first, second] = param.split('\n');
  return (first.startsWith('#') ? second : first)?.trim() || undefined;
}

export interface Part { /** Number of a screen, or a program. */ source: string; area: Area }
export function readPart(param = ''): Part {
  const [source, numbers = ''] = param.split('\n');
  const area = numbers.split(' ').map(Number);
  return { source: source.trim(), area: area.length === 4 && area.every(Number.isInteger) ? area as Area : FULL };
}
export const partText = ({ source, area }: Part) => `${source}\n${area.join(' ')}`;
export const isScreen = (source: string) => /^\d+$/.test(source);

/** The area between two points, given as parts of the picture from 0 to 1. */
export function between([x1, y1]: [number, number], [x2, y2]: [number, number]): Area | null {
  const at = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * WHOLE);
  const [left, top] = [at(Math.min(x1, x2)), at(Math.min(y1, y2))];
  const [width, height] = [at(Math.max(x1, x2)) - left, at(Math.max(y1, y2)) - top];
  return width < LEAST || height < LEAST ? null : [left, top, width, height];
}

export interface WindowSet { others: string; lines: string[] }
export function readSet(param = ''): WindowSet {
  const [others, ...lines] = param.split('\n');
  return { others: OTHERS.includes(others) ? others : OTHERS[0], lines: lines.filter(Boolean) };
}
export const setText = ({ others, lines }: WindowSet) => [others, ...lines].join('\n');
/** What the list says about a kept window. */
export function keptWindow(line: string): { program: string; screen: string } {
  const [program, screen = ''] = line.split('\t');
  return { program, screen };
}

export interface OpenWindow { id: string; program: string; title: string }
export interface Clip { kind: 'text' | 'link' | 'files' | 'picture'; title: string; picture: string | null; /** It stays when new things come. */ pinned?: boolean }

/** Windows that stay keep their keys, so that nothing moves under a finger. */
export function sameOrder(old: OpenWindow[], now: OpenWindow[]): OpenWindow[] {
  return [...old.flatMap(({ id }) => now.find((window) => window.id === id) ?? []), ...now.filter(({ id }) => !old.some((window) => window.id === id))];
}

export const hasPicture = (action?: Action) => action?.type === 'windowView' || action?.type === 'screenPart';
