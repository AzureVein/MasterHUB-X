/** Opens the built interface in a hidden Microsoft Edge and turns its pictures into animated WebP files. */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const text = JSON.stringify;

async function connect(address) {
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const waiting = new Map();
  const problems = [];
  let count = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.exception?.description ?? 'exception');
    const [resolve, reject] = waiting.get(message.id) ?? [];
    waiting.delete(message.id);
    if (message.error) reject?.(Error(message.error.message)); else resolve?.(message.result);
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++count, [resolve, reject]); socket.send(text({ id: count, method, params })); });
  const run = async (expression) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n${expression.slice(0, 200)}`);
    return result.value;
  };
  return { call, run, problems, close: () => socket.close() };
}

export async function openStudio(folder) {
  if (!EDGE) throw Error('Microsoft Edge was not found.');
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
    const file = join(folder, path);
    if (!file.startsWith(normalize(folder)) || !existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const home = `http://127.0.0.1:${server.address().port}/`;
  const data = mkdtempSync(join(tmpdir(), 'masterhub-x-clips-'));
  const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${data}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-background-networking', ...(process.env.CLIPS_EDGE?.split(' ') ?? []), 'about:blank'], { stdio: 'ignore' });
  const portFile = join(data, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await sleep(50);
  await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const tab = async () => connect((await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()).webSocketDebuggerUrl);
  const close = async () => {
    server.close();
    spawnSync('taskkill', ['/pid', String(edge.pid), '/t', '/f'], { stdio: 'ignore' });
    for (let i = 0; i < 20; i++) { try { rmSync(data, { recursive: true, force: true }); return; } catch { await sleep(200); } }
  };
  return { home, tab, close };
}

