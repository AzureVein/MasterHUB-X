import { currentLanguage } from './i18n.ts';

/** One entry of `gallery/index.json` in the repository. */
export interface GalleryItem { kind: 'profile' | 'theme'; file: string; name: string; about: string }

/** Entries that this version understands, in the language of the program. */
export function readGalleryList(text: string): GalleryItem[] {
  const raw = JSON.parse(text) as { version?: unknown; items?: unknown };
  if (raw?.version !== 1 || !Array.isArray(raw.items)) return [];
  const words = (value: unknown): string => { const all = value as Record<string, unknown> | undefined; const own = all?.[currentLanguage()] ?? all?.en; return typeof own === 'string' ? own.slice(0, 200) : ''; };
  return raw.items.flatMap((item: Record<string, unknown>): GalleryItem[] => {
    const file = typeof item?.file === 'string' ? item.file : '';
    const kind = /^profiles\/[a-z0-9-]{1,60}\.json$/.test(file) ? 'profile' : /^themes\/[a-z0-9-]{1,60}\.json$/.test(file) ? 'theme' : null;
    const name = words(item?.name);
    return kind && name ? [{ kind, file, name, about: words(item.about) }] : [];
  });
}
