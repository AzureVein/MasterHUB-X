/**
 * Records the animations of the README and of the list of functions.
 *   node scripts/clips/record.mjs            all of them
 *   node scripts/clips/record.mjs film call  only these
 * The interface has to be built first with `npm run build`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCENES } from './scenes.mjs';
import { animated, openStudio } from './studio.mjs';

/** A tab waits for its pictures most of the time, so several work together. */
const AT_ONCE = 6;
const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = `${root}docs/images/clips/`;
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in SCENES));
if (unknown.length) throw Error(`There is no clip named ${unknown.join(', ')}.`);
const names = wanted.length ? wanted : Object.keys(SCENES);
mkdirSync(folder, { recursive: true });
const studio = await openStudio(`${root}dist`);
let failed = 0;
try {
  const queue = [...names];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      try {
        const { frames, width, height } = await SCENES[name].play(studio);
        const file = animated(frames, width, height);
        const seconds = frames.reduce((sum, { ms }) => sum + ms, 0) / 1000;
        writeFileSync(`${folder}${name}.webp`, file);
        console.log(`${name}: ${seconds.toFixed(1)} s, ${frames.length} pictures, ${Math.round(file.length / 1024)} kB`);
      } catch (error) { failed++; console.log(`${name}: ${error.stack}`); }
    }
  }));
} finally { await studio.close(); }
process.exit(failed ? 1 : 0);
