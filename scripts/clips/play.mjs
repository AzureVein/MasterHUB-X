/** What the scenes are made of: profiles, presses, turns, the camera and the things drawn above the modules. */
import { openScene } from './studio.mjs';

export const profile = (id, name, bindings, more = {}) => {
  const labels = (keys) => Object.fromEntries(Object.entries(keys).filter(([control, { press }]) => press?.name && control !== 'dial').map(([control, { press }]) => [control, { label: press.name }]));
  const looks = (keys, own = {}) => { const all = labels(keys); for (const [control, look] of Object.entries(own)) all[control] = { ...all[control], ...look }; return all; };
  return {
    id, name, orientation: 'landscape', rows: 'base', moduleOrder: ['dial', 'knobs', 'keys', 'faders', 'roller'], moduleGap: 18, theme: 'color', createdAt: 1, ...more,
    bindings, looks: looks(bindings, more.looks), pages: (more.pages ?? []).map((page) => ({ ...page, looks: looks(page.bindings, page.looks) })),
  };
};
export const on = (type, param, name) => ({ press: { type, ...(param ? { param } : {}), ...(name ? { name } : {}) } });
export const keys = (...actions) => Object.fromEntries(actions.flatMap((action, index) => (action ? [[`button-${index + 1}`, action]] : [])));

const ease = (part) => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);
const between = (from, to, part) => from + (to - from) * part;

export async function open(studio, options) {
  const scene = await openScene(studio, options);
  const { page, wait, box, emit } = scene;
  /** Things above the modules are placed as in a picture of this width. */
  const width = options.wide ?? options.size[0];
  await page.run(`(()=>{for(const id of ['show','finger']){const e=document.createElement('div');e.id=id;document.body.append(e)}document.querySelector('[data-control=fader-3]').dispatchEvent(new MouseEvent('click',{bubbles:true}))})()`);
  await scene.pass(300);
  const place = () => { const { x, y, w } = scene.camera(); return page.run(`(()=>{const e=document.querySelector('#show');e.style.width='${width}px';e.style.height='${scene.height(width)}px';e.style.transform='translate(${x}px,${y}px) scale(${w / width})'})()`); };
  /** A frame around some elements, with free room at the sides in parts of the picture. */
  const around = async (selectors, room = 0.08, shift = [0, 0]) => {
    const boxes = await Promise.all([selectors].flat().map(box));
    const [left, top] = [0, 1].map((side) => Math.min(...boxes.map((item) => item[side])));
    const [right, bottom] = [0, 1].map((side) => Math.max(...boxes.map((item) => item[side] + item[side + 2])));
    const w = Math.max(right - left, (bottom - top) * width / scene.height(width)) * (1 + 2 * room);
    return { x: (left + right) / 2 - w / 2 + shift[0] * w, y: (top + bottom) / 2 - scene.height(w) / 2 + shift[1] * w, w };
  };
  const cut = async (to) => { scene.aim(to); await place(); };
  const fly = async (to, ms = 900) => {
    const from = { ...scene.camera() };
    await wait(ms, async (part) => { const at = ease(part); const w = between(from.w, to.w, at); const near = from.w === to.w ? at : (from.w - w) / (from.w - to.w); scene.aim({ x: between(from.x, to.x, near), y: between(from.y, to.y, near), w }); await place(); });
  };
  const finger = async (control, down) => {
    const [x, y, w, h] = control ? await box(`[data-control=${control}]`) : [0, 0, 0, 0];
    const size = Math.min(w, h) * (control === 'dial' ? 0.14 : 0.36);
    await page.run(`(()=>{const e=document.querySelector('#finger');${control ? `e.style.width=e.style.height='${size}px';e.style.left='${x + w * 0.72 - size / 2}px';e.style.top='${y + h * 0.72 - size / 2}px';` : ''}e.style.transition='opacity .14s, transform .14s';e.style.opacity=${down ? 1 : 0};e.style.transform='scale(${down ? 1 : 1.5})'})()`);
  };
  const event = (control, eventType, more = {}) => {
    const [kind, index] = control === 'dial' ? [eventType.includes('Rot') ? 'dialRotation' : 'dialButton', null] : [control.split('-')[0].replace('knob', eventType.includes('Rot') ? 'knob' : 'knobButton'), Number(control.split('-')[1])];
    return emit('hardware-event', { deviceId: 't', controlType: kind, controlIndex: index, eventType, value: null, previous: null, direction: null, rawDirection: null, timestampMs: 0, ...more });
  };
  const down = async (control) => { await finger(control, true); await wait(180); await event(control, control === 'dial' ? 'dialButtonPressed' : 'buttonPressed'); await wait(60); };
  const up = async (control) => { await event(control, control === 'dial' ? 'dialButtonReleased' : 'buttonReleased'); await finger(control, false); await wait(80); };
  return {
    ...scene, around, cut, fly, down, up,
    /** `what` happens at the moment of the press. */
    press: async (control, what) => { await down(control); await what?.(); await up(control); },
    turn: async (control, steps, what, ms = 90) => {
      for (let i = 1; i <= Math.abs(steps); i++) {
        await event(control, control === 'dial' ? 'dialRotated' : 'knobRotated', { direction: steps > 0 ? 'clockwise' : 'counterClockwise' });
        await what?.(i * Math.sign(steps));
        await wait(ms);
      }
    },
    /** Things above the modules, in pixels of the recorded picture. */
    show: async (html) => { await page.run(`document.querySelector('#show').innerHTML=${JSON.stringify(html)}`); await place(); },
    change: (code) => page.run(`(()=>{const show=document.querySelector('#show');${code}})()`),
    caption: (words) => page.run(`(()=>{const show=document.querySelector('#show');let e=show.querySelector('.caption');if(!e){e=document.createElement('div');e.className='caption';show.append(e)}e.textContent=${JSON.stringify(words)};e.animate([{opacity:0,translate:'0 8px'},{opacity:1,translate:'0 0'}],{duration:350,easing:'ease-out'})})()`),
  };
}
