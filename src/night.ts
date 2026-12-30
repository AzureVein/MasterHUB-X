import type { ModuleLevels } from './moduleLights.ts';

/** Darker modules in the evening. */
export interface Night {
  /** By the hours below. Otherwise only an action turns it on. */
  auto: boolean;
  /** Minutes after midnight. */
  from: number;
  to: number;
  /** Percent of the usual brightness. */
  screens: number;
  lights: number;
  /** Id of a theme for all pages, or empty for the usual ones. */
  theme: string;
  /** What an action or the switch has chosen. It ends with the next hour of the plan, or stays when there is no plan. */
  set?: { on: boolean; until?: number };
}
export const DEFAULT_NIGHT: Night = { auto: false, from: 22 * 60, to: 7 * 60, screens: 30, lights: 25, theme: '' };

const minuteOf = (now: number) => { const time = new Date(now); return time.getHours() * 60 + time.getMinutes(); };
/** The same hour at both ends means the whole day. */
const inHours = ({ from, to }: Night, minute: number) => from < to ? minute >= from && minute < to : minute >= from || minute < to;

export const isNight = (night: Night, now: number): boolean => night.set && now < (night.set.until ?? Infinity) ? night.set.on : night.auto && inHours(night, minuteOf(now));

/** The next moment when the plan starts or ends the night. */
export function nextHour({ from, to }: Night, now: number): number {
  const at = (minute: number) => {
    const time = new Date(now);
    time.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
    if (time.getTime() <= now) time.setDate(time.getDate() + 1);
    return time.getTime();
  };
  return Math.min(at(from), at(to));
}

/** `on` missing means the other way than now. */
export const setNight = (night: Night, on: boolean | null, now: number): Night => ({ ...night, set: { on: on ?? !isNight(night, now), ...(night.auto ? { until: nextHour(night, now) } : {}) } });

export const nightLevels = (levels: ModuleLevels, { screens, lights }: Night): ModuleLevels => ({ ...levels, screens: Math.max(5, Math.round(levels.screens * screens / 100)), lights: Math.round(levels.lights * lights / 100) });
