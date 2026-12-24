import { getProgramIcon } from './lib';
import { loadSiteIcon, storedSiteIcon } from './siteIcons';

/** Websites have an address, and programs a path or a file name. */
const isSite = (source: string) => /^https?:/i.test(source);

/** Icons as PNG pictures by the source, `null` when a program or a website has none. They stay until the application ends. */
const icons = new Map<string, string | null>();
const waiting = new Map<string, Promise<string | null>>();
/** One after another: Windows reads them from the disk. */
let last: Promise<unknown> = Promise.resolve();

/** Undefined until the icon is loaded. */
export const readyIcon = (source: string): string | null | undefined => isSite(source) ? stored(source.toLowerCase()) : icons.get(source.toLowerCase());
/** False also for an icon from the storage, which may be old. */
export const isLoaded = (source: string) => icons.has(source.toLowerCase());

/** Read once from the storage, because the screens ask often. */
const fromStorage = new Map<string, string | undefined>();
function stored(site: string): string | null | undefined {
  if (icons.has(site)) return icons.get(site);
  if (!fromStorage.has(site)) fromStorage.set(site, storedSiteIcon(site));
  return fromStorage.get(site);
}

/** Null when there is none now. A website that could not be reached is asked again by the next call. */
export function loadIcon(source: string): Promise<string | null> {
  const key = source.toLowerCase();
  const ready = icons.get(key);
  if (ready !== undefined) return Promise.resolve(ready);
  if (isSite(source)) {
    // Not in the queue, because a site may answer slowly.
    const asked = waiting.get(key) ?? loadSiteIcon(key).then((picture) => { icons.set(key, picture); return picture; }, () => null).finally(() => waiting.delete(key));
    waiting.set(key, asked);
    return asked;
  }
  const started = waiting.get(key) ?? last.then(() => getProgramIcon(source)).then(toPicture, () => null).then((picture) => { icons.set(key, picture); waiting.delete(key); return picture; });
  waiting.set(key, started);
  last = started;
  return started;
}

/** Width and height, then RGBA pixels. */
function toPicture(bytes: ArrayBuffer): string | null {
  if (bytes.byteLength < 8) return null;
  const sizes = new DataView(bytes);
  const canvas = document.createElement('canvas');
  canvas.width = sizes.getUint32(0, true);
  canvas.height = sizes.getUint32(4, true);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes, 8), canvas.width, canvas.height), 0, 0);
  return canvas.toDataURL('image/png');
}
