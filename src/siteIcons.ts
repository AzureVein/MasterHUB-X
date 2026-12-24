import { getSiteIcon } from './lib';

const KEY = 'masterhubx.siteIcons.v1';
const LIMIT = 100;
/** Sites change their icons rarely. */
const FRESH = 30 * 24 * 60 * 60 * 1000;
/** Pixels of the longer side. */
const SIZE = 128;

type Stored = Record<string, { time: number; picture: string }>;

function readStored(): Stored {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return Object.fromEntries(Object.entries(raw as Stored).filter(([, icon]) => typeof icon?.time === 'number' && typeof icon.picture === 'string' && icon.picture.startsWith('data:image/png')));
  } catch { return {}; }
}

/** Kept between starts, so that the icon is there at once and also without a network. */
export const storedSiteIcon = (site: string): string | undefined => readStored()[site]?.picture;

/** Null when the site has no icon. Rejects when it cannot be reached. */
export async function loadSiteIcon(site: string): Promise<string | null> {
  const known = readStored()[site];
  if (known && Date.now() - known.time < FRESH) return known.picture;
  try {
    const picture = await toPicture(await getSiteIcon(site));
    if (picture) store(site, picture);
    return picture ?? known?.picture ?? null;
  } catch (error) {
    if (known) return known.picture;
    throw error;
  }
}

function store(site: string, picture: string) {
  const kept = Object.entries({ ...readStored(), [site]: { time: Date.now(), picture } }).sort(([, a], [, b]) => b.time - a.time).slice(0, LIMIT);
  // Without space the icon is loaded again after the next start.
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* The profiles are more important. */ }
}

async function toPicture(bytes: ArrayBuffer): Promise<string | null> {
  if (!bytes.byteLength) return null;
  const isDrawing = /<svg/i.test(new TextDecoder().decode(bytes.slice(0, 1024)));
  const url = URL.createObjectURL(new Blob([bytes], isDrawing ? { type: 'image/svg+xml' } : {}));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [width, height] = [image.naturalWidth || SIZE, image.naturalHeight || SIZE];
    const scale = isDrawing ? SIZE / Math.max(width, height) : Math.min(1, SIZE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    // Square, because the place on the key is.
    canvas.width = canvas.height = Math.max(1, Math.round(Math.max(width, height) * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const draw = (part: number) => { const [w, h] = [width * scale * part, height * scale * part]; context.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h); };
    draw(1);
    if (isDark(context.getImageData(0, 0, canvas.width, canvas.height).data)) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#fff';
      context.beginPath();
      context.roundRect(0, 0, canvas.width, canvas.height, canvas.width * .2);
      context.fill();
      draw(.76);
    }
    return canvas.toDataURL('image/png');
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

/** A dark sign without a background would disappear on a black key. */
export function isDark(pixels: ArrayLike<number>): boolean {
  let [light, visible] = [0, 0];
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3] < 128) continue;
    visible += 1;
    light += .2126 * pixels[at] + .7152 * pixels[at + 1] + .0722 * pixels[at + 2];
  }
  return visible > 0 && light / visible < 60;
}
