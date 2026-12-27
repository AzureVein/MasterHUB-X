import type { Source } from './feeds.ts';
import { locale, t } from './i18n.ts';
import type { Widget } from './widgets.ts';

/** Kept in one text, with a line for each part. */
export interface ValueSettings { address: string; /** Where the value is inside of the answer. */ path: string; unit: string; every: number }
export const VALUE_PAUSES = [1, 5, 15, 60];
/** The value shown for longer without a new answer could be taken for a fresh one. */
const OLD_AFTER = 4;
const LONGEST = 40;

export function valueParts(param = ''): ValueSettings {
  const [address = '', path = '', unit = '', every] = param.split('\n').map((line) => line.trim());
  return { address, path, unit, every: VALUE_PAUSES.find((pause) => String(pause) === every) ?? 5 };
}
export const valueText = ({ address, path, unit, every }: ValueSettings) => [address, path, unit, every].join('\n');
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

export function valueWidget(param: string | undefined, feed: { at: number; text: string } | undefined, now: number): Widget {
  const { path, unit, every } = valueParts(param);
  const label = valueName(param);
  if (!feed) return { label, value: '–', oneLine: true };
  if (now - feed.at > Math.max(OLD_AFTER * every, 10) * 60_000) return { label, value: '–', detail: t('Brak danych'), oneLine: true };
  const value = readValue(feed.text, path);
  return value === undefined ? { label, value: '–', detail: t('Brak'), oneLine: true } : { label, value, ...(unit ? { unit } : {}), oneLine: true };
}
