/** The moving avatar of Muse as an animation for the dial. */

export interface Film { size: number; /** How long each picture stays, in milliseconds. */ gap: number; /** Four bytes for a pixel: blue, green, red and nothing. */ frames: Uint8Array[]; /** A pencil of the application lies over the corner. */ pencil: boolean }

const HEADER = 16;
/** What the native part sends: the size, the time, the number of pictures and whether there is a pencil, and then the pictures. */
export function readFilm(bytes: ArrayBuffer): Film {
  const [size, gap, count, pencil] = new Uint32Array(bytes, 0, 4);
  const length = size * size * 4;
  if (!size || !count || bytes.byteLength !== HEADER + length * count) throw new Error('Nie można odczytać tego obrazu.');
  return { size, gap, pencil: pencil === 1, frames: Array.from({ length: count }, (_, index) => new Uint8Array(bytes, HEADER + index * length, length)) };
}

/** How different two pictures are, from every seventh pixel. */
export function difference(a: Uint8Array, b: Uint8Array): number {
  let all = 0;
  let count = 0;
  for (let at = 0; at < a.length; at += 28, count += 1) all += Math.abs(a[at] - b[at]) + Math.abs(a[at + 1] - b[at + 1]) + Math.abs(a[at + 2] - b[at + 2]);
  return all / count;
}

/** Where to cut, so that the last picture leads back to the first one with the smallest jump. */
export function loopOf(frames: Uint8Array[], least: number): [number, number] {
  let best: [number, number] = [0, frames.length];
  let smallest = Infinity;
  for (let from = 0; from < frames.length / 3; from += 2) {
    for (let to = from + least; to < frames.length; to += 1) {
      const jump = difference(frames[from], frames[to]);
      if (jump < smallest) { smallest = jump; best = [from, to]; }
    }
  }
  return best;
}

const letters = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** The picture itself, without the header of its file. */
function pictureOf(file: Uint8Array): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let at = 12; at + 8 <= file.length;) {
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + size % 2;
    if (letters(file, at) === 'VP8 ' || letters(file, at) === 'VP8L') return file.subarray(at, end);
    at = end;
  }
  throw new Error('Nie można odczytać tego obrazu.');
}

/** Puts WebP pictures of one size together into one that moves without an end. */
export function movingWebp(files: Uint8Array[], size: number, gap: number): Uint8Array<ArrayBuffer> {
  const pictures = files.map(pictureOf);
  const FRAME = 24;
  const total = 12 + 18 + 14 + pictures.reduce((all, { length }) => all + FRAME + length, 0);
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  let at = 0;
  const text = (words: string) => { for (const letter of words) file[at++] = letter.charCodeAt(0); };
  const number = (value: number, bytes: number) => { for (let index = 0; index < bytes; index += 1) file[at++] = value >>> index * 8 & 255; };
  text('RIFF'); view.setUint32(at, total - 8, true); at += 4; text('WEBP');
  text('VP8X'); number(10, 4); number(2, 4); number(size - 1, 3); number(size - 1, 3);
  text('ANIM'); number(6, 4); number(0, 4); number(0, 2);
  for (const picture of pictures) {
    text('ANMF'); number(FRAME - 8 + picture.length, 4); number(0, 3); number(0, 3); number(size - 1, 3); number(size - 1, 3); number(gap, 3); number(2, 1);
    file.set(picture, at); at += picture.length;
  }
  return file;
}

/** One breath of an avatar that stands still. */
const BREATH = 4800;
const STEP = 80;
/** Where the application draws its pencil over the picture, as parts of the size. */
const PENCIL = { from: 0.76, middle: 0.9, radius: 0.16 };

function toCanvas(pixels: Uint8Array, size: number, pencil: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const brush = canvas.getContext('2d', { alpha: false })!;
  const image = brush.createImageData(size, size);
  for (let at = 0; at < pixels.length; at += 4) { image.data[at] = pixels[at + 2]; image.data[at + 1] = pixels[at + 1]; image.data[at + 2] = pixels[at]; image.data[at + 3] = 255; }
  brush.putImageData(image, 0, 0);
  if (!pencil) return canvas;
  // The other side of the background lies over the pencil.
  const from = Math.round(size * PENCIL.from);
  brush.save();
  brush.beginPath(); brush.arc(size * PENCIL.middle, size * PENCIL.middle, size * PENCIL.radius, 0, Math.PI * 2); brush.clip();
  brush.translate(size, 0); brush.scale(-1, 1);
  brush.drawImage(canvas, 0, from, size - from, size - from, 0, from, size - from, size - from);
  brush.restore();
  return canvas;
}

/** The picture comes a little nearer and goes back, with a light around it. */
function breathe(picture: HTMLCanvasElement, size: number, part: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const brush = canvas.getContext('2d', { alpha: false })!;
  const wave = (1 - Math.cos(part * Math.PI * 2)) / 2;
  const side = size * (1.03 + 0.03 * wave);
  brush.drawImage(picture, (size - side) / 2 + Math.sin(part * Math.PI * 2) * size * 0.006, (size - side) / 2 - wave * size * 0.01, side, side);
  const light = brush.createRadialGradient(size / 2, size / 2, size * 0.4, size / 2, size / 2, size / 2);
  light.addColorStop(0, 'rgba(139, 92, 246, 0)');
  light.addColorStop(1, `rgba(139, 92, 246, ${0.25 + 0.45 * wave})`);
  brush.fillStyle = light;
  brush.fillRect(0, 0, size, size);
  return canvas;
}

const toWebp = (canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve, reject) => canvas.toBlob((blob) => {
  if (blob) blob.arrayBuffer().then((bytes) => resolve(new Uint8Array(bytes)), reject); else reject(new Error('Nie można odczytać tego obrazu.'));
}, 'image/webp', 0.9));

/** The avatar as it moves in its application, or as a breathing picture when it stands still there. */
export async function animateAvatar(bytes: ArrayBuffer): Promise<{ file: File; moves: boolean }> {
  const { size, gap, frames, pencil } = readFilm(bytes);
  const moves = frames.length > 1;
  const files: Uint8Array[] = [];
  if (moves) {
    const [from, to] = loopOf(frames, Math.min(frames.length - 1, Math.ceil(1500 / gap)));
    for (const frame of frames.slice(from, to)) files.push(await toWebp(toCanvas(frame, size, pencil)));
  } else {
    const picture = toCanvas(frames[0], size, pencil);
    for (let time = 0; time < BREATH; time += STEP) files.push(await toWebp(breathe(picture, size, time / BREATH)));
  }
  return { file: new File([movingWebp(files, size, moves ? gap : STEP)], 'avatar.webp', { type: 'image/webp' }), moves };
}
