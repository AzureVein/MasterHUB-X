/** The screens show about 24 pictures a second. */
const SHORTEST = 40;
const MOST_FRAMES = 300;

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
