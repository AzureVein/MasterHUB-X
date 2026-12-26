// Copies a new export of the 3D-printed stand to stand/. Usage: node scripts/update-stand.mjs <folder of the export>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Name in the export and the name that the README links to. The links never change, so they always lead to the newest files. */
const FILES = { '1-probka.3mf': '1-fit-test.3mf', '2-ramka.3mf': '2-frame.3mf', '3-podstawka.3mf': '3-base.3mf', 'stojak.step': 'stand.step' };

const folder = process.argv[2];
if (!folder) throw new Error('Give the folder of the export.');
// Everything is read and checked first, so that an incomplete export replaces nothing.
const files = Object.entries(FILES).map(([source, name]) => {
  const bytes = readFileSync(join(folder, source));
  const start = bytes.subarray(0, 12).toString('latin1');
  if (!start.startsWith(name.endsWith('.3mf') ? 'PK' : 'ISO-10303-21')) throw new Error(`${source} is not a valid file.`);
  return [name, bytes];
});
for (const [name, bytes] of files) {
  const target = new URL(`../stand/${name}`, import.meta.url);
  let old;
  try { old = readFileSync(target); } catch { /* It is new. */ }
  const same = old?.equals(bytes);
  if (!same) writeFileSync(target, bytes);
  console.log(`${name}: ${same ? 'no change' : 'updated'}`);
}
