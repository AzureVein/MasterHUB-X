import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceCaption, deviceChoices, deviceOf, deviceParam, deviceParts, deviceStatus, shortName } from '../src/soundDevice.ts';
import { defaultCaption, isHeld, paramText, withoutHeld, ACTIONS } from '../src/model.ts';
import { faceOf } from '../src/looks.ts';
import { newProfile } from '../src/storage.ts';

const names = () => undefined;
const devices = { output: [{ name: 'Głośniki (2- Studio USB)', isDefault: true }, { name: 'Słuchawki (Headset)', isDefault: false }], input: [{ name: 'Mikrofon (Kamera)', isDefault: true }] };
const action = (param) => ({ type: 'soundDevice', param });

test('the number added by Windows does not matter', () => {
  assert.equal(shortName('Głośniki (2 — Studio (R) USB)'), 'Studio (R) USB');
  assert.equal(shortName('Zwykłe'), 'Zwykłe');
  assert.equal(deviceStatus(action('Głośniki\nGłośniki (Studio USB)'), devices), 'on');
  assert.equal(deviceStatus(action('Głośniki\nSłuchawki (Headset)'), devices), 'off');
  assert.equal(deviceStatus(action('Głośniki\nMonitor (HDMI)'), devices), 'missing');
  assert.equal(deviceStatus(action('Mikrofon\nMikrofon (Kamera)'), devices), 'on');
});

test('devices with the same name are told apart', () => {
  const output = [{ id: 'a', name: 'Głośniki (USB)', isDefault: false }, { id: 'b', name: 'Głośniki (USB)', isDefault: true }, { id: 'c', name: 'Głośniki (2- USB)', isDefault: false }, { id: 'd', name: 'Monitor (HDMI)', isDefault: false }];
  const choices = deviceChoices(output);
  assert.deepEqual(choices.map(({ label }) => label), ['Głośniki (USB) · 1', 'Głośniki (USB) · 2 (teraz używane)', 'Głośniki (USB) · 3', 'Monitor (HDMI)']);
  assert.equal(choices[3].value, 'Monitor (HDMI)');
  for (const { device, value } of choices) assert.equal(deviceOf(output, value), device);
  assert.equal(deviceOf(output, 'Głośniki (2- USB)').id, 'c');
  assert.equal(deviceOf(output, 'Głośniki (USB)\tx'), undefined);
  const state = (param) => deviceStatus(action(`Głośniki\n${param}`), { output, input: [] });
  assert.deepEqual([state(choices[0].value), state(choices[1].value), state('Głośniki (USB)\tx')], ['off', 'on', 'missing']);
  assert.equal(deviceCaption(action(`Głośniki\n${choices[0].value}\n${choices[3].value}`), { output, input: [] }), 'USB');
  assert.equal(paramText(action(`Głośniki\n${choices[0].value}`), names), 'Głośniki (USB)');
});

test('a key with two devices names the one in use', () => {
  const both = action('Głośniki\nSłuchawki (Headset)\nGłośniki (Studio USB)');
  assert.equal(deviceCaption(both, devices), 'Studio USB');
  assert.equal(deviceCaption(both), 'Headset');
  assert.equal(deviceStatus(both, devices), undefined);
  assert.equal(deviceCaption(action('Głośniki'), devices), 'Studio USB');
  assert.equal(defaultCaption(action('Mikrofon'), names), 'Mikrofon');
  assert.equal(paramText(both, names), 'Słuchawki (Headset) / Głośniki (Studio USB)');
});

test('a second device needs the first one', () => {
  assert.equal(deviceParam({ kind: 'Mikrofon', first: '', second: 'x' }), 'Mikrofon\n\n');
  assert.deepEqual(deviceParts(undefined), { kind: 'Głośniki', first: '', second: '' });
});

test('a macro cannot hold the microphone open', () => {
  assert.deepEqual(withoutHeld(ACTIONS.mute.param.options), ['Przełącz', 'Wycisz', 'Wyłącz wyciszenie']);
  assert.equal(isHeld({ type: 'mute', param: 'Mów, gdy trzymasz' }), true);
  assert.equal(isHeld({ type: 'mute' }), false);
});

test('a screen with the current song goes back to its usual look when nothing plays', () => {
  const profile = { ...newProfile('p', 'P'), bindings: { 'button-1': { press: { type: 'play' } } }, looks: { 'button-1': { show: { type: 'song' } }, dial: { show: { type: 'song' } } } };
  const state = { index: 0, active: false };
  const song = { title: 'Tytuł', artist: 'Wykonawca', playing: true, time: [30, 120], cover: 1, picture: 'data:image/jpeg;base64,x' };
  const key = faceOf(profile, 'button-1', state, names, { song });
  assert.deepEqual([key.song, key.image, key.title], [{ title: 'Tytuł', artist: 'Wykonawca', playing: true, fraction: 0.25 }, song.picture, undefined]);
  assert.equal(faceOf(profile, 'dial', state, names, { song }).song.fraction, 0.25);
  const silent = faceOf(profile, 'button-1', state, names, {});
  assert.deepEqual([silent.song, silent.title, silent.action.type], [undefined, 'Play', 'play']);
  assert.equal(faceOf(profile, 'dial', state, names, {}).title, 'Nic nie gra');
});
