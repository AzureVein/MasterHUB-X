import type { AppVersion } from './lib.ts';

/** What the window knows about versions. */
export type UpdateState = 'idle' | 'checking' | 'installing';

export interface NoteLine { kind: 'heading' | 'item' | 'text'; text: string }

/** Notes of a release without the marks of Markdown and without the part about installing. */
export function noteLines(notes: string): NoteLine[] {
  const [news] = notes.replaceAll('\r\n', '\n').split(/^## Installation$/m);
  return news.split('\n').flatMap((line): NoteLine[] => {
    const text = line.replace(/^\s*(#+|[-*])\s+/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
    return text ? [{ kind: /^\s*#/.test(line) ? 'heading' : /^\s*[-*]\s/.test(line) ? 'item' : 'text', text }] : [];
  });
}

/** The user should be told about each new version once. */
const TOLD_KEY = 'masterhubx.toldVersion.v1';
export function isNews({ version }: AppVersion): boolean {
  try {
    if (localStorage.getItem(TOLD_KEY) === version) return false;
    localStorage.setItem(TOLD_KEY, version);
  } catch { /* told again next time */ }
  return true;
}
