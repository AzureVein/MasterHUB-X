import { EN } from './en.ts';

export type Language = 'pl' | 'en';
/** Every language is called by its own name, so that anyone can find it. */
export const LANGUAGES: [Language, string][] = [['pl', 'Polski'], ['en', 'English']];

let language: Language = 'pl';
export const currentLanguage = () => language;
/** For dates and times of the window. British, because the day comes before the month. */
export const locale = () => language === 'pl' ? 'pl-PL' : 'en-GB';
export const systemLanguage = (): Language => globalThis.navigator?.language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';

export function setLanguage(next: Language) {
  language = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

/** The text in the chosen language. The Polish text is the key, and `{0}` stands for the first value. */
export function t(text: string, ...values: (string | number)[]): string {
  const template = language === 'pl' ? text : EN[text] ?? text;
  return values.length ? template.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)])) : template;
}

/** Messages with values inside, for example an error with a path. */
const PATTERNS = Object.keys(EN).filter((text) => text.includes('{0}')).sort((a, b) => b.length - a.length)
  .map((text) => ({ text, pattern: new RegExp(`^${text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+)')}$`, 's') }));

/** Translates a finished message of the native part, which speaks Polish. An unknown one stays as it is. */
export function localize(message: string): string {
  if (language === 'pl') return message;
  if (Object.hasOwn(EN, message)) return EN[message];
  for (const { text, pattern } of PATTERNS) {
    const match = pattern.exec(message);
    if (match) return t(text, ...match.slice(1).map(localize));
  }
  return message;
}

export const errorText = (error: unknown) => localize(error instanceof Error ? error.message : String(error));
