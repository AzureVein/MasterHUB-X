import assert from 'node:assert/strict';
import test from 'node:test';
import { inputNames, monitorParam, monitorParts } from '../src/monitorInput.ts';
import { DEFAULT_LIGHT, FULL_LEVELS, LIGHT_CHANGES, WARNINGS, changeLevels, changeLights, lightsNow, screenLevel } from '../src/moduleLights.ts';
import { EFFECT, LIGHT_IDS } from '../src/light.ts';

test('a level stays in its range', () => {
  const change = (part) => ({ screens: true, lights: true, by: null, to: null, ...part });
  assert.deepEqual(changeLevels(FULL_LEVELS, change({ by: -15 })), { screens: 85, lights: 85, lightsOn: true });
  assert.deepEqual(changeLevels(FULL_LEVELS, change({ to: 0 })), { screens: 5, lights: 0, lightsOn: true });
  assert.deepEqual(changeLevels(FULL_LEVELS, change({ by: 20, lights: false })), FULL_LEVELS);
  assert.deepEqual([screenLevel(undefined, FULL_LEVELS), screenLevel(60, { ...FULL_LEVELS, screens: 50 }), screenLevel(undefined, { ...FULL_LEVELS, screens: 50 })], [undefined, 30, 40]);
});

test('an action changes all lights and keeps their other settings', () => {
  const lights = { base: { ...DEFAULT_LIGHT, speed: 10 }, 'knob-1': { ...DEFAULT_LIGHT, color: '#ffffff', speed: 70 } };
  const next = changeLights(lights, 'Następny efekt');
  assert.deepEqual([Object.keys(next).length, next.base.effect, next['knob-1'].color, next['knob-1'].speed], [LIGHT_IDS.length, EFFECT.gradient, '#ffffff', 70]);
  assert.equal(changeLights(next, 'Woda').base.effect, EFFECT.shimmer);
  assert.equal(changeLights(changeLights({}, 'Stały kolor'), 'Następny kolor').base.color, '#2060ff');
  assert.equal(changeLights(lights, 'Nie ma takiego'), lights);
  assert.equal(new Set(LIGHT_CHANGES).size, LIGHT_CHANGES.length);
});

test('a warning takes the base, unless nobody is there', () => {
  const lights = { base: DEFAULT_LIGHT, 'knob-1': DEFAULT_LIGHT };
  assert.equal(lightsNow(lights, FULL_LEVELS), lights);
  assert.deepEqual(lightsNow(lights, FULL_LEVELS, 'recording'), { ...lights, base: WARNINGS.recording.light });
  assert.deepEqual(Object.values(lightsNow(lights, FULL_LEVELS, 'recording', true)).map((light) => light.effect), [EFFECT.off, EFFECT.off]);
  const off = lightsNow(lights, { ...FULL_LEVELS, lightsOn: false }, 'call');
  assert.deepEqual([off.base, off['knob-1'].effect], [WARNINGS.call.light, EFFECT.off]);
  assert.equal(lightsNow(lights, { ...FULL_LEVELS, lights: 50 }).base.brightness, 40);
});

test('inputs of a monitor', () => {
  assert.deepEqual(monitorParts('2\n17\n18'), { monitor: 2, first: '17', second: '18' });
  assert.equal(monitorParam(monitorParts('9\n15')), '1\n15\n');
  assert.equal(inputNames('1\n17\n15'), 'HDMI 1 / DisplayPort 1');
});
