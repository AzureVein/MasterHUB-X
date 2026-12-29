import { COMMAND, type Source } from './feeds.ts';
import { locale, t } from './i18n.ts';
import type { Widget } from './widgets.ts';

/** Kept in one text, with a line for each part. */
export interface ValueSettings { address: string; /** Where the value is inside of the answer. */ path: string; unit: string; every: number; /** From these values the color changes. Empty means never. */ warn: string; alert: string; /** Less is worse. */ below: boolean; /** The value of a full bar. */ most: string; /** Opened by a press. */ page: string }
export const VALUE_PAUSES = [0.5, 1, 5, 15, 60];
/** The value shown for longer without a new answer could be taken for a fresh one. */
const OLD_AFTER = 4;
const LONGEST = 40;

export function valueParts(param = ''): ValueSettings {
  const [address = '', path = '', unit = '', every, warn = '', alert = '', below, most = '', page = ''] = param.split('\n').map((line) => line.trim());
  return { address, path, unit, every: VALUE_PAUSES.find((pause) => String(pause) === every) ?? 5, warn, alert, below: below === BELOW, most, page };
}
const BELOW = 'mniej';
export const valueText = ({ address, path, unit, every, warn, alert, below, most, page }: ValueSettings) => [address, path, unit, every, warn, alert, below ? BELOW : '', most, page].join('\n').trimEnd();
/** A number typed by the user, with a comma or a dot. */
export function numberOf(text: string): number | undefined {
  const [found] = /^-?\d+(?:[.,]\d+)?/.exec(text.trim().replace(/\s/g, '')) ?? [];
  return found === undefined ? undefined : Number(found.replace(',', '.'));
}
/** Without the consent of the user a command that came in a file does nothing. */
export function commandSource(param: string | undefined, allowed: readonly string[]): Source | undefined {
  const { address, every } = valueParts(param);
  return address && allowed.includes(address) ? { address: COMMAND + address, every } : undefined;
}

/** 1 needs attention, and 2 is bad. */
export function valueLevel(value: number, { warn, alert, below }: Pick<ValueSettings, 'warn' | 'alert' | 'below'>): 0 | 1 | 2 {
  const reaches = (limit: string) => { const number = numberOf(limit); return number !== undefined && (below ? value <= number : value >= number); };
  return reaches(alert) ? 2 : reaches(warn) ? 1 : 0;
}
export function valueSource(param?: string): Source | undefined {
  const { address, every } = valueParts(param);
  return /^https?:\/\/./i.test(address) ? { address, every } : undefined;
}

/** `main.temp`, `items[0].name` or `items.0.name`. */
function pick(value: unknown, path: string): unknown {
  return path.split(/[.[\]]+/).filter(Boolean).reduce<unknown>((item, key) => {
    if (typeof item !== 'object' || item === null) return undefined;
    return Array.isArray(item) && /^-\d+$/.test(key) ? item.at(Number(key)) : Object.hasOwn(item, key) ? (item as Record<string, unknown>)[key] : undefined;
  }, value);
}

/** The same value as a number, when it is one. */
export function readNumber(text: string, path: string): number | undefined {
  let value: unknown = text;
  try { value = JSON.parse(text); } catch { if (path) return undefined; }
  if (path) value = pick(value, path);
  return typeof value === 'number' ? value : typeof value === 'string' ? numberOf(value) : undefined;
}

/** Without a place in the answer the whole answer is the value, if it is short. */
export function readValue(text: string, path: string): string | undefined {
  let value: unknown = text;
  try { value = JSON.parse(text); } catch { if (path) return undefined; }
  if (path) value = pick(value, path);
  if (typeof value === 'number') return value.toLocaleString(locale(), { maximumFractionDigits: Math.abs(value) < 10 ? 2 : 1 });
  if (typeof value === 'boolean') return value ? t('Tak') : t('Nie');
  if (typeof value !== 'string') return undefined;
  const words = value.trim().split(/\s+/).join(' ');
  // Many services give numbers as texts.
  if (/^-?\d+\.\d{3,}$/.test(words)) return readValue(String(Number(words)), '');
  return words && words.length <= LONGEST ? words : undefined;
}

/** The name of a value inside of the answer, or the server. */
export function valueName(param?: string): string {
  const { address, path } = valueParts(param);
  const last = path.split(/[.[\]]+/).filter((part) => part && !/^-?\d+$/.test(part)).pop();
  if (last) return last;
  try { return new URL(address).hostname.replace(/^www\./, ''); } catch { return t('Wartość'); }
}

export function valueWidget(param: string | undefined, feed: { at: number; text: string } | undefined, now: number, label = valueName(param)): Widget {
  const settings = valueParts(param);
  const { path, unit, every } = settings;
  if (!feed) return { label, value: '–', oneLine: true };
  if (now - feed.at > Math.max(OLD_AFTER * every, 10) * 60_000) return { label, value: '–', detail: t('Brak danych'), oneLine: true };
  const value = readValue(feed.text, path);
  if (value === undefined) return { label, value: '–', detail: t('Brak'), oneLine: true };
  const number = readNumber(feed.text, path);
  const most = numberOf(settings.most);
  const level = number === undefined ? 0 : valueLevel(number, settings);
  return { label, value, ...(unit ? { unit } : {}), oneLine: true, ...(level === 2 ? { alert: true } : level ? { warn: true } : {}), ...(number !== undefined && most !== undefined && most > 0 ? { fraction: Math.min(1, Math.max(0, number / most)) } : {}) };
}
