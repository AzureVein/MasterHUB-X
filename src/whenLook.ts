import { t } from './i18n.ts';
import { programName } from './model.ts';
import { homeMet, entityName as homeName, isEntity, type HomeState } from './home.ts';
import type { ObsState } from './obs.ts';
import { LARGEST_LIMIT, LIMITS, numberText, shownReading, timeText } from './rules.ts';
import type { KeyLook, LookCondition } from './types.ts';
import { METRICS, isMetric, type Readings } from './widgets.ts';

export const LOOK_RULES = 3;
/** Shown after „Gdy”. */
export const LOOK_CONDITIONS: Record<LookCondition['type'], string> = {
  running: 'Program działa', front: 'Program jest na wierzchu', reading: 'Wartość komputera', time: 'Pora dnia', microphone: 'Mikrofon jest wyciszony', call: 'Trwa rozmowa', playing: 'Gra muzyka',
  recording: 'OBS nagrywa', streaming: 'OBS nadaje', losing: 'OBS gubi klatki', home: 'Urządzenie w Home Assistant',
};
/** A value near the limit would change the look back and forth, so it has to go back by this part of the limit. */
const REST = 0.05;

export function newCondition(type: LookCondition['type']): LookCondition {
  switch (type) {
    case 'running': case 'front': return { type, program: '' };
    case 'reading': return { type, metric: 'cpuTemp', above: LIMITS.cpuTemp.above, limit: LIMITS.cpuTemp.limit };
    case 'time': return { type, from: 22 * 60, to: 6 * 60 };
    case 'home': return { type, entity: '', is: 'on', limit: 25 };
    default: return { type };
  }
}

/** What is known now. */
export interface LookFacts {
  now: number;
  /** File names of the programs that run, out of those that were asked about. */
  running: string[];
  front?: string;
  readings: Readings;
  muted: boolean;
  call: boolean;
  playing: boolean;
  obs: ObsState;
  home: HomeState;
}

/** `was` tells whether it was true a moment ago. */
export function isMet(condition: LookCondition, facts: LookFacts, was = false): boolean {
  switch (condition.type) {
    case 'running': return Boolean(condition.program) && facts.running.includes(condition.program);
    case 'front': return Boolean(condition.program) && facts.front?.toLowerCase() === condition.program;
    case 'reading': {
      const value = shownReading(condition.metric, facts.readings[condition.metric]);
      if (value === undefined) return false;
      const rest = was ? condition.limit * REST : 0;
      return condition.above ? value > condition.limit - rest : value < condition.limit + rest;
    }
    case 'time': {
      const date = new Date(facts.now);
      const minute = date.getHours() * 60 + date.getMinutes();
      return condition.from <= condition.to ? minute >= condition.from && minute < condition.to : minute >= condition.from || minute < condition.to;
    }
    case 'microphone': return facts.muted;
    case 'call': return facts.call;
    case 'playing': return facts.playing;
    case 'recording': return Boolean(facts.obs.record?.active);
    case 'streaming': return Boolean(facts.obs.stream?.active);
    case 'losing': return facts.obs.losing;
    case 'home': return homeMet(condition, facts.home, was);
  }
}

/** The first look whose condition is true. */
export function metLook(look: KeyLook, facts: LookFacts, before: Set<string>): number | undefined {
  const found = look.when?.findIndex(({ if: condition }) => {
    const id = JSON.stringify(condition);
    const met = isMet(condition, facts, before.has(id));
    if (met) before.add(id); else before.delete(id);
    return met;
  });
  return found === undefined || found < 0 ? undefined : found;
}

export function conditionText(condition: LookCondition): string {
  switch (condition.type) {
    case 'running': case 'front': return condition.program ? `${t(LOOK_CONDITIONS[condition.type])}: ${programName(condition.program)}` : t('Wybierz program');
    case 'reading': return `${t(METRICS[condition.metric][0])} ${condition.above ? '>' : '<'} ${numberText(condition.limit)} ${LIMITS[condition.metric].unit}`;
    case 'time': return `${timeText(condition.from)}–${timeText(condition.to)}`;
    case 'home': {
      const name = condition.entity ? condition.name || homeName(condition.entity) : t('Wybierz urządzenie');
      return !condition.entity ? name : `${name} ${condition.is === 'above' ? `> ${numberText(condition.limit)}` : condition.is === 'below' ? `< ${numberText(condition.limit)}` : t(condition.is === 'on' ? '– włączone' : '– wyłączone')}`;
    }
    default: return t(LOOK_CONDITIONS[condition.type]);
  }
}

const isMinute = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < 1440;
/** Null when this version cannot use it. */
export function readCondition(raw: unknown): LookCondition | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { type, program, metric, above, limit, from, to, entity, name, is } = raw as Record<string, unknown>;
  if (typeof type !== 'string' || !Object.hasOwn(LOOK_CONDITIONS, type)) return null;
  switch (type as LookCondition['type']) {
    case 'running': case 'front': return { type: type as 'running' | 'front', program: typeof program === 'string' ? program.toLowerCase() : '' };
    case 'reading': return isMetric(String(metric)) && typeof limit === 'number' && limit >= 0 && limit <= LARGEST_LIMIT ? { type: 'reading', metric: metric as keyof typeof METRICS, above: above === true, limit } : null;
    case 'time': return isMinute(from) && isMinute(to) ? { type: 'time', from, to } : null;
    case 'home': return typeof entity === 'string' && (entity === '' || isEntity(entity)) && (is === 'on' || is === 'off' || is === 'above' || is === 'below') && typeof limit === 'number' && Math.abs(limit) <= LARGEST_LIMIT
      ? { type: 'home', entity, ...(typeof name === 'string' && name ? { name: name.slice(0, 120) } : {}), is, limit } : null;
    default: return { type } as LookCondition;
  }
}
