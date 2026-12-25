import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storePage, viewPage } from '../src/keyPages.ts';
import { faceOf, styleKeys, styleProfile } from '../src/looks.ts';
import { loadProfiles, newProfile } from '../src/storage.ts';
import { STYLE_SETS } from '../src/styleSets.ts';
import { wallOf, wallPicture } from '../src/wallpaper.ts';

const STATE = { index: 0, active: false };
const names = () => undefined;
const IMAGE = 'data:image/jpeg;base64,x';
const profile = (look, more = {}) => ({ ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'mute' } } }, looks: { 'button-1': look }, ...more });
const face = (source, live) => faceOf(source, 'button-1', STATE, names, live);

test('an active function has a look of its own', () => {
  const source = profile({ label: 'Mikrofon', color: '#111111', on: { label: 'Cisza', fill: '#b3202c' } });
  assert.deepEqual([face(source).title, face(source).fill, face(source, { status: 'off' }).chosen], ['Mikrofon', undefined, undefined]);
  const on = face(source, { status: 'on' });
  assert.deepEqual([on.title, on.fill, on.color, on.chosen], ['Cisza', '#b3202c', '#111111', true]);
});

test('the wallpaper is one picture for every turn of the module', () => {
  const wallpaper = { image: IMAGE, shade: 20 };
  const at = (key, turn) => { const { x, y, width, height } = wallOf(wallpaper, `button-${key}`, turn); return [x, y, width, height]; };
  assert.deepEqual(at(1, 0), [5, 1, 480, 272]);
  assert.deepEqual(at(15, 0), [402, 199, 480, 272]);
  // The key in the upper left corner, as the user sees it.
  assert.deepEqual([[11, 90], [15, 180], [5, 270]].map(([key, turn]) => at(key, turn).slice(0, 2)), [[1, 5], [6, 1], [1, 6]]);
  assert.equal(wallPicture(wallOf(wallpaper, 'button-3', 0).id), IMAGE);
  assert.equal(wallOf(wallpaper, 'dial', 0), undefined);
  assert.ok(face(profile({ fill: '#111111' }, { wallpaper })).wall);
  assert.equal(face(profile({ image: IMAGE }, { wallpaper })).wall, undefined);
  assert.equal(face(profile({ on: { fill: '#111111' } }, { wallpaper }), { status: 'on' }).fill, '#111111');
});

test('a page may have a wallpaper of its own or the shared one', () => {
  const page = (id, more) => ({ id, name: id, bindings: {}, looks: {}, ...more });
  const shared = { image: IMAGE, shade: 20, everywhere: true };
  const own = { image: `${IMAGE}2`, shade: 0 };
  const source = profile({}, { wallpaper: shared, pages: [page('one'), page('two', { wallpaper: own })] });
  assert.deepEqual([viewPage(source, 'one').wallpaper, viewPage(source, 'two').wallpaper], [shared, own]);
  assert.equal(viewPage({ ...source, wallpaper: { ...shared, everywhere: undefined } }, 'one').wallpaper, undefined);
  const stored = storePage(source, 'two', viewPage(source, 'two'));
  assert.deepEqual([stored.wallpaper, stored.pages[1].wallpaper], [shared, own]);
});

test('a style keeps texts, pictures and places', () => {
  const neon = STYLE_SETS.find(({ id }) => id === 'neon').style;
  const looks = styleKeys({ 'button-1': { label: 'A', textY: 9, frame: '#ffffff', image: IMAGE } }, neon);
  assert.deepEqual(looks['button-1'], { label: 'A', textY: 9, image: IMAGE, ...neon });
  assert.deepEqual(looks['button-15'], neon);
  assert.deepEqual(styleKeys(looks, {})['button-1'], { label: 'A', textY: 9, image: IMAGE });
  const whole = styleProfile({ ...profile({}), dialMenu: true, bindings: { dial: { 'menu-1': { type: 'volume' } } }, pages: [{ id: 'p', name: 'P', bindings: {}, looks: {} }] }, neon);
  assert.deepEqual([whole.looks['dial:menu-1'], whole.pages[0].looks['button-2']], [neon, neon]);
});

test('the new settings are stored and checked', () => {
  const stored = { ...profile({ fill: '#112233', fill2: 'red', frame: '#445566', filled: true, on: { fill: '#000000', on: { fill: '#ffffff' } } }), wallpaper: { image: IMAGE, shade: 400 } };
  const data = { 'masterhubx.profiles.v2': JSON.stringify([stored]) };
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem() {} };
  const read = loadProfiles().profiles[0];
  assert.deepEqual(read.looks['button-1'], { fill: '#112233', frame: '#445566', filled: true, on: { fill: '#000000' } });
  assert.deepEqual(read.wallpaper, { image: IMAGE, shade: 35 });
});
