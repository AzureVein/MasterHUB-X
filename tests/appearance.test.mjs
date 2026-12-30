import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceOf } from '../src/looks.ts';
import { loadProfiles, newProfile } from '../src/storage.ts';
import { changePlacing, placePicture } from '../src/placing.ts';
import { goesBack, noteKey, originKey } from '../src/pageMotion.ts';
import { NO_BACKDROP, themeBy } from '../src/themes.ts';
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
  // The dial has a whole picture of its own.
  assert.equal(wallOf(wallpaper, 'dial', 0).width, 240);
  assert.equal(wallOf(wallpaper, 'knob-1', 0), undefined);
  const skin = { background: { ...NO_BACKDROP, kind: 'image', ...wallpaper }, keys: {}, dial: { same: true, background: NO_BACKDROP } };
  assert.ok(face(profile({}, { skin })).wall);
  // What the user has set on the key covers the theme.
  assert.deepEqual([face(profile({ fill: '#111111' }, { skin })).wall, face(profile({ image: IMAGE }, { skin })).wall], [undefined, undefined]);
  assert.equal(face(profile({ on: { fill: '#111111' } }, { skin }), { status: 'on' }).fill, '#111111');
});

test('the new settings are stored and checked', () => {
  const stored = { ...profile({ fill: '#112233', fill2: 'red', frame: '#445566', filled: true, on: { fill: '#000000', on: { fill: '#ffffff' } } }), theme: undefined, wallpaper: { image: IMAGE, shade: 400 } };
  const data = { 'masterhubx.profiles.v2': JSON.stringify([stored]) };
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem() {} };
  const { profiles: [read], themes } = loadProfiles();
  // The picture of the page covered the color of the key.
  assert.deepEqual(read.looks['button-1'], { frame: '#445566', filled: true, on: { fill: '#000000' } });
  const { kind, image, shade } = themeBy(themes, read.homeTheme).background;
  assert.deepEqual([kind, image, shade], ['image', IMAGE, 35]);
});

test('a picture can be fitted, enlarged and moved', () => {
  const at = (placing, width = 72, height = 72) => { const { x, y, width: wide, height: tall } = placePicture(placing, width, height); return [x, y, wide, tall]; };
  assert.deepEqual(at({}), [0, 0, 72, 72]);
  assert.deepEqual(at({ ratio: 2 }), [-36, 0, 144, 72]);
  assert.deepEqual(at({ ratio: 0.5 }), [0, -36, 72, 144]);
  assert.deepEqual(at({ ratio: 2, fit: 'contain' }), [0, 18, 72, 36]);
  assert.deepEqual(at({ ratio: 0.5, fit: 'contain' }), [18, 0, 36, 72]);
  assert.deepEqual(at({ ratio: 2, fit: 'stretch' }), [0, 0, 72, 72]);
  assert.deepEqual(at({ ratio: 1, zoom: 50, x: 5, y: -5 }), [23, 13, 36, 36]);
  assert.deepEqual(at({ ratio: 1 }, 480, 272), [0, -104, 480, 480]);
  assert.deepEqual(changePlacing({ ratio: 2, zoom: 50, x: 4 }, { zoom: 100, x: 0 }), { ratio: 2 });
});

test('the keys move back to an earlier page', () => {
  const pages = [{ id: 'a' }, { id: 'b' }];
  assert.equal(goesBack('p/b', 'p/root', pages), true);
  assert.equal(goesBack('p/a', 'p/b', pages), false);
  assert.equal(goesBack('p/b', 'q/root', pages), false);
  noteKey(4, 1000);
  assert.deepEqual([originKey(0, 1100), originKey(0, 9000)], [3, 7]);
});
