import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseFrames, mixFrames } from '../src/frames.ts';
import { faceOf } from '../src/looks.ts';
import { placeOf, wallOf } from '../src/wallpaper.ts';
import { NO_BACKDROP, newTheme } from '../src/themes.ts';
import { animationsOf, loadProfiles, newProfile } from '../src/storage.ts';

const ID = '0123456789abcdef';

test('frames too short for the screens are joined', () => {
  assert.deepEqual(chooseFrames([0, 10, 50]), [{ index: 0, length: 100 }, { index: 1, length: 100 }, { index: 2, length: 50 }]);
  assert.deepEqual(chooseFrames([20, 20, 20, 20]), [{ index: 0, length: 40 }, { index: 2, length: 40 }]);
  const long = chooseFrames(Array(1000).fill(40));
  assert.ok(long.length <= 300);
  assert.ok(Math.abs(long.reduce((sum, { length }) => sum + length, 0) - 40000) < 200);
});

test('an animation belongs to its picture', () => {
  const image = 'data:image/jpeg;base64,x';
  const looks = { 'button-1': { image, animation: ID }, 'button-2': { animation: ID }, 'button-3': { image, animation: '../x' } };
  const data = { 'masterhubx.profiles.v2': JSON.stringify([{ ...newProfile('a', 'A'), looks }]) };
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem() {} };
  const { profiles } = loadProfiles();
  assert.deepEqual(profiles[0].looks, { 'button-1': { image, animation: ID }, 'button-2': {}, 'button-3': { image } });
  assert.deepEqual(animationsOf(profiles, []), [ID]);
  assert.equal(faceOf(profiles[0], 'button-1', { index: 0, active: false }, () => undefined).animation, ID);
});

test('missing frames are mixed from the neighboring ones', () => {
  const slow = Array.from({ length: 60 }, (_, index) => ({ index, length: 70 }));
  const mixed = mixFrames(slow);
  assert.equal(mixed.length, 105);
  assert.equal(mixed.reduce((sum, { length }) => sum + length, 0), 4200);
  assert.deepEqual(mixed[0], { from: 0, to: 0, mix: 0, length: 40 });
  assert.deepEqual(mixed[1], { from: 0, to: 1, mix: 0.57, length: 40 });
  // The end goes over into the beginning.
  assert.deepEqual([mixed.at(-1).from, mixed.at(-1).to], [59, 0]);
  // A file that is already fast enough stays as it is.
  assert.deepEqual(mixFrames([{ index: 0, length: 40 }, { index: 2, length: 40 }]), [{ from: 0, to: 0, mix: 0, length: 40 }, { from: 2, to: 2, mix: 0, length: 40 }]);
});

test('the picture on all keys keeps its animation', () => {
  const picture = { image: 'data:image/jpeg;base64,AA==', shade: 35, animation: ID };
  const theme = newTheme('t', 'T', { background: { ...NO_BACKDROP, kind: 'image', ...picture } });
  assert.deepEqual(animationsOf([], [theme]), [ID]);
  assert.equal(wallOf(picture, 'button-7', 0).animation, ID);
  assert.deepEqual(placeOf(6, 180), { x: 480 - 104 - 72, y: 272 - 101 - 72 });
});
