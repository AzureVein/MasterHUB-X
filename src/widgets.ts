import type { Action } from './types.ts';
import type { WeatherIcon } from './weather.ts';
import { currentLanguage, locale, t } from './i18n.ts';

/** What a screen shows instead of an icon: a gauge, a clock or a timer. */
export interface Widget {
  label: string;
  value: string;
  unit?: string;
  /** Smaller text under the value. */
  detail?: string;
  /** Filled part of the bar, 0 to 1. */
  fraction?: number;
  /** The label tells the state, so a name typed by the user does not replace it. */
  state?: boolean;
  /** Too high, or time is up. */
  alert?: boolean;
  /** Not too high yet, but close. */
  warn?: boolean;
  /** Names and values one under another, instead of one value. */
  rows?: [string, string][];
  /** The dark half of blinking. */
  dim?: boolean;
  /** One more line, only for the dial. */
  more?: string;
  /** A long label is cut and not wrapped. */
  oneLine?: boolean;
  /** Stands before the value. */
  icon?: WeatherIcon;
}

export interface Reading { value: number; of?: number }
export type Readings = Partial<Record<Metric, Reading | null>>;

/** Names are shared with `Metric` in crates/system-readings-windows. The second name fits on a key. */
export const METRICS = {
  cpu: ['Użycie procesora', 'CPU'], cpuTemp: ['Temperatura procesora', 'CPU'], cpuClock: ['Taktowanie procesora', 'CPU'],
  gpu: ['Użycie karty graficznej', 'GPU'], gpuTemp: ['Temperatura karty graficznej', 'GPU'], gpuMemory: ['Pamięć karty graficznej', 'VRAM'],
  ram: ['Pamięć RAM', 'RAM'],
  disk: ['Użycie dysku', 'Dysk'], diskRead: ['Odczyt z dysku', 'Odczyt'], diskWrite: ['Zapis na dysk', 'Zapis'], diskFree: ['Wolne miejsce na dysku systemu', 'Wolne'],
  download: ['Pobieranie z sieci', 'Pobieranie'], upload: ['Wysyłanie do sieci', 'Wysyłanie'],
  battery: ['Bateria', 'Bateria'], uptime: ['Czas od uruchomienia', 'Działa'],
} as const satisfies Record<string, [string, string]>;
export type Metric = keyof typeof METRICS;
export const isMetric = (value?: string): value is Metric => value !== undefined && Object.hasOwn(METRICS, value);

/** What a key with several gauges goes through at first. */
export const GAUGE_SET: Metric[] = ['cpu', 'gpu', 'ram'];
export function gaugeSet(param = ''): Metric[] {
  const chosen = [...new Set(param.split(/\s+/))].filter(isMetric);
  return chosen.length ? chosen : GAUGE_SET;
}

const HOT = 90;
const FULL = 0.9;
const GIGABYTE = 1024 ** 3;

const decimal = (text: string) => currentLanguage() === 'pl' ? text.replace('.', ',') : text;
/** Two or three digits, so the text does not jump in size. */
const short = (value: number) => decimal(value < 10 ? value.toFixed(1) : String(Math.round(value)));
const two = (value: number) => String(value).padStart(2, '0');

function speed(bytes: number): [string, string] {
  return bytes < 1_000_000 ? [String(Math.round(bytes / 1000)), 'kB/s'] : [short(bytes / 1_000_000), 'MB/s'];
}

/** Which number is the large one. `both` adds the other one under it. */
export type GaugeFormat = 'percent' | 'value' | 'both';
/** Gauges that know the whole, with what they show at first. */
export const GAUGE_FORMATS: Partial<Record<Metric, GaugeFormat>> = { ram: 'both', gpuMemory: 'both', diskFree: 'value', download: 'value', upload: 'value' };

