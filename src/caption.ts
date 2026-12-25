/** Lines of a caption on a screen, also the ones that come from wrapping. */
export const MOST_LINES = 5;
/** Height of a line for a font size of 1. */
const LINE = 1.16;

/** Width of a text for a font size of 1. */
export type Measure = (text: string) => number;

const cut = (text: string, room: number, measure: Measure): string => {
  if (measure(text) <= room) return text;
  let shown = text;
  while (shown.length > 1 && measure(`${shown}…`) > room) shown = shown.slice(0, -1);
  return `${shown.trimEnd()}…`;
};

/** Breaks between words, and inside a word only when it is longer than a whole line. `room` is for a font size of 1. */
export function wrapText(text: string, room: number, measure: Measure, most = MOST_LINES): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (let word of paragraph.trim().split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word;
      if (measure(longer) <= room) { line = longer; continue; }
      if (line) lines.push(line);
      while (measure(word) > room && word.length > 1) {
        let fits = word.length - 1;
        while (fits > 1 && measure(word.slice(0, fits)) > room) fits -= 1;
        lines.push(word.slice(0, fits));
        word = word.slice(fits);
      }
      line = word;
    }
    lines.push(line);
  }
  while (lines.length > 1 && !lines.at(-1)) lines.pop();
  if (lines.length <= most) return lines;
  return [...lines.slice(0, most - 1), cut(lines.slice(most - 1).join(' '), room, measure)];
}

export interface Block { lines: string[]; size: number; /** Distance between the lines. */ step: number; height: number }

/** A caption in the wanted size, or a smaller one when it would not fit. `widthFor` is the room of a block with this height. */
export function captionBlock(text: string, wanted: number, tallest: number, widthFor: (height: number) => number, measure: Measure): Block {
  const smallest = wanted * 0.55;
  for (let size = wanted; ; size = Math.max(smallest, size * 0.94)) {
    // A round screen has less room for more lines.
    let block: Block | undefined;
    for (let count = 1; count <= MOST_LINES && !block; count += 1) {
      const lines = wrapText(text, widthFor(count * size * LINE) / size, measure);
      if (lines.length <= count) block = { lines, size, step: size * LINE, height: lines.length * size * LINE };
    }
    block ??= { lines: wrapText(text, widthFor(tallest) / size, measure), size, step: size * LINE, height: MOST_LINES * size * LINE };
    const broken = text.split(/\s+/).some((word) => !block.lines.some((line) => line.split(' ').includes(word)));
    if (size <= smallest || (block.height <= tallest && !broken)) return block;
  }
}

/** The whole block stays on the screen. */
export const blockTop = (middle: number, height: number, side: number) => Math.min(Math.max(middle - height / 2, 1), Math.max(1, side - 1 - height));

/** The larger free place next to a caption. */
export function freePlace(top: number, height: number, [from, to]: readonly [number, number], gap: number): [number, number] {
  const above: [number, number] = [from, top - gap];
  const below: [number, number] = [top + height + gap, to];
  return above[1] - above[0] >= below[1] - below[0] ? above : below;
}
