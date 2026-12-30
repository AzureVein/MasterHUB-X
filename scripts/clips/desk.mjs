/** The usual scene: some keys or the dial on the left, and what happens on the computer on the right. */
import { keys, open, profile } from './play.mjs';

export const SIZE = [720, 450];
const CSS = `
#show .pc { position: absolute; left: 300px; top: 0; width: 420px; height: 450px; box-sizing: border-box; padding: 24px 24px 24px 12px; background: linear-gradient(90deg, #15141c00, #15141c 26px); }
#show .screen { position: relative; width: 100%; height: 100%; border-radius: 14px; overflow: hidden; background: linear-gradient(150deg, #2b2350, #14202f 70%, #123a3d); box-shadow: 0 0 0 2px #3a354b, 0 14px 40px #000a; font-size: 17px; }
#show .w { position: absolute; border-radius: 9px; background: #f5f5f9; color: #23222c; box-shadow: 0 10px 26px #0008; overflow: hidden; }
#show .w > .t { height: 26px; padding: 0 10px; display: flex; align-items: center; background: var(--c, #4f7cff); color: #fff; font-size: 13px; font-weight: 600; }
#show .w > .b { padding: 14px; line-height: 1.55; } #show .dark { background: #17161f; color: #dcd8ec; }
#show .words { height: 9px; margin: 9px 0; border-radius: 5px; background: #c9ccd8; } #show .dark .words { background: #3a3850; }
#show .mid { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; text-align: center; }
#show .big { font-size: 44px; font-weight: 650; letter-spacing: -1px; } #show .soft { color: #bdb7d6; font-size: 16px; }
#show .chip { padding: 5px 12px; border-radius: 14px; background: #ffffff1c; font-weight: 600; font-size: 14px; }
#show .meter { width: 240px; height: 12px; border-radius: 6px; background: #ffffff24; overflow: hidden; } #show .meter i { display: block; height: 100%; width: 100%; border-radius: 6px; background: #a78bfa; transform-origin: left; transition: transform .16s; }
#show .row { display: flex; align-items: center; gap: 12px; } #show .cover { width: 112px; height: 112px; border-radius: 10px; object-fit: cover; }
#show .cap { min-width: 26px; padding: 6px 10px; border-radius: 7px; background: #f5f5f9; color: #23222c; box-shadow: 0 3px 0 #9a97ad; font-weight: 600; text-align: center; }
#show mark { background: #b9a8ff; color: inherit; } #show code { font: 14px/1.7 Consolas, monospace; } #show .ok { color: #35b877; font-weight: 600; } #show .off { opacity: .25; }
#show [data-in] { opacity: 0; }
`;
export const win = (css, title, body, color = '#4f7cff', dark = '') => `<div class="w ${dark}" style="${css};--c:${color}"><div class="t">${title}</div><div class="b">${body}</div></div>`;
export const lines = (n, width = 100) => Array.from({ length: n }, (_, i) => `<div class="words" style="width:${width - (i % 3) * 17}%"></div>`).join('');
export const middle = (body) => `<div class="mid">${body}</div>`;
export const meter = (name, part) => `<div class="row"><span style="width:92px;text-align:right" class="soft">${name}</span><div class="meter" style="width:170px"><i data-meter="${name}" style="transform:scaleX(${part})"></i></div></div>`;

