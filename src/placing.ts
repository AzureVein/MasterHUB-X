import type { Placing } from './types.ts';

export const ZOOM = { min: 10, max: 400 };

/** Where a picture lies on a screen, in pixels of the screen. Without a known shape it fills the screen and is cut where it sticks out. */
export function placePicture({ ratio, fit, zoom = 100, x = 0, y = 0 }: Placing, width: number, height: number) {
  const shape = fit === 'stretch' || !ratio ? width / height : ratio;
  const wide = shape > width / height;
  // To fill, the shorter side has the size of the screen, and to fit in, the longer one.
  const byHeight = fit === 'contain' ? !wide : wide;
  const scale = zoom / 100;
  const size = byHeight ? { width: height * shape * scale, height: height * scale } : { width: width * scale, height: width / shape * scale };
  return { x: (width - size.width) / 2 + x, y: (height - size.height) / 2 + y, ...size };
}

/** How SVG draws the picture in that place. */
export const aspectOf = (placing?: Placing) => placing?.fit === 'stretch' ? 'none' : 'xMidYMid slice';

/** Draws a picture of the size `wide` x `tall` in its place. */
export function drawPlaced(context: CanvasRenderingContext2D, image: CanvasImageSource, wide: number, tall: number, placing: Placing | undefined, width: number, height: number, left = 0, top = 0) {
  const place = placePicture(placing ?? {}, width, height);
  const scale = Math.max(place.width / wide, place.height / tall);
  const [cutWide, cutTall] = placing?.fit === 'stretch' ? [wide, tall] : [place.width / scale, place.height / scale];
  context.drawImage(image, (wide - cutWide) / 2, (tall - cutTall) / 2, cutWide, cutTall, left + place.x, top + place.y, place.width, place.height);
}

/** The background that can be seen around a smaller picture. */
export function paintBase(context: CanvasRenderingContext2D, size: number, { fill, fill2 }: { fill?: string; fill2?: string }) {
  const gradient = context.createLinearGradient(size * 0.1, 0, size * 0.9, size);
  gradient.addColorStop(0, fill ?? '#07060b');
  gradient.addColorStop(1, fill2 ?? fill ?? '#07060b');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
}

/** Only what differs from the usual place is kept. */
export function changePlacing(placing: Placing, change: Partial<Placing>): Placing {
  const { ratio, fit, zoom = 100, x = 0, y = 0 } = { ...placing, ...change };
  return { ...(ratio ? { ratio } : {}), ...(fit ? { fit } : {}), ...(zoom !== 100 ? { zoom } : {}), ...(x ? { x } : {}), ...(y ? { y } : {}) };
}