export function gauge(metric: Metric, reading?: Reading | null, format = GAUGE_FORMATS[metric]): Widget {
  const label = t(METRICS[metric][1]);
  if (!reading) return { label, value: '–' };
  const { value, of } = reading;
  const inPercent = format === 'percent' || format === 'both';
  const share = of ? value / of : value / 100;
  switch (metric) {
    case 'cpu': case 'gpu': case 'disk': return { label, value: String(Math.round(value)), unit: '%', fraction: share, alert: share >= FULL };
    case 'battery': return { label, value: String(Math.round(value)), unit: '%', fraction: share, alert: value <= 15 };
    case 'cpuTemp': case 'gpuTemp': return { label, value: String(Math.round(value)), unit: '°C', fraction: share, alert: value >= HOT };
    case 'cpuClock': return { label, value: decimal(value.toFixed(1)), unit: 'GHz' };
    case 'ram': case 'gpuMemory': case 'diskFree': {
      const [part, whole] = [short(value / GIGABYTE), short(of! / GIGABYTE)];
      const state = { label, fraction: share, alert: metric === 'diskFree' ? share <= 1 - FULL : share >= FULL };
      if (!inPercent) return { ...state, value: part, unit: 'GB', detail: t('z {0} GB', whole) };
      return { ...state, value: String(Math.round(share * 100)), unit: '%', detail: format === 'both' ? t('{0} z {1} GB', part, whole) : undefined };
    }
    case 'uptime': {
      const minutes = Math.floor(value / 60);
      const days = Math.floor(minutes / 1440);
      return { label, value: `${Math.floor(minutes / 60) % 24}:${two(minutes % 60)}`, unit: days ? `+ ${days} d` : 'h' };
    }
    default: {
      const [text, unit] = speed(value);
      if (!inPercent) return { label, value: text, unit };
      if (!of) return { label, value: '–' };
      return { label, value: share < 0.1 ? short(share * 100) : String(Math.round(share * 100)), unit: '%', detail: format === 'both' ? `${text} ${unit}` : undefined, fraction: share };
    }
  }
}

export const CLOCK_STYLES = ['Godzina i data', 'Godzina z sekundami', 'Sama godzina'];
/** With `half` the clock has 12 hours, and AM or PM goes to the small text, where every screen has room for it. */
export function clock(now: number, style?: string, half = false, zone?: string): Widget {
  const date = zone ? timeIn(zone, now) : new Date(now);
  const hours = date.getHours();
  const time = `${half ? hours % 12 || 12 : two(hours)}:${two(date.getMinutes())}`;
  const part = half ? { detail: hours < 12 ? 'AM' : 'PM' } : {};
  const city = zone ? zoneCity(zone) : '';
  if (style === CLOCK_STYLES[1]) return { label: city, value: `${time}:${two(date.getSeconds())}`, ...part };
  if (style === CLOCK_STYLES[2]) return { label: city, value: time, ...part };
  const day = date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  if (zone) return { label: city, value: time, detail: `${date.toLocaleDateString(locale(), { weekday: 'short' })}${half ? `, ${part.detail}` : ` ${date.getDate()}`}`, oneLine: true };
  return { label: date.toLocaleDateString(locale(), { weekday: 'short' }), value: time, detail: half ? `${day}, ${part.detail}` : day };
}

/** Two places at once. `name` replaces the name of the first one. */
export function twoClocks(now: number, style: string | undefined, half: boolean, zone: string | undefined, zone2: string): Widget {
  const at = (place?: string) => { const { value, detail } = clock(now, style === CLOCK_STYLES[1] ? style : CLOCK_STYLES[2], half, place); return detail ? `${value} ${detail}` : value; };
  const day = (place?: string) => { const date = place ? timeIn(place, now) : new Date(now); return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()); };
  const apart = Math.round((day(zone2) - day(zone)) / 86_400_000);
  const first = at(zone);
  return { label: '', value: first, rows: [[zone ? zoneCity(zone) : t('Tutaj'), first], [`${zoneCity(zone2)}${apart ? ` ${apart > 0 ? '+' : '−'}${Math.abs(apart)}` : ''}`, at(zone2)]] };
}

/** The clock of another place, as a date with the hours of that place. */
function timeIn(zone: string, now: number): Date {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}
export function isZone(zone: string): boolean {
  try { return Boolean(new Intl.DateTimeFormat('en-US', { timeZone: zone })); } catch { return false; }
}
/** `America/New_York` as `New York`. */
export const zoneCity = (zone: string) => zone.split('/').pop()!.replaceAll('_', ' ');

/** Which part of the Pomodoro goes on. `done` counts the finished times of work since the last long break. */
export interface Phase { kind: 'work' | 'short' | 'long'; done: number }

/** Minutes of work, of a break and of the long break, and how many times the work comes before the long one. The limits are in `plan.rs` as well. */
export const POMODORO = [25, 5, 15, 4];
export const POMODORO_LIMITS = [180, 60, 120, 12];
export function pomodoroParts(param = ''): number[] {
  const numbers = param.trim().split(/\s+/).map(Number);
  return POMODORO.map((usual, index) => Number.isInteger(numbers[index]) && numbers[index] >= 1 && numbers[index] <= POMODORO_LIMITS[index] ? numbers[index] : usual);
}
export function nextPhase(param: string | undefined, { kind, done }: Phase = { kind: 'work', done: 0 }): Phase {
  if (kind === 'long') return { kind: 'work', done: 0 };
  if (kind === 'short') return { kind: 'work', done };
  return { kind: done + 1 >= pomodoroParts(param)[3] ? 'long' : 'short', done: done + 1 };
}

