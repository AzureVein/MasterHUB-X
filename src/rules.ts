import { hasLevel, STEP_ACTIONS } from './macros.ts';
import { ACTIONS, actionTitle, paramText, programName, type NameLookup } from './model.ts';
import { METRICS, isMetric, type Metric, type Reading } from './widgets.ts';
import type { ActionType, Rule, RuleWhen } from './types.ts';
import { locale, t } from './i18n.ts';

export const RULE_LIMIT = 50;
/** A rule has no control that could be turned or held, so it can do the same as a macro, or start one. */
export const RULE_ACTIONS: ActionType[] = ['macro', ...STEP_ACTIONS];

/** Names are shared with `ProgramState` in crates/action-engine. */
export const PROGRAM_STATES = { front: 'Przejście do programu', notFront: 'Wyjście z programu', started: 'Uruchomienie programu', closed: 'Zamknięcie programu' } as const;
/** Names are shared with `ObsEvent`. */
export const OBS_EVENTS = {
  recordStarted: 'Rozpoczęcie nagrywania', recordPaused: 'Wstrzymanie nagrywania', recordStopped: 'Zakończenie nagrywania', losing: 'Gubienie klatek',
  streamStarted: 'Rozpoczęcie transmisji', streamStopped: 'Zakończenie transmisji',
  cameraStarted: 'Włączenie kamery wirtualnej', cameraStopped: 'Wyłączenie kamery wirtualnej',
  scene: 'Włączenie sceny', connected: 'Nawiązanie połączenia z OBS', disconnected: 'Utrata połączenia z OBS',
} as const;

interface Limit { unit: string; /** How many of the raw units, for example bytes, are in one shown. */ factor: number; /** Percent of the whole. */ share?: boolean; above: boolean; limit: number }
const percent = (limit: number, above = true, share?: boolean): Limit => ({ unit: '%', factor: 1, above, limit, ...(share ? { share } : {}) });
const speed: Limit = { unit: 'MB/s', factor: 1_000_000, above: true, limit: 50 };
/** The unit of each reading, and what a new rule starts from. */
export const LIMITS: Record<Metric, Limit> = {
  cpu: percent(90), cpuTemp: { unit: '°C', factor: 1, above: true, limit: 90 }, cpuClock: { unit: 'GHz', factor: 1, above: true, limit: 4 },
  gpu: percent(90), gpuTemp: { unit: '°C', factor: 1, above: true, limit: 85 }, gpuMemory: percent(90, true, true),
  ram: percent(90, true, true), disk: percent(95), diskRead: speed, diskWrite: speed,
  diskFree: { unit: 'GB', factor: 1024 ** 3, above: false, limit: 20 }, download: speed, upload: speed,
  battery: percent(20, false), uptime: { unit: 'h', factor: 3600, above: true, limit: 4 },
};
/** Seconds. */
export const HOLDS = [0, 5, 10, 30, 60, 300, 600];
export const WEEK = [1, 2, 3, 4, 5, 6, 7];
export const LARGEST_LIMIT = 100_000;

export function newWhen(type: RuleWhen['type']): RuleWhen {
  switch (type) {
    case 'program': return { type, program: '', state: 'front' };
    case 'time': return { type, minute: 8 * 60, days: [...WEEK] };
    case 'reading': return newReading('cpu');
    case 'obs': return { type, event: 'recordStarted' };
  }
}
export const newReading = (metric: Metric, seconds = 10): RuleWhen => ({ type: 'reading', metric, above: LIMITS[metric].above, limit: LIMITS[metric].limit, seconds });

export const timeText = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export function readTime(text: string): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(text);
  const minute = match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  return minute >= 0 && minute < 1440 ? minute : null;
}
/** Accepts a decimal comma. */
export function readLimit(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() && value >= 0 && value <= LARGEST_LIMIT ? value : null;
}
export const numberText = (value: number) => value.toLocaleString(locale(), { useGrouping: false, maximumFractionDigits: 2 });

/** 5 January 2026 was a Monday. */
export const dayName = (day: number, weekday: 'short' | 'long' = 'short') => new Date(2026, 0, 4 + day).toLocaleDateString(locale(), { weekday });
export function daysText(days: number[]): string {
  if (days.length === 7) return t('codziennie');
  if (days.join() === '1,2,3,4,5') return t('w dni robocze');
  if (days.join() === '6,7') return t('w weekendy');
  return days.map((day) => dayName(day)).join(', ');
}
export const holdText = (seconds: number) => seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;

export function whenText(when: RuleWhen): string {
  switch (when.type) {
    case 'program': return when.program ? `${t(PROGRAM_STATES[when.state])}: ${programName(when.program)}` : t(PROGRAM_STATES[when.state]);
    case 'time': return [timeText(when.minute), daysText(when.days)].filter(Boolean).join(', ');
    case 'reading': return `${t(METRICS[when.metric][0])} ${when.above ? '>' : '<'} ${numberText(when.limit)} ${LIMITS[when.metric].unit}`;
    case 'obs': return when.event === 'scene' && when.scene ? `${t(OBS_EVENTS.scene)}: ${when.scene}` : when.event === 'connected' || when.event === 'disconnected' ? t(OBS_EVENTS[when.event]) : `OBS: ${t(OBS_EVENTS[when.event])}`;
  }
}

