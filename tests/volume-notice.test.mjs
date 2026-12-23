import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProfile } from '../src/storage.ts';
import { MovementWatch, volumeFace } from '../src/volumeNotice.ts';

const fader = (index, value, previous) => ({ controlType: 'fader', controlIndex: index, eventType: 'faderValueChanged', value, previous });
const knob = (index) => ({ controlType: 'knob', controlIndex: index, eventType: 'knobRotated', value: null, previous: null });
const profile = { ...newProfile('a', 'A'), bindings: { 'fader-1': { turn: { type: 'appVolume', param: 'C:\\Music\\spotify.exe' } }, 'knob-1': { turn: { type: 'volume', param: 'Cały system' } }, 'knob-2': { turn: { type: 'scroll' } } } };
const names = () => undefined;

test('a resting fader is not a movement', () => {
  const watch = new MovementWatch();
  assert.equal(watch.next(fader(1, 44, null)), undefined);
  for (const [value, previous] of [[45, 44], [44, 45], [45, 44]]) assert.equal(watch.next(fader(1, value, previous)), undefined);
  assert.equal(watch.next(fader(1, 46, 45)), 'fader-1');
  assert.equal(watch.next(fader(1, 45, 46)), 'fader-1');
  assert.equal(watch.next(fader(2, 11, 10)), undefined);
  watch.stop();
  assert.equal(watch.next(fader(1, 44, 45)), undefined);
});

test('a knob shows at once and the dial takes its screen back', () => {
  const watch = new MovementWatch();
  assert.equal(watch.next(knob(2)), 'knob-2');
  assert.equal(watch.next({ controlType: 'dialRotation', controlIndex: null, eventType: 'dialRotated', value: null, previous: null }), null);
  assert.equal(watch.next({ controlType: 'button', controlIndex: 1, eventType: 'buttonPressed', value: null, previous: null }), undefined);
});

test('the dial shows the name and the level', () => {
  assert.deepEqual(volumeFace(profile, 'fader-1', names, 40).widget, { label: 'Spotify', value: '40', unit: '%', fraction: 0.4 });
  assert.equal(volumeFace(profile, 'knob-1', names, 0).widget.label, 'Cały system');
  // The level of a closed program is unknown.
  assert.equal(volumeFace(profile, 'fader-1', names).title, 'Spotify');
  assert.equal(volumeFace(profile, 'knob-2', names, 5), undefined);
  assert.equal(volumeFace(profile, 'fader-5', names, 5), undefined);
});

test('a source of OBS is shown like a program', () => {
  const obs = { ...profile, bindings: { 'fader-1': { turn: { type: 'obsVolume', param: 'Mikrofon' } } } };
  assert.equal(volumeFace(obs, 'fader-1', names, 40).widget.label, 'Mikrofon');
});
