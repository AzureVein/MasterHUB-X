import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SCREEN_SIZE, ScreenFace, type Face } from './ScreenFace';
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

/** Fills the square and cuts off what does not fit. */
function drawCover(context: CanvasRenderingContext2D, image: HTMLImageElement, size: number) {
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
}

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

/** Draws what a real screen shows and returns its RGBA pixels. */
export async function renderFace(face: Face): Promise<Uint8Array> {
  const size = SCREEN_SIZE[face.screen];
  const picture = face.image ? await loadImage(face.image) : null;
  const drawing = await loadImage(svgSource(<ScreenFace face={face} size={size} />));
  const { context } = canvasOf(size);
  context.fillStyle = '#07060b';
  context.fillRect(0, 0, size, size);
  if (face.rotated) { context.translate(0, size); context.rotate(-Math.PI / 2); }
  if (picture) drawCover(context, picture, size);
  context.drawImage(drawing, 0, 0);
  return new Uint8Array(context.getImageData(0, 0, size, size).data.buffer);
}

/** Reads a picture chosen by the user as a small square JPEG for the profile. */
export async function readPicture(file: File, screen: 'key' | 'dial'): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const { canvas, context } = canvasOf(STORED_SIZE[screen]);
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    drawCover(context, await loadImage(url), canvas.width);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally { URL.revokeObjectURL(url); }
}