/** `actions` are the six keys on the left, from the top. Without them it is the dial, with the knobs above it when `knob` is given. */
async function begin(studio, { actions, dial, knob, screen, more = {}, settings, css = '', start, prepare }) {
  const [a, b, c, d, e, f] = actions ?? [];
  const bound = { ...keys(a, b, null, null, null, c, d, null, null, null, e, f), ...(dial ? { dial } : {}), ...(knob ? { 'knob-1': knob } : {}) };
  const s = await open(studio, { size: SIZE, ...(knob ? { view: [2100, 1000] } : {}), settings, start, css: CSS + css, prepare, profiles: [profile('a', 'Desk', bound, more), ...(more.others ?? [])] });
  const at = knob ? ['knob-1', 'dial'] : actions ? ['button-1', 'button-12'] : ['dial'];
  const [left, top, w, h] = await s.around(at.map((id) => `[data-control=${id}]`), 0).then(async () => {
    const [first, last] = [await s.box(`[data-control=${at[0]}]`), await s.box(`[data-control=${at.at(-1)}]`)];
    return [first[0], first[1], last[0] + last[2] - first[0], last[1] + last[3] - first[1]];
  });
  const width = actions ? h / 0.86 * SIZE[0] / SIZE[1] : w / 0.375;
  if (knob) {
    const [x, y, w, h] = [await s.box('[data-module=knobs]'), await s.box('[data-module=dial]')].reduce(([x, y, w], next) => [x, y, w, next[1] + next[3] - y]);
    const wide = h / 0.94 * SIZE[0] / SIZE[1];
    await s.cut({ x: x + w / 2 - wide * 0.215, y: y + h / 2 - s.height(wide) / 2, w: wide });
  } else await s.cut({ x: left + w / 2 - width * (actions ? 0.215 : 0.215), y: top + h / 2 - s.height(width) / 2, w: width });
  await s.show(`<div class="pc"><div class="screen">${screen}</div></div>`);
  const into = (selector, from = 'translateY(12px)') => s.change(`for(const e of show.querySelectorAll(${JSON.stringify(selector)}))e.animate([{opacity:0,transform:'${from}'},{opacity:1,transform:'none'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'})`);
  return {
    ...s, into,
    out: (selector) => s.change(`for(const e of show.querySelectorAll(${JSON.stringify(selector)}))e.animate([{opacity:1},{opacity:0}],{duration:220,fill:'forwards'})`),
    move: (selector, frames, duration = 420) => s.change(`for(const e of show.querySelectorAll(${JSON.stringify(selector)}))e.animate(${JSON.stringify(frames)},{duration:${duration},easing:'cubic-bezier(.3,0,.1,1)',fill:'forwards'})`),
    text: (selector, words) => s.change(`show.querySelector(${JSON.stringify(selector)}).textContent=${JSON.stringify(words)}`),
    html: (selector, code) => s.change(`show.querySelector(${JSON.stringify(selector)}).innerHTML=${JSON.stringify(code)}`),
    /** The time on the screens moves once a second. */
    seconds: async (n) => { for (let i = 0; i < n; i++) { await s.wait(1000); await s.emit('display-tick', null); } },
    /** Volumes and other levels in percent, as Windows would tell them. */
    levels: (now) => s.emit('control-levels', now),
    level: (name, part) => s.change(`show.querySelector('[data-meter="${name}"]').style.transform='scaleX(${part})'`),
    write: async (selector, words, ms = 45) => { for (let i = 1; i <= words.length; i += 2) { await s.change(`show.querySelector(${JSON.stringify(selector)}).textContent=${JSON.stringify(words.slice(0, i + 1))}`); await s.wait(ms); } },
    computer: (now = {}) => s.emit('computer', { microphoneMuted: false, call: null, callName: null, dark: false, unread: null, ...now }),
    song: (now = {}) => s.emit('song', { title: 'Midnight City Lights', artist: 'Night Train', playing: true, time: [61, 215], cover: 77, shuffle: false, repeat: 'off', spotify: true, ...now }),
  };
}

/** `shows` are the functions that the clip explains. `run` plays the scene; before it the beginning stands for a moment, and after it the end. */
export const scene = (shows, options, run, { before, first = 700, last = 1300 } = {}) => ({ shows, play: async (studio) => {
  const s = await begin(studio, options);
  await before?.(s);
  await s.pass(600);
  s.start();
  await s.wait(first);
  await run(s);
  await s.wait(last);
  return s.finish();
} });
export const KEY = ['button-1', 'button-2', 'button-6', 'button-7', 'button-11', 'button-12'];

/** A scene without a computer: all keys, the knobs and the dial, for functions that change the modules. */
export const wide = (shows, { actions, other, pages, sides, ...more }, run) => ({ shows, play: async (studio) => {
  const look = { theme: 'violet', homeTheme: 'violet', looks: { dial: { show: { type: 'clock' } }, ...sides } };
  const s = await open(studio, { size: SIZE, css: CSS, ...more, profiles: [profile('a', 'Desk', actions, { ...look, pages }), ...(other ? [profile('b', 'Film', other, { ...look, theme: 'ember', homeTheme: 'ember' })] : [])] });
  await s.cut(await s.around('.base-grid', 0.06));
  await s.pass(600);
  s.start();
  await s.wait(700);
  await run({ ...s, levels: (now) => s.emit('control-levels', now) });
  await s.wait(1300);
  return s.finish();
} });
