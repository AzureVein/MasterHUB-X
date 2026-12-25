/** The screens show about 24 pictures a second. */
const SHORTEST = 40;
const MOST_FRAMES = 300;

/** Frame `from` with the next one, `to`, drawn over it with the strength `mix`. */
export interface Mixed { from: number; to: number; mix: number; length: number }

/** As many frames as the screens can show. Those that the file does not have are mixed from the two next to them. */
export function mixFrames(frames: { index: number; length: number }[]): Mixed[] {
  const total = frames.reduce((sum, { length }) => sum + length, 0);
  const count = Math.min(MOST_FRAMES, Math.floor(total / SHORTEST));
  if (count <= frames.length) return frames.map(({ index, length }) => ({ from: index, to: index, mix: 0, length }));
  const step = total / count;
  let current = 0;
  let start = 0;
  return Array.from({ length: count }, (_, order) => {
    const time = order * step;
    while (time >= start + frames[current].length && current < frames.length - 1) { start += frames[current].length; current += 1; }
    const mix = Math.round((time - start) / frames[current].length * 100) / 100;
    const [from, to] = [frames[current].index, frames[(current + 1) % frames.length].index];
    // Whole milliseconds that add up to the time of the file.
    return { from, to: mix ? to : from, mix, length: Math.round((order + 1) * step) - Math.round(time) };
  });
}

/** How long each frame that is left lasts. Browsers show a frame without a time for 100 ms, and so do the screens. */
export function chooseFrames(lengths: number[]): { index: number; length: number }[] {
  const real = lengths.map((length) => length <= 10 ? 100 : length);
  const shortest = Math.max(SHORTEST, real.reduce((sum, length) => sum + length, 0) / MOST_FRAMES);
  const kept: { index: number; length: number }[] = [];
  real.forEach((length, index) => {
    const last = kept.at(-1);
    if (last && last.length < shortest - 1) last.length += length;
    else kept.push({ index, length });
  });
  return kept.map(({ index, length }) => ({ index, length: Math.round(length) }));
}
