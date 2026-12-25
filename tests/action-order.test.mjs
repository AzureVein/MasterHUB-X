import test from 'node:test';
import assert from 'node:assert/strict';
import { countUses, sortActions } from '../src/actionOrder.ts';
import { newProfile } from '../src/storage.ts';

const names = { mute: 'Wycisz mikrofon', lock: 'Zablokuj', web: 'Strona', sleep: 'Śpij', play: 'Żart', copy: 'Kopiuj' };
const nameOf = (type) => names[type];

test('actions are sorted by name with Polish letters in their place', () => {
  assert.deepEqual(sortActions(Object.keys(names), nameOf, 'pl'), ['copy', 'web', 'sleep', 'mute', 'lock', 'play']);
});

test('the most used actions come first and the others stay sorted by name', () => {
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'play', second: { type: 'mute' } }, hold: { type: 'play' } } }, pages: [{ id: 'p', name: 'P', bindings: { 'button-2': { press: { type: 'play' } } }, looks: {} }] };
  const macro = { id: 'm', name: 'M', steps: [{ wait: 100 }, { action: { type: 'mute' } }, { recording: [], gap: null }], onError: 'stop', repeat: 'ignore', times: 1 };
  const uses = countUses([profile], [macro], [{ id: 'r', enabled: false, when: {}, action: { type: 'web' } }, { id: 's', enabled: true, when: {} }]);
  assert.deepEqual(uses, { play: 3, mute: 2, web: 1 });
  assert.deepEqual(sortActions(Object.keys(names), nameOf, 'pl', uses), ['play', 'mute', 'web', 'copy', 'sleep', 'lock']);
});
