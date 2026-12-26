import type { Action } from './types.ts';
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
  /** The dark half of blinking. */
  dim?: boolean;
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
export function clock(now: number, style?: string, half = false): Widget {
  const date = new Date(now);
  const hours = date.getHours();
  const time = `${half ? hours % 12 || 12 : two(hours)}:${two(date.getMinutes())}`;
  const part = half ? { detail: hours < 12 ? 'AM' : 'PM' } : {};
  if (style === CLOCK_STYLES[1]) return { label: '', value: `${time}:${two(date.getSeconds())}`, ...part };
  if (style === CLOCK_STYLES[2]) return { label: '', value: time, ...part };
  const day = date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  return { label: date.toLocaleDateString(locale(), { weekday: 'short' }), value: time, detail: half ? `${day}, ${part.detail}` : day };
}

/** A running or paused timer, or a stopwatch. A missing one has not started. */
export interface TimerState {
  /** Counted before the last start, in milliseconds. */
  elapsed: number;
  /** Time of the last start. Missing while paused. */
  since?: number;
  /** The end was already announced. */
  rung?: boolean;
}

/** Minutes, or minutes and seconds as `1:30`. Nothing when it is not a time. The same is in `plan.rs`. */
export function timerSeconds(param = ''): number | undefined {
  const [, minutes, seconds = '0'] = /^(\d+)(?::(\d+))?$/.exec(param.trim()) ?? [];
  const all = Number(minutes) * 60 + Number(seconds);
  return Number(seconds) < 60 && all >= 1 && all <= LONGEST_TIMER ? all : undefined;
}
export const LONGEST_TIMER = 599 * 60 + 59;
export const timerParam = (seconds: number) => seconds % 60 ? `${Math.floor(seconds / 60)}:${two(seconds % 60)}` : String(seconds / 60);

export const timerLength = (action: Action) => action.type === 'timer' ? (timerSeconds(action.param) ?? NaN) * 1000 : Infinity;
const elapsedAt = (state: TimerState | undefined, now: number) => (state?.elapsed ?? 0) + (state?.since === undefined ? 0 : Math.max(0, now - state.since));
export const isOver = (action: Action, state: TimerState | undefined, now: number) => state !== undefined && elapsedAt(state, now) >= timerLength(action);

/** A press starts and pauses. After the end it brings back the full time. */
export function pressTimer(action: Action, state: TimerState | undefined, now: number, reset: boolean): TimerState | undefined {
  if (reset || isOver(action, state, now)) return undefined;
  if (state?.since !== undefined) return { elapsed: elapsedAt(state, now) };
  return { elapsed: state?.elapsed ?? 0, since: now };
}

export function duration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

export function timer(action: Action, state: TimerState | undefined, now: number): Widget {
  const elapsed = elapsedAt(state, now);
  const detail = state ? undefined : 'Start';
  const paused = state !== undefined && state.since === undefined;
  const named = (name: string) => paused ? { label: t('Pauza'), state: true } : { label: name };
  if (action.type === 'stopwatch') return { ...named(t('Stoper')), value: duration(Math.floor(elapsed / 1000)), detail };
  const length = timerLength(action);
  if (!(length > 0)) return { label: t('Minutnik'), value: '–' };
  if (isOver(action, state, now)) return { label: t('Koniec'), state: true, value: '00:00', fraction: 0, alert: true, dim: Math.floor(now / 500) % 2 === 1 };
  // The full time stays for the first second, and zero comes together with the sound.
  const left = Math.ceil((length - elapsed) / 1000);
  // The bar moves with the seconds, so the screen is sent once a second.
  return { ...named(t('Minutnik')), value: duration(left), detail, fraction: left * 1000 / length };
}
