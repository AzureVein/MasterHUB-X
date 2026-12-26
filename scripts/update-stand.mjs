// Copies a new export of the 3D-printed stand to stand/. Usage: node scripts/update-stand.mjs <folder of the export>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

/** Name in the export and the name that the README links to. The links never change, so they always lead to the newest files. */
const FILES = { '1-probka.3mf': '1-fit-test.3mf', '2-ramka.3mf': '2-frame.3mf', '3-podstawka.3mf': '3-base.3mf', 'stojak.step': 'stand.step' };

/** Names of the parts inside the print files, so that a frame is never published as a base. */
const PARTS = { '1-fit-test.3mf': ['Podstawka', 'Ramka'], '2-frame.3mf': ['Ramka'], '3-base.3mf': ['Podstawka'] };

/** The names of the objects in a 3MF file, which is a ZIP archive. */
function partsOf(bytes) {
  let at = bytes.readUInt32LE(bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16);
  while (bytes.readUInt32LE(at) === 0x02014b50) {
    const [method, size, name, extra, comment] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32)];
    if (bytes.toString('utf8', at + 46, at + 46 + name) === '3D/3dmodel.model') {
      const file = bytes.readUInt32LE(at + 42);
      const from = file + 30 + bytes.readUInt16LE(file + 26) + bytes.readUInt16LE(file + 28);
      const data = bytes.subarray(from, from + size);
      return [...(method ? inflateRawSync(data) : data).toString('utf8').matchAll(/<object [^>]*name="([^"]*)"/g)].map((match) => match[1]).sort();
    }
    at += 46 + name + extra + comment;
  }
  return [];
}

const folder = process.argv[2];
if (!folder) throw new Error('Give the folder of the export.');
// Everything is read and checked first, so that an incomplete export replaces nothing.
const files = Object.entries(FILES).map(([source, name]) => {
  const bytes = readFileSync(join(folder, source));
  const start = bytes.subarray(0, 12).toString('latin1');
  if (!start.startsWith(name.endsWith('.3mf') ? 'PK' : 'ISO-10303-21')) throw new Error(`${source} is not a valid file.`);
  if (PARTS[name] && partsOf(bytes).join() !== PARTS[name].join()) throw new Error(`${source} holds other parts: ${partsOf(bytes).join(', ') || 'none'}.`);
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
