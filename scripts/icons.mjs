// Draws the icon of the application in every size that Windows and the Microsoft Store need.
// The shape comes from docs/images/logo.svg. Run: node scripts/icons.mjs (it draws in Microsoft Edge without a window).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const [back, front] = [...readFileSync(join(root, 'docs/images/logo.svg'), 'utf8').matchAll(/<path d="([^"]+)"/g)].map((found) => found[1]);

/** Name, size and whether the corners are round. The tile of the Store fills its whole square. */
const files = [];
for (const [name, size] of [['32x32', 32], ['128x128', 128], ['icon', 256]]) files.push([`src-tauri/icons/${name}.png`, size, true]);
const assets = 'src-tauri/msix/Assets/';
for (const [name, size] of [['Square150x150Logo', 150], ['Square150x150Logo.scale-200', 300]]) files.push([`${assets}${name}.png`, size, false]);
for (const [name, size] of [['Square44x44Logo', 44], ['Square44x44Logo.scale-200', 88], ['StoreLogo', 50], ['StoreLogo.scale-200', 100]]) files.push([`${assets}${name}.png`, size, true]);
for (const size of [16, 24, 32, 48, 256]) for (const end of ['', '_altform-unplated']) files.push([`${assets}Square44x44Logo.targetsize-${size}${end}.png`, size, true]);
const ico = [32, 16, 20, 24, 40, 48, 64, 128, 256];
for (const size of ico) files.push([`ico-${size}`, size, true]);

function draw(files, back, front) {
  document.body.textContent = JSON.stringify(files.map(([, size, round]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), context = canvas.getContext('2d');
    const paint = (from, to, x0, y0, x1, y1) => { const colors = context.createLinearGradient(x0, y0, x1, y1); colors.addColorStop(0, from); colors.addColorStop(1, to); return colors; };
    context.beginPath();
    context.roundRect(0, 0, size, size, round ? size * 0.2 : 0);
    context.fillStyle = paint('#2a1f52', '#100d1c', 0, 0, 0, size);
    context.fill();
    // Small icons need a bigger letter to be readable.
    const letter = size * (!round ? 0.56 : size <= 32 ? 0.8 : 0.68), scale = letter / 34;
    context.translate(size / 2 - 20 * scale, size / 2 - 20 * scale);
    context.scale(scale, scale);
    context.fillStyle = paint('#8465f5', '#5a3cc4', 0, 3, 0, 37);
    context.fill(new Path2D(back));
    context.fillStyle = paint('#cdbdff', '#a184ff', 4, 3, 36, 37);
    context.fill(new Path2D(front));
    return canvas.toDataURL('image/png').split(',')[1];
  }));
}

const folder = mkdtempSync(join(tmpdir(), 'icons-'));
try {
  const page = join(folder, 'icons.html');
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><body><script>(${draw})(${JSON.stringify(files)}, ${JSON.stringify(back)}, ${JSON.stringify(front)})</script>`);
  const answer = execFileSync(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(folder, 'profile')}`, '--dump-dom', pathToFileURL(page).href], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 });
  const pictures = JSON.parse(answer.match(/\["iVBOR[^\]]+\]/)[0]).map((text) => Buffer.from(text, 'base64'));
  files.forEach(([name], index) => { if (name.endsWith('.png')) writeFileSync(join(root, name), pictures[index]); });

  const drawn = ico.map((size) => pictures[files.findIndex(([name]) => name === `ico-${size}`)]);
  const head = Buffer.alloc(6 + 16 * ico.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(ico.length, 4);
  let place = head.length;
  ico.forEach((size, index) => {
    const at = 6 + 16 * index;
    head[at] = head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(drawn[index].length, at + 8);
    head.writeUInt32LE(place, at + 12);
    place += drawn[index].length;
  });
  writeFileSync(join(root, 'src-tauri/icons/icon.ico'), Buffer.concat([head, ...drawn]));
  console.log(`${files.length - ico.length} pictures and icon.ico with ${ico.length} sizes`);
} finally { try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Edge may still hold its folder. */ } }
