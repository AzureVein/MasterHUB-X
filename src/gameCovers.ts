import { useCallback, useEffect, useState } from 'react';
import { getGameCover, inDesktopApp } from './lib';
import type { Action, Profile } from './types';

/** The largest screen, which is the dial. */
const SIDE = 240;
/** Titles of games lie above the middle more often than under it. */
const FROM_TOP = 0.35;

/** Square pictures by the start of the game, `null` when its store keeps none. They stay until the application ends. */
const covers = new Map<string, string | null>();
const waiting = new Map<string, Promise<string | null>>();
export const readyGameCover = (start: string) => covers.get(start);

async function toSquare(bytes: ArrayBuffer): Promise<string | null> {
  if (!bytes.byteLength) return null;
  const picture = await createImageBitmap(new Blob([bytes]));
  const side = Math.min(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, (picture.width - side) / 2, (picture.height - side) * FROM_TOP, side, side, 0, 0, SIDE, SIDE);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.88);
}

export function loadGameCover(start: string): Promise<string | null> {
  const ready = covers.get(start);
  if (ready !== undefined) return Promise.resolve(ready);
  const asked = waiting.get(start) ?? getGameCover(start).then(toSquare).catch(() => null).then((picture) => { covers.set(start, picture); waiting.delete(start); return picture; });
  waiting.set(start, asked);
  return asked;
}

/** Covers of the games on the keys that are shown now. */
export function useGameCovers(view: Profile): (action?: Action) => string | undefined {
  const [loaded, setLoaded] = useState(0);
  const starts = [...new Set(Object.values(view.bindings).flatMap((own) => Object.values(own)).flatMap((action) => action?.type === 'game' && action.param ? [action.param] : []))].sort().join('\n');
  useEffect(() => {
    if (!starts || !inDesktopApp()) return;
    let current = true;
    for (const start of starts.split('\n')) if (readyGameCover(start) === undefined) void loadGameCover(start).then(() => { if (current) setLoaded((count) => count + 1); });
    return () => { current = false; };
  }, [starts]);
  return useCallback((action?: Action) => action?.type === 'game' && action.param ? readyGameCover(action.param) ?? undefined : undefined, [loaded]);
}
