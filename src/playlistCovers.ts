import { songCover } from './faces';
import { getSpotifyCover } from './lib';

const KEY = 'masterhubx.playlistCovers.v1';
/** Only the covers on the keys and on the dial are kept, so that they are there at once after a start. */
const LIMIT = 40;
/** Playlists made by Spotify change their covers often. */
const FRESH = 24 * 60 * 60 * 1000;
/** The dial may be turned quickly, but a server should not get many requests at once. */
const AT_ONCE = 4;

interface Cover { time: number; /** Null when the playlist has no picture. */ picture: string | null }
const covers = new Map<string, Cover>();
const waiting = new Map<string, Promise<void>>();
const queue: (() => void)[] = [];
let busy = 0;
let read = false;

function known(id: string): Cover | undefined {
  if (!read) {
    read = true;
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Cover>;
      for (const [key, cover] of Object.entries(stored)) if (typeof cover?.time === 'number' && typeof cover.picture === 'string' && cover.picture.startsWith('data:image/jpeg')) covers.set(key, cover);
    } catch { /* They are loaded again. */ }
  }
  return covers.get(id);
}

export const readyCover = (id: string): string | undefined => known(id)?.picture ?? undefined;
export const isFresh = (id: string): boolean => { const cover = known(id); return cover !== undefined && Date.now() - cover.time < FRESH; };

function keepOnly(ids: string[]) {
  const kept = ids.flatMap((id) => { const cover = covers.get(id); return cover?.picture ? [[id, cover] as const] : []; });
  const others = Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Cover>).filter(([id]) => !ids.includes(id)).sort(([, a], [, b]) => b.time - a.time);
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...kept, ...others].slice(0, LIMIT))));
}
/** Without space they are loaded again after the next start. */
export function storeCovers(ids: string[]) { try { keepOnly(ids); } catch { /* The profiles are more important. */ } }

/** `address` comes from a list of playlists that is not older than some minutes. Rejects when Spotify cannot be reached. */
export function loadCover(id: string, address?: string | null): Promise<void> {
  if (isFresh(id)) return Promise.resolve();
  const started = waiting.get(id) ?? new Promise<void>((resolve, reject) => {
    queue.push(() => {
      busy += 1;
      getSpotifyCover(id, address ?? undefined).then(async (bytes) => { covers.set(id, { time: Date.now(), picture: bytes.byteLength ? await songCover(bytes) : null }); })
        .then(resolve, reject).finally(() => { busy -= 1; waiting.delete(id); queue.shift()?.(); });
    });
    if (busy < AT_ONCE) queue.shift()!();
  });
  waiting.set(id, started);
  return started;
}