/** A running or paused timer, or a stopwatch. A missing one has not started. */
export interface TimerState {
  /** Counted before the last start, in milliseconds. */
  elapsed: number;
  /** Time of the last start. Missing while paused. */
  since?: number;
  /** The end was already announced. */
  rung?: boolean;
  /** Only for the Pomodoro. */
  phase?: Phase;
}

/** Minutes, or minutes and seconds as `1:30`. Nothing when it is not a time. The same is in `plan.rs`. */
export function timerSeconds(param = ''): number | undefined {
  const [, minutes, seconds = '0'] = /^(\d+)(?::(\d+))?$/.exec(param.trim()) ?? [];
  const all = Number(minutes) * 60 + Number(seconds);
  return Number(seconds) < 60 && all >= 1 && all <= LONGEST_TIMER ? all : undefined;
}
export const LONGEST_TIMER = 599 * 60 + 59;
export const timerParam = (seconds: number) => seconds % 60 ? `${Math.floor(seconds / 60)}:${two(seconds % 60)}` : String(seconds / 60);

export function timerLength(action: Action, state?: TimerState): number {
  if (action.type === 'pomodoro') return pomodoroParts(action.param)[['work', 'short', 'long'].indexOf(state?.phase?.kind ?? 'work')] * 60_000;
  return action.type === 'timer' ? (timerSeconds(action.param) ?? NaN) * 1000 : Infinity;
}
const elapsedAt = (state: TimerState | undefined, now: number) => (state?.elapsed ?? 0) + (state?.since === undefined ? 0 : Math.max(0, now - state.since));
export const isOver = (action: Action, state: TimerState | undefined, now: number) => state !== undefined && elapsedAt(state, now) >= timerLength(action, state);

/** A press starts and pauses. After the end it brings back the full time, and the Pomodoro goes on to the next part. */
export function pressTimer(action: Action, state: TimerState | undefined, now: number, reset: boolean): TimerState | undefined {
  if (reset) return undefined;
  const phase = state?.phase ? { phase: state.phase } : {};
  if (isOver(action, state, now)) return action.type === 'pomodoro' ? { elapsed: 0, since: now, phase: nextPhase(action.param, state?.phase) } : undefined;
  if (state?.since !== undefined) return { ...phase, elapsed: elapsedAt(state, now) };
  return { ...phase, elapsed: state?.elapsed ?? 0, since: now };
}

export function duration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

/** What comes after the part that has just ended. */
export const phaseEnd = (action: Action, state?: TimerState) => nextPhase(action.param, state?.phase).kind === 'work' ? t('Do pracy') : t('Przerwa');

export function timer(action: Action, state: TimerState | undefined, now: number): Widget {
  const elapsed = elapsedAt(state, now);
  const detail = state ? undefined : 'Start';
  const paused = state !== undefined && state.since === undefined;
  const named = (name: string) => paused ? { label: t('Pauza'), state: true } : { label: name };
  if (action.type === 'stopwatch') return { ...named(t('Stoper')), value: duration(Math.floor(elapsed / 1000)), detail };
  const length = timerLength(action, state);
  if (!(length > 0)) return { label: t('Minutnik'), value: '–' };
  if (isOver(action, state, now)) return { label: action.type === 'pomodoro' ? phaseEnd(action, state) : t('Koniec'), state: true, value: '00:00', fraction: 0, alert: true, dim: Math.floor(now / 500) % 2 === 1 };
  // The full time stays for the first second, and zero comes together with the sound.
  const left = Math.ceil((length - elapsed) / 1000);
  // The bar moves with the seconds, so the screen is sent once a second.
  const rest = { value: duration(left), detail, fraction: left * 1000 / length };
  if (action.type !== 'pomodoro') return { ...named(t('Minutnik')), ...rest };
  if (!state) return { label: 'Pomodoro', ...rest };
  const { kind, done } = state.phase ?? { kind: 'work', done: 0 };
  const name = kind === 'work' ? t('Skupienie') : kind === 'long' ? t('Długa przerwa') : t('Przerwa');
  return { label: paused ? t('Pauza') : name, state: true, ...rest, detail: kind === 'work' ? t('{0} z {1}', done + 1, pomodoroParts(action.param)[3]) : paused ? name : undefined };
}
