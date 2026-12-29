import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { keepAnimation } from './animations';
import { getScenePicture } from './lib';
import { sceneLook, type SceneLook } from './scenes';
import { ScreenFace, type Face } from './ScreenFace';
import { SCREEN_SIZE } from './screenSize';
import { wallPicture, type Wall } from './wallpaper';
import { drawPlaced, paintBase } from './placing';
import type { Placing, Profile, Scene } from './types';
import { t } from './i18n';

/** Stored larger than the key screen, so the picture stays sharp in Studio. */
const STORED_SIZE = { key: 144, dial: 240 };

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t('Nie można odczytać tego obrazu.')));
    image.src = source;
  });
}

function canvasOf(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/** Without a place the picture fills the area, and what does not fit is cut off. */
const drawPicture = (context: CanvasRenderingContext2D, image: HTMLImageElement, placing: Placing | undefined, width: number, height = width, x = 0, y = 0) =>
  drawPlaced(context, image, image.naturalWidth, image.naturalHeight, placing, width, height, x, y);

function svgSource(drawing: ReactElement): string {
  const holder = document.createElement('div');
  const root = createRoot(holder);
  flushSync(() => root.render(drawing));
  const icon = holder.firstElementChild!;
  icon.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const source = `data:image/svg+xml,${encodeURIComponent(icon.outerHTML)}`;
  root.unmount();
  return source;
}

/** A scene that is being prepared is ready in a moment. */
async function readyPicture(look: SceneLook): Promise<ArrayBuffer> {
  for (let left = 12; ; left--) {
    try { return await getScenePicture(look); } catch (error) { if (!left) throw error; }
    await new Promise((done) => { setTimeout(done, 250); });
  }
}

async function scenePicture(scene: Scene, wall: Wall): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [wall.width, wall.height];
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(await readyPicture(sceneLook(scene, wall))), wall.width, wall.height), 0, 0);
  return canvas;
}

/** Draws what a real screen shows and returns its RGBA pixels. With `over` only what goes over a moving picture. */
export async function renderFace(face: Face, over = false): Promise<Uint8Array> {
  const size = SCREEN_SIZE[face.screen];
  if (face.blank) return new Uint8Array(size * size * 4).map((_, index) => index % 4 === 3 ? 255 : 0);
  const picture = face.image && !over ? await loadImage(face.image) : null;
  const wall = face.wall && !face.wall.scene && !over ? await loadImage(wallPicture(face.wall.id) ?? '') : null;
  const scene = face.wall?.scene && !over ? await scenePicture(face.wall.scene, face.wall) : null;
  const drawing = await loadImage(svgSource(<ScreenFace face={face} size={size} />));
  const { context } = canvasOf(size);
  context.fillStyle = '#07060b';
  if (!over) context.fillRect(0, 0, size, size);
  if (face.turn) { context.translate(size / 2, size / 2); context.rotate(-face.turn * Math.PI / 180); context.translate(-size / 2, -size / 2); }
  if (picture) { paintBase(context, size, face); drawPicture(context, picture, face.placing, size); }
  if (wall) drawPicture(context, wall, face.wall!.placing, face.wall!.width, face.wall!.height, -face.wall!.x, -face.wall!.y);
  if (scene) context.drawImage(scene, -face.wall!.x, -face.wall!.y);
  context.drawImage(drawing, 0, 0);
  return new Uint8Array(context.getImageData(0, 0, size, size).data.buffer);
}

/** A small square JPEG. */
async function storedPicture(url: string, screen: 'key' | 'dial'): Promise<string> {
  const { canvas, context } = canvasOf(STORED_SIZE[screen]);
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawPicture(context, await loadImage(url), undefined, canvas.width);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Reads a picture chosen by the user. */
export async function readPicture(file: File, screen: 'key' | 'dial'): Promise<{ image: string; ratio: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    // A drawing without a size of its own is square.
    const [width, height] = [image.naturalWidth || 1, image.naturalHeight || 1];
    // Whole, so that it can be moved. A very long picture is kept smaller, because the profiles have little room.
    const scale = Math.min(STORED_SIZE[screen] / Math.min(width, height), STORED_SIZE[screen] * 3 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#07060b';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { image: canvas.toDataURL('image/jpeg', 0.88), ratio: Math.round(width / height * 1000) / 1000 };
  } finally { URL.revokeObjectURL(url); }
}

export async function ratioOf(source: string): Promise<number> {
  const image = await loadImage(source);
  return Math.round(image.naturalWidth / image.naturalHeight * 1000) / 1000;
}

/** Large enough for all keys together, also when the module stands on its side. */
export async function readWallpaper(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale))];
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

/** The cover of a song, small enough to be sent with every change of the screen. */
export async function songCover(bytes: ArrayBuffer): Promise<string> {
  const url = URL.createObjectURL(new Blob([bytes]));
  try { return await storedPicture(url, 'dial'); } finally { URL.revokeObjectURL(url); }
}

/** Pictures from the original program are larger than needed. One that cannot be read is left out. */
export async function shrinkPictures(profile: Profile): Promise<Profile> {
  const shrink = async (looks: Profile['looks']) => Object.fromEntries(await Promise.all(Object.entries(looks).map(async ([key, { image, ...look }]) => {
    const small = image && await storedPicture(image, key.startsWith('dial') ? 'dial' : 'key').catch(() => undefined);
    const animation = small && await fetch(image!).then((answer) => answer.blob()).then(keepAnimation).catch(() => undefined);
    return [key, small ? { ...look, image: small, ...(animation ? { animation } : {}) } : look] as const;
  })));
  return { ...profile, looks: await shrink(profile.looks), pages: await Promise.all(profile.pages.map(async (page) => ({ ...page, looks: await shrink(page.looks) }))) };
}
