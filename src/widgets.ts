import type { Action } from './types.ts';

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

/** Two or three digits, so the text does not jump in size. */
const short = (value: number) => (value < 10 ? value.toFixed(1) : String(Math.round(value))).replace('.', ',');
const two = (value: number) => String(value).padStart(2, '0');

function speed(bytes: number): [string, string] {
  return bytes < 1_000_000 ? [String(Math.round(bytes / 1000)), 'kB/s'] : [short(bytes / 1_000_000), 'MB/s'];
}

export function gauge(metric: Metric, reading?: Reading | null): Widget {
  const label = METRICS[metric][1];
  if (!reading) return { label, value: '–' };
  const { value, of } = reading;
  const share = of ? value / of : value / 100;
  switch (metric) {
    case 'cpu': case 'gpu': case 'disk': return { label, value: String(Math.round(value)), unit: '%', fraction: share, alert: share >= FULL };
    case 'battery': return { label, value: String(Math.round(value)), unit: '%', fraction: share, alert: value <= 15 };
    case 'cpuTemp': case 'gpuTemp': return { label, value: String(Math.round(value)), unit: '°C', fraction: share, alert: value >= HOT };
    case 'cpuClock': return { label, value: value.toFixed(1).replace('.', ','), unit: 'GHz' };
    case 'ram': case 'gpuMemory': return { label, value: String(Math.round(share * 100)), unit: '%', detail: `${short(value / GIGABYTE)} z ${short(of! / GIGABYTE)} GB`, fraction: share, alert: share >= FULL };
    case 'diskFree': return { label, value: String(Math.round(value / GIGABYTE)), unit: 'GB', detail: `z ${Math.round(of! / GIGABYTE)} GB`, fraction: share, alert: share <= 1 - FULL };
    case 'uptime': {
      const minutes = Math.floor(value / 60);
      const days = Math.floor(minutes / 1440);
      return { label, value: `${Math.floor(minutes / 60) % 24}:${two(minutes % 60)}`, unit: days ? `+ ${days} d` : 'h' };
    }
    default: {
      const [text, unit] = speed(value);
      return { label, value: text, unit };
    }
  }
}

export const CLOCK_STYLES = ['Godzina i data', 'Godzina z sekundami', 'Sama godzina'];
export function clock(now: number, style?: string): Widget {
  const date = new Date(now);
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (style === CLOCK_STYLES[1]) return { label: '', value: `${time}:${two(date.getSeconds())}` };
  if (style === CLOCK_STYLES[2]) return { label: '', value: time };
  return { label: date.toLocaleDateString('pl-PL', { weekday: 'short' }), value: time, detail: date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) };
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

export const timerLength = (action: Action) => action.type === 'timer' ? Number(action.param) * 60_000 : Infinity;
const elapsedAt = (state: TimerState | undefined, now: number) => (state?.elapsed ?? 0) + (state?.since === undefined ? 0 : Math.max(0, now - state.since));
export const isOver = (action: Action, state: TimerState | undefined, now: number) => state !== undefined && elapsedAt(state, now) >= timerLength(action);

/** A press starts and pauses. After the end it brings back the full time. */
export function pressTimer(action: Action, state: TimerState | undefined, now: number, reset: boolean): TimerState | undefined {
  if (reset || isOver(action, state, now)) return undefined;
  if (state?.since !== undefined) return { elapsed: elapsedAt(state, now) };
  return { elapsed: state?.elapsed ?? 0, since: now };
}

function duration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

export function timer(action: Action, state: TimerState | undefined, now: number): Widget {
  const elapsed = elapsedAt(state, now);
  const detail = state ? undefined : 'Start';
  const paused = state !== undefined && state.since === undefined;
  const named = (name: string) => paused ? { label: 'Pauza', state: true } : { label: name };
  if (action.type === 'stopwatch') return { ...named('Stoper'), value: duration(Math.floor(elapsed / 1000)), detail };
  const length = timerLength(action);
  if (!(length > 0)) return { label: 'Minutnik', value: '–' };
  if (isOver(action, state, now)) return { label: 'Koniec', state: true, value: '00:00', fraction: 0, alert: true, dim: Math.floor(now / 500) % 2 === 1 };
  // The full time stays for the first second, and zero comes together with the sound.
  const left = Math.ceil((length - elapsed) / 1000);
  // The bar moves with the seconds, so the screen is sent once a second.
  return { ...named('Minutnik'), value: duration(left), detail, fraction: left * 1000 / length };
}