/** One scene in a tab of its own. `size` is that of the recorded picture. */
export async function openScene({ home, tab }, { profiles, macros = [], settings = {}, start, without, css = '', size: [width, height], fps: smooth = 20, prepare = '', quality = 0.8, view = [1600, 1000] }) {
  /** A quick look with fewer pictures: `CLIPS_FPS=5`. */
  const fps = Number(process.env.CLIPS_FPS) || smooth;
  const page = await tab();
  const encoder = await tab();
  await page.call('Runtime.enable');
  await page.call('Page.enable');
  await page.call('Emulation.setDeviceMetricsOverride', { width: view[0], height: view[1], deviceScaleFactor: 1, mobile: false });
  await page.call('Emulation.setTimezoneOverride', { timezoneId: 'Europe/London' });
  await page.call('Emulation.setLocaleOverride', { locale: 'en-GB' });
  const stored = { 'masterhubx.settings.v1': text({ autoConnect: true, language: 'en', ...settings }), 'masterhubx.activeProfile.v1': profiles[0].id, 'masterhubx.profiles.v2': text(profiles), 'masterhubx.macros.v1': text(macros) };
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `if(location.href.startsWith(${text(home)})){window.__start=${text(start ?? null)}??undefined;window.__without=${text(without ?? null)}??undefined;${readFileSync(join(HERE, 'fake.js'), 'utf8')}for(const [k,v] of Object.entries(${text(stored)}))localStorage.setItem(k,v);;${readFileSync(join(HERE, 'samples.js'), 'utf8')};${prepare}}` });
  await page.call('Page.navigate', { url: home });
  for (let i = 0; i < 100 && !await page.run('document.readyState==="complete"&&!!window.__step').catch(() => false); i++) await sleep(50);
  await page.run(`(()=>{const s=document.createElement('style');s.textContent=${text(`${readFileSync(join(HERE, 'clips.css'), 'utf8')}\n${css}`)};document.head.append(s)})()`);
  /** Time without pictures, to get to the beginning. */
  const pass = async (ms, step = 50) => { for (let left = ms; left > 0; left -= step) await page.run(`__step(${step})`); };
  for (let i = 0; i < 80 && !await page.run('!!document.querySelector(".base-grid")'); i++) { await pass(100); await sleep(30); }
  // The page learns its size only when it is drawn.
  for (let i = 0; i < 3; i++) { await pass(500); await page.call('Page.captureScreenshot', { format: 'jpeg', quality: 10 }); }
  await pass(300);

  const frames = [];
  let recording = false;
  let camera = { x: 0, y: 0, w: view[0] };
  await encoder.run(`(()=>{const c=new OffscreenCanvas(${width},${height}),g=c.getContext('2d',{willReadFrequently:true});let last=null;
    window.encode=async(data,quality)=>{const b=await(await fetch('data:image/png;base64,'+data)).blob();g.drawImage(await createImageBitmap(b),0,0);const now=g.getImageData(0,0,${width},${height}),a=new Uint32Array(now.data.buffer);
      let x0=${width},y0=${height},x1=-1,y1=-1;if(last){for(let y=0,i=0;y<${height};y++)for(let x=0;x<${width};x++,i++)if(a[i]!==last[i]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;y1=y}if(x1<0)return null;x0&=~1;y0&=~1}else{x0=0;y0=0;x1=${width - 1};y1=${height - 1}}last=a;
      const w=x1-x0+1,h=y1-y0+1,o=new OffscreenCanvas(w,h);o.getContext('2d').putImageData(now,-x0,-y0);const out=new Uint8Array(await(await o.convertToBlob({type:'image/webp',quality})).arrayBuffer());let s='';for(let i=0;i<out.length;i+=8192)s+=String.fromCharCode(...out.subarray(i,i+8192));return [x0,y0,w,h,btoa(s)]}})()`);
  let packing;
  const look = async (ms) => {
    const { x, y, w } = camera;
    const { data } = await page.call('Page.captureScreenshot', { format: 'png', clip: { x, y, width: w, height: w * height / width, scale: width / w }, optimizeForSpeed: true });
    // The next picture is taken while this one is being packed.
    await packing;
    packing = encoder.run(`encode(${text(data)},${quality})`).then((made) => {
      if (made) frames.push({ x: made[0], y: made[1], w: made[2], h: made[3], ms, bytes: Buffer.from(made[4], 'base64') }); else frames.at(-1).ms += ms;
    });
  };
  const tick = 1000 / fps;
  /** `during` gets the part of the time that has passed, from 0 to 1. */
  const wait = async (ms, during) => {
    const steps = Math.max(1, Math.round(ms / tick));
    for (let i = 1; i <= steps; i++) {
      await during?.(i / steps);
      await page.run(`__step(${tick})`);
      if (recording) await look(tick);
    }
  };
  const box = (selector) => page.run(`(()=>{const e=document.querySelector(${text(selector)});if(!e)throw Error('missing '+${text(selector)});const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`);
  return {
    page, wait, pass, box, tick,
    start: () => { recording = true; },
    emit: (event, payload) => page.run(`__emit(${text(event)},${text(payload)})`),
    /** The picture is `w` pixels of the page wide. */
    aim: (next) => { camera = next; },
    camera: () => camera,
    height: (w) => w * height / width,
    finish: async () => {
      await packing;
      if (page.problems.length) throw Error(page.problems[0]);
      page.close(); encoder.close();
      return { frames, width, height };
    },
  };
}

const number = (value, size) => { const bytes = Buffer.alloc(size); bytes.writeUIntLE(value, 0, size); return bytes; };
const chunk = (name, data) => Buffer.concat([Buffer.from(name), number(data.length, 4), data, Buffer.alloc(data.length % 2)]);
/** Puts pictures together. Each holds only the part that has changed. */
export function animated(frames, width, height) {
  const parts = [chunk('VP8X', Buffer.concat([number(2, 4), number(width - 1, 3), number(height - 1, 3)])), chunk('ANIM', Buffer.concat([number(0, 4), number(0, 2)]))];
  for (const { x, y, w, h, ms, bytes } of frames) {
    const data = [];
    for (let at = 12; at < bytes.length;) {
      const size = 8 + bytes.readUInt32LE(at + 4);
      if (['VP8 ', 'VP8L', 'ALPH'].includes(bytes.toString('latin1', at, at + 4))) data.push(bytes.subarray(at, at + size + size % 2));
      at += size + size % 2;
    }
    parts.push(chunk('ANMF', Buffer.concat([number(x / 2, 3), number(y / 2, 3), number(w - 1, 3), number(h - 1, 3), number(Math.round(ms), 3), number(2, 1), ...data])));
  }
  const body = Buffer.concat([Buffer.from('WEBP'), ...parts]);
  return Buffer.concat([Buffer.from('RIFF'), number(body.length, 4), body]);
}
