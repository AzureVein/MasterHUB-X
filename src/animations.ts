import { useSyncExternalStore } from 'react';
import { chooseFrames, mixFrames } from './frames';
import { addFrame, inDesktopApp, readAnimation, saveAnimation } from './lib';
import { drawPlaced, paintBase } from './placing';
import type { Face } from './ScreenFace';
import { SCREEN_SIZE } from './screenSize';
import { sceneFilm } from './scenes';
import { placeOf, type Wall } from './wallpaper';
import { t } from './i18n';

/** The part of WebCodecs that is needed here. TypeScript does not know it yet. */
interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack: { animated: boolean; frameCount: number } | null };
  completed: Promise<void>;
  decode(options: { frameIndex: number }): Promise<{ image: CanvasImageSource & { displayWidth: number; displayHeight: number; duration: number | null; close(): void } }>;
  close(): void;
}
declare const ImageDecoder: { new(options: { data: ArrayBuffer; type: string }): Decoder };

const typeOf = (bytes: ArrayBuffer) => {
  const [first] = new Uint8Array(bytes, 0, 1);
  return first === 0x47 ? 'image/gif' : first === 0x52 ? 'image/webp' : 'image/png';
};

async function open(bytes: ArrayBuffer): Promise<{ decoder: Decoder; count: number }> {
  const decoder = new ImageDecoder({ data: bytes, type: typeOf(bytes) });
  await decoder.tracks.ready;
  await decoder.completed;
  return { decoder, count: decoder.tracks.selectedTrack?.frameCount ?? 0 };
}

/** The id of a stored animation, or undefined when the picture does not move. */
export async function keepAnimation(file: Blob): Promise<string | undefined> {
  if (!inDesktopApp() || !/^image\/(gif|webp|png)$/.test(file.type) || typeof ImageDecoder === 'undefined') return undefined;
  const bytes = await file.arrayBuffer();
  const { decoder, count } = await open(bytes).catch(() => { throw new Error(t('Nie można odczytać tego obrazu.')); });
  decoder.close();
  return count > 1 ? saveAnimation(new Uint8Array(bytes)) : undefined;
}

const sending = new Map<string, Promise<void>>();

const wallFilm = ({ animation, placing, width, smooth }: Wall, turn: number) => `${animation}/wall-${width}/${turn}${smooth ? '/smooth' : ''}/${JSON.stringify(placing ?? {})}`;

/** The frames are the same for every screen of one size and turn. */
export const filmOf = ({ animation, screen, turn, smooth, placing, fill, fill2, angle, wall }: Face) => wall?.scene && !animation ? sceneFilm({ ...wall, scene: wall.scene }, turn) : wall?.animation && !animation ? `${wallFilm(wall, turn)}/${wall.x},${wall.y}` : `${animation}/${screen}/${turn}${smooth ? '/smooth' : ''}${placing || fill ? `/${JSON.stringify([placing, fill, fill2, angle])}` : ''}`;

/** Gives the native part all frames of the animation in the size of the screen. A picture that lies on all keys is read once and sent in 15 parts. */
export function sendFilm(face: Face): Promise<void> {
  const wall = face.animation ? undefined : face.wall;
  const film = wall ? wallFilm(wall, face.turn) : filmOf(face);
  const parts = wall && face.screen === 'dial' ? [{ film: `${film}/${wall.x},${wall.y}`, x: 0, y: 0 }] : wall ? Array.from({ length: 15 }, (_, index) => placeOf(index, face.turn)).map(({ x, y }) => ({ film: `${film}/${x},${y}`, x, y })) : [{ film, x: 0, y: 0 }];
  const known = sending.get(film);
  if (known) return known;
  const work = (async () => {
    const { decoder, count } = await open(await readAnimation((face.animation ?? wall?.animation)!));
    try {
      const lengths: number[] = [];
      for (let index = 0; index < count; index += 1) {
        const { image } = await decoder.decode({ frameIndex: index });
        lengths.push((image.duration ?? 0) / 1000);
        image.close();
      }
      const chosen = chooseFrames(lengths);
      const frames = (wall ? wall.smooth : face.smooth) ? mixFrames(chosen) : chosen.map(({ index, length }) => ({ from: index, to: index, mix: 0, length }));
      const size = SCREEN_SIZE[face.screen];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.imageSmoothingQuality = 'high';
      context.translate(size / 2, size / 2);
      context.rotate(-face.turn * Math.PI / 180);
      context.translate(-size / 2, -size / 2);
      const placing = wall ? wall.placing : face.placing;
      for (const [order, { from, to, mix, length }] of frames.entries()) {
        const layers = [{ strength: 1, ...await decoder.decode({ frameIndex: from }) }, ...(mix ? [{ strength: mix, ...await decoder.decode({ frameIndex: to }) }] : [])];
        await Promise.all(parts.map(({ film, x, y }) => {
          paintBase(context, size, wall ? {} : face);
          for (const { image, strength } of layers) {
            context.globalAlpha = strength;
            drawPlaced(context, image, image.displayWidth, image.displayHeight, placing, wall?.width ?? size, wall?.height ?? size, -x, -y);
          }
          context.globalAlpha = 1;
          return addFrame({ film, index: order, count: frames.length, length }, new Uint8Array(context.getImageData(0, 0, size, size).data.buffer));
        }));
        for (const { image } of layers) image.close();
      }
    } finally { decoder.close(); }
  })().finally(() => sending.delete(film));
  sending.set(film, work);
  return work;
}

/** Addresses of the files for the previews, which move on their own. */
const addresses = new Map<string, string>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
const listen = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useAnimation(id?: string): string | undefined {
  return useSyncExternalStore(listen, () => {
    if (!id || !inDesktopApp()) return undefined;
    if (!asked.has(id)) {
      asked.add(id);
      readAnimation(id).then((bytes) => { addresses.set(id, URL.createObjectURL(new Blob([bytes], { type: typeOf(bytes) }))); for (const tell of listeners) tell(); }, () => {});
    }
    return addresses.get(id);
  });
}

const toText = (bytes: ArrayBuffer) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(new Blob([bytes]));
});

/** A file to share has the animations inside. One that is missing is left out, and its still picture stays. */
export async function withAnimations(text: string, ids: string[]): Promise<string> {
  const files = await Promise.all(ids.map(async (id) => [id, await readAnimation(id).then(toText, () => '')] as const));
  const found = files.filter(([, file]) => file);
  return found.length ? JSON.stringify({ ...JSON.parse(text), animations: Object.fromEntries(found) }, null, 2) : text;
}

/** Stores the animations from a file, before its profiles and themes are read. */
export async function takeAnimations(text: string): Promise<string> {
  let files: unknown;
  try { files = JSON.parse(text.replace(/^\uFEFF/, '')).animations; } catch { return text; }
  if (!files || typeof files !== 'object') return text;
  let result = text;
  for (const [id, file] of Object.entries(files)) {
    if (!/^[0-9a-f]{16}$/.test(id) || typeof file !== 'string') continue;
    // Without the file the still picture stays.
    const stored = await fetch(`data:application/octet-stream;base64,${file}`).then((answer) => answer.arrayBuffer()).then((bytes) => saveAnimation(new Uint8Array(bytes))).catch(() => undefined);
    if (stored && stored !== id) result = result.replaceAll(`"animation": "${id}"`, `"animation": "${stored}"`);
  }
  return result;
}
