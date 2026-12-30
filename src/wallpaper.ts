import { isDial, partOf } from './units.ts';
import type { Backdrop, Placing, Scene } from './types.ts';

/** The panel under the keys and where each key lies on it, in pixels. Measured with a camera by the HubDeck project. */
export const PANEL = { width: 480, height: 272 };
const COLUMNS = [5, 104, 203, 303, 402];
const ROWS = [1, 101, 199];
export const KEY_SIDE = 72;

/** The part of the picture behind one key, as the user sees it. */
export interface Wall { id: string; x: number; y: number; width: number; height: number; /** Percent of black over the picture. */ shade: number; placing?: Placing; animation?: string; smooth?: true; /** Drawn all the time, instead of a picture. */ scene?: Scene }

// The picture is large, so the description of a screen has only its number.
const numbers = new Map<string, string>();
const pictures: string[] = [];
function idOf(image: string): string {
  const known = numbers.get(image);
  if (known) return known;
  pictures.push(image);
  const id = `w${pictures.length}`;
  numbers.set(image, id);
  return id;
}
export const wallPicture = (id: string): string | undefined => pictures[Number(id.slice(1)) - 1];

/** Where the key lies on the picture as the user sees it, from the number of the key. */
export function placeOf(index: number, turn: number): { x: number; y: number } {
  const [left, top] = [COLUMNS[index % 5], ROWS[Math.floor(index / 5)]];
  const [right, bottom] = [PANEL.width - left - KEY_SIDE, PANEL.height - top - KEY_SIDE];
  const [x, y] = turn === 90 ? [bottom, left] : turn === 180 ? [right, bottom] : turn === 270 ? [top, right] : [left, top];
  return { x, y };
}

/** One picture over some of the keys, given by their numbers. */
export function spreadOver(image: string, keys: number[], index: number, turn: number, shade: number): Wall {
  const places = keys.map((key) => placeOf(key, turn));
  const [left, top] = [Math.min(...places.map(({ x }) => x)), Math.min(...places.map(({ y }) => y))];
  const [right, bottom] = [Math.max(...places.map(({ x }) => x)), Math.max(...places.map(({ y }) => y))];
  const { x, y } = placeOf(index, turn);
  return { id: idOf(image), x: x - left, y: y - top, width: right - left + KEY_SIDE, height: bottom - top + KEY_SIDE, shade };
}

const DIAL_SIDE = 240;
type Picture = Pick<Backdrop, 'kind' | 'shade' | 'placing' | 'animation' | 'smooth' | 'image' | 'scene'>;
/** `turn` is the clockwise turn of the module, so the picture stays upright and whole. The dial has a whole one of its own. */
export function wallOf({ kind, image, shade, placing, animation, smooth, scene }: Picture, control: string, turn: number): Wall | undefined {
  if (kind === 'scene' ? !scene : !image) return undefined;
  const id = kind === 'scene' ? '' : idOf(image!);
  const moving = kind === 'scene' ? { scene } : { ...(placing ? { placing } : {}), ...(animation ? { animation, ...(smooth ? { smooth: true as const } : {}) } : {}) };
  if (isDial(control)) return { id, x: 0, y: 0, width: DIAL_SIDE, height: DIAL_SIDE, shade, ...moving };
  const part = partOf(control);
  if (part?.kind !== 'keys') return undefined;
  const index = part.element;
  const upright = turn % 180 === 0;
  return { id, ...placeOf(index, turn), width: upright ? PANEL.width : PANEL.height, height: upright ? PANEL.height : PANEL.width, shade, ...moving };
}
