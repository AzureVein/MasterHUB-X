import type { Song } from './useSurroundings.ts';
import { locale } from './i18n.ts';
import { METRICS, clock, CLOCK_STYLES, gauge, isMetric, type Metric, type Readings } from './widgets.ts';

/** Names in brackets that a text on a screen may have, with what the menu calls them. The idea comes from HubDeck (see THIRD_PARTY_NOTICES.md). */
export const LIVE_NAMES: [string, string][] = [
  ['time', 'Godzina'], ['date', 'Data'], ['song', 'Tytuł utworu'], ['artist', 'Wykonawca'], ['app', 'Aktywny program'],
  ...Object.entries(METRICS).map(([id, [name]]): [string, string] => [id, name]),
];
const NAMES = /\{([a-zA-Z]+)\}/g;
const known = (name: string) => LIVE_NAMES.some(([id]) => id === name);
/** Which values the texts need. */
export const liveNames = (texts: (string | undefined)[]): string[] => [...new Set(texts.flatMap((text) => [...(text ?? '').matchAll(NAMES)].map(([, name]) => name).filter(known)))];

export interface LiveValues { now: number; half: boolean; song?: Song; /** The program in front. */ app?: string; readings: Readings }

function valueOf(name: string, { now, half, song, app, readings }: LiveValues): string {
  if (isMetric(name)) { const { value, unit = '' } = gauge(name as Metric, readings[name as Metric]); return value === '–' ? value : unit === '%' || unit === '°C' ? `${value}${unit}` : `${value} ${unit}`; }
  if (name === 'time') { const { value, detail } = clock(now, CLOCK_STYLES[2], half); return detail ? `${value} ${detail}` : value; }
  if (name === 'date') return new Date(now).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  return (name === 'song' ? song?.title : name === 'artist' ? song?.artist : app) || '–';
}

/** A name that is not known stays as it was typed. */
export const fillText = (text: string, values: LiveValues) => text.replace(NAMES, (all, name: string) => known(name) ? valueOf(name, values) : all);