export function thenText({ action, level }: Rule, names: NameLookup): string {
  if (!action) return t('Wybierz akcję');
  const detail = [paramText(action, names), level === undefined ? undefined : `${level}%`].filter(Boolean).join(', ');
  return detail ? `${actionTitle(action)}: ${detail}` : actionTitle(action);
}

/** What is still missing in the event, or null. */
export function whenProblem(when: RuleWhen): string | null {
  if (when.type === 'program' && !when.program) return t('Wybierz program.');
  if (when.type === 'time' && !when.days.length) return t('Wybierz dzień tygodnia.');
  return when.type === 'obs' && when.event === 'scene' && !when.scene ? t('Wybierz scenę.') : null;
}

/** The native part cannot know that a profile or a macro was removed. */
export function thenProblem({ action }: Rule, names: NameLookup): string | null {
  if (!action) return t('Wybierz akcję.');
  if (action.type === 'macro' && !names('macro', action.param ?? '')) return t('Wybierz makro.');
  return action.type === 'profile' && !names('profile', action.param ?? '') ? t('Wybierz profil.') : null;
}

/** In the form of `Rule` in crates/action-engine. */
export interface NativeRule { id: string; when: Record<string, unknown>; action: Rule['action']; level?: number }

/** Rules that can work: turned on and complete. */
export function activeRules(rules: Rule[], names: NameLookup): NativeRule[] {
  return rules.filter((rule) => rule.enabled && !whenProblem(rule.when) && !thenProblem(rule, names)).map(({ id, when, action, level }) => {
    if (when.type !== 'reading') return { id, when: { ...when }, action, level };
    const { factor, share } = LIMITS[when.metric];
    return { id, when: { ...when, limit: when.limit * factor, share: share === true }, action, level };
  });
}

/** The present value in the unit of the limit. */
export function shownReading(metric: Metric, reading?: Reading | null): number | undefined {
  const { factor, share } = LIMITS[metric];
  return reading ? share && reading.of ? reading.value / reading.of * 100 : reading.value / factor : undefined;
}
export function readingText(metric: Metric, reading: Reading): string {
  const { unit } = LIMITS[metric];
  const shown = shownReading(metric, reading)!;
  return `${shown.toLocaleString(locale(), { useGrouping: false, maximumFractionDigits: shown < 10 ? 1 : 0 })} ${unit}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function readWhen(raw: unknown): RuleWhen | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'program': return typeof raw.program === 'string' && Object.hasOwn(PROGRAM_STATES, String(raw.state)) ? { type: 'program', program: raw.program.toLowerCase(), state: raw.state as keyof typeof PROGRAM_STATES } : null;
    case 'time': return Number.isInteger(raw.minute) && Number(raw.minute) >= 0 && Number(raw.minute) < 1440 && Array.isArray(raw.days)
      ? { type: 'time', minute: Number(raw.minute), days: WEEK.filter((day) => (raw.days as unknown[]).includes(day)) } : null;
    case 'reading': {
      const metric = String(raw.metric);
      if (!isMetric(metric) || typeof raw.limit !== 'number' || !(raw.limit >= 0 && raw.limit <= LARGEST_LIMIT)) return null;
      return { type: 'reading', metric, above: raw.above === true, limit: raw.limit, seconds: HOLDS.find((seconds) => seconds === raw.seconds) ?? 10 };
    }
    case 'obs': return Object.hasOwn(OBS_EVENTS, String(raw.event)) ? { type: 'obs', event: raw.event as keyof typeof OBS_EVENTS, ...(typeof raw.scene === 'string' ? { scene: raw.scene } : {}) } : null;
    default: return null;
  }
}

/** One wrong rule would make the engine reject all of them, so it is left out. */
export function readRules(raw: unknown): Rule[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): Rule[] => {
    if (!isRecord(item) || typeof item.id !== 'string') return [];
    const when = readWhen(item.when);
    if (!when) return [];
    const { action } = item;
    const type = isRecord(action) ? RULE_ACTIONS.find((known) => known === action.type) : undefined;
    const level = typeof item.level === 'number' && item.level >= 0 && item.level <= 100 ? Math.round(item.level) : 50;
    return [{
      id: item.id, enabled: item.enabled === true, when,
      ...(type && isRecord(action) ? { action: { type, ...(typeof action.param === 'string' ? { param: action.param } : {}), ...(typeof action.name === 'string' && action.name ? { name: action.name.slice(0, 120) } : {}) }, ...(hasLevel(type) ? { level } : {}) } : {}),
    }];
  }).slice(0, RULE_LIMIT);
}

/** Everything but the id and the switch. */
export const sameRule = (one: Rule, other: Rule) => {
  const [first, second] = [one, other].map((rule) => JSON.stringify(readRules([{ ...rule, id: '', enabled: true }])));
  return first === second;
};

/** Keys go to the program in front, so trying them needs a moment to switch to it. */
export const typesKeys = (type?: ActionType) => type !== undefined && ACTIONS[type].category === 'Edycja i tekst' && ACTIONS[type].kind === 'press' && !['copyText', 'clips', 'crank'].includes(type);
