import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseFrames } from '../src/frames.ts';
import { faceOf } from '../src/looks.ts';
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
  assert.deepEqual(animationsOf(profiles), [ID]);
  assert.equal(faceOf(profiles[0], 'button-1', { index: 0, active: false }, () => undefined).animation, ID);
});
