import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ActionIcon } from './icons';
import type { Action } from './types';
import { WidgetFace } from './WidgetFace';
import type { Widget } from './widgets';

/** Pixels of the real screens. */
export const SCREEN_SIZE = { key: 72, dial: 240 };
/** Stored larger than the key screen, so the picture stays sharp in Studio. */
const STORED_SIZE = { key: 144, dial: 240 };

/** Over a picture behind a gauge, so the numbers stay readable. */
export const WIDGET_SHADE = '#07060bb0';

export interface Face {
  screen: 'key' | 'dial';
  action?: Action;
  color: string;
  image?: string;
  title?: string;
  subtitle?: string;
  widget?: Widget;
  /** Place on the list of functions of the dial. */
  menu?: { count: number; index: number; active: boolean };
  /** The modules stand on their side. */
  rotated: boolean;
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Nie można odczytać tego obrazu.'));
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

function drawText(context: CanvasRenderingContext2D, text: string, y: number, font: number, color: string, width: number, weight = 600) {
  context.font = `${weight} ${font}px 'Segoe UI Variable Text', 'Segoe UI', sans-serif`;
  context.fillStyle = color;
  let shown = text;
  while (shown.length > 1 && context.measureText(shown === text ? shown : `${shown}…`).width > width) shown = shown.slice(0, -1);
  context.fillText(shown === text ? shown : `${shown.trimEnd()}…`, context.canvas.width / 2, y);
}

/** A ring when turning controls the function, dots when it chooses one. */
function drawMenu(context: CanvasRenderingContext2D, { count, index, active }: NonNullable<Face['menu']>) {
  const center = context.canvas.width / 2;
  if (active) {
    context.beginPath();
    context.arc(center, center, center - 8, 0, Math.PI * 2);
    context.lineWidth = 7;
    context.strokeStyle = '#a98bff';
    context.stroke();
    return;
  }
  for (let dot = 0; dot < count; dot += 1) {
    context.beginPath();
    context.arc(center + (dot - (count - 1) / 2) * 13, 209, dot === index ? 5 : 3.2, 0, Math.PI * 2);
    context.fillStyle = dot === index ? '#a98bff' : '#6d6780';
    context.fill();
  }
}

/** Draws what a real screen shows and returns its RGBA pixels. */
export async function renderFace({ screen, action, color, image, title, subtitle, widget, menu, rotated }: Face): Promise<Uint8Array> {
  const size = SCREEN_SIZE[screen];
  const picture = image ? await loadImage(image) : null;
  const iconSize = Math.round(size * (screen === 'key' ? 0.42 : 0.26));
  const icon = action && !image && !widget ? await loadImage(svgSource(<ActionIcon action={action} color={color} size={iconSize} />)) : null;
  const drawing = widget ? await loadImage(svgSource(<WidgetFace widget={widget} screen={screen} color={color} size={size} />)) : null;
  const { context } = canvasOf(size);
  context.fillStyle = '#07060b';
  context.fillRect(0, 0, size, size);
  if (rotated) { context.translate(0, size); context.rotate(-Math.PI / 2); }
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  if (picture) drawCover(context, picture, size);
  if (drawing) {
    if (picture) {
      context.fillStyle = WIDGET_SHADE;
      context.fillRect(0, 0, size, size);
    }
    context.drawImage(drawing, 0, 0);
    if (menu) drawMenu(context, menu);
  } else if (screen === 'key') {
    if (icon) context.drawImage(icon, (size - iconSize) / 2, title ? 11 : (size - iconSize) / 2);
    if (picture && title) {
      context.fillStyle = '#000000a8';
      context.fillRect(0, size - 20, size, 20);
    }
    if (title) drawText(context, title, picture ? size - 10 : icon ? 56 : size / 2, 12.5, '#ffffff', size - 6);
  } else if (icon) {
    context.drawImage(icon, (size - iconSize) / 2, 58);
    if (title) drawText(context, title, 146, 24, '#ffffff', 190);
    if (subtitle) drawText(context, subtitle, 175, 18, '#b9b4cc', 160, 400);
    if (menu) drawMenu(context, menu);
  }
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
