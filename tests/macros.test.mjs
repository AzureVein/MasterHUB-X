import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP_ACTIONS, macroUses, moveStep, newStep, readEvents, readWait, readWhole, recordingTime, withoutMacro } from '../src/macros.ts';
import { defaultCaption } from '../src/model.ts';
import { presses } from '../src/recording.ts';
import { newProfile } from '../src/storage.ts';

test('a macro contains only actions that make sense without a control', () => {
  for (const type of ['app', 'keys', 'web', 'profile', 'page', 'volume', 'appVolume', 'microphone']) assert.ok(STEP_ACTIONS.includes(type), type);
  for (const type of ['macro', 'timer', 'stopwatch', 'screen', 'keyFolder', 'scroll', 'zoom', 'record', 'scene', 'brightness']) assert.ok(!STEP_ACTIONS.includes(type), type);
  assert.deepEqual(newStep('volume'), { action: { type: 'volume', param: 'Cały system' }, level: 50 });
  assert.deepEqual(newStep('play'), { action: { type: 'play' } });
  assert.deepEqual(newStep('wait'), { wait: 1000 });
});

test('a wait is typed in seconds, with a comma or a point', () => {
  assert.deepEqual(['3', '0,5', '1.25', '600'].map(readWait), [3000, 500, 1250, 600000]);
  assert.deepEqual(['', ' ', '0', '0,', '601', '-1', 'x', '1,2,3'].map(readWait), Array(8).fill(null));
});

test('a recording is described and checked as a whole', () => {
  const raw = [{ after: 0, key: 65, scan: 30, extended: false, up: false }, { after: 500, key: 65, scan: 30, up: false }, { after: 100, key: 65, scan: 30, up: true }, { after: 400, wheel: 120, horizontal: false, x: 1, y: 1 }, { after: 5, wheel: 120 }, { after: 50, button: 'left', x: 3, y: 4 }];
  const events = readEvents(raw);
  assert.deepEqual(events[0], { after: 0, key: 65, scan: 30 });
  // Version 0.21.1 also saved positions.
  assert.deepEqual(events[5], { after: 50, button: 'left' });
  assert.deepEqual(presses(events), [{ name: 'A', gap: 0, count: 1 }, { name: 'Kółko w górę', gap: 1000, count: 2 }, { name: 'Lewy klik', gap: 50, count: 1 }]);
  assert.equal(recordingTime(events, null), 1055);
  assert.equal(recordingTime(events, 10), 50);
  assert.equal(recordingTime([], 10), 0);
  for (const wrong of ['x', [null], [{ after: -1, key: 65, scan: 30 }], [...raw, { after: 0, button: 'other', x: 1, y: 1 }], Array(3001).fill(raw[0])]) assert.equal(readEvents(wrong), null);
});

test('keys pressed together are shown with the time since the previous press', () => {
  const key = (after, code, up) => ({ after, key: code, scan: 1, ...(up ? { up: true } : {}) });
  const events = [key(0, 0xA2), key(120, 67), key(60, 67, true), key(20, 0xA2, true), key(400, 0x20), key(30, 0x20, true), key(10, 0x71)];
  assert.deepEqual(presses(events).map(({ name, gap }) => [name, gap]), [['Ctrl', 0], ['C', 120], ['Spacja', 480], ['F2', 40]]);
});

test('whole numbers are typed within a range', () => {
  assert.deepEqual(['2', ' 10 ', '9999'].map((text) => readWhole(text, { min: 2, max: 9999 })), [2, 10, 9999]);
  assert.deepEqual(['', '1', '10000', '2,5', '2.5', 'x'].map((text) => readWhole(text, { min: 2, max: 9999 })), Array(6).fill(null));
});

test('steps change places and stay in the list', () => {
  const steps = [{ wait: 100 }, { wait: 200 }, { wait: 300 }];
  assert.deepEqual(moveStep(steps, 2, -1).map(({ wait }) => wait), [100, 300, 200]);
  assert.equal(moveStep(steps, 0, -1), steps);
  assert.equal(moveStep(steps, 2, 1), steps);
});

test('removing a macro removes its assignments on every page', () => {
  const start = { type: 'macro', param: 'm' };
  const play = { type: 'play' };
  const profile = {
    ...newProfile('a', 'Praca'), bindings: { 'button-1': { press: start, hold: start, double: play }, dial: { 'menu-1': play, 'menu-2': start } },
    looks: { 'button-1': { label: 'x' }, 'dial:menu-2': { label: 'y' } },
    pages: [{ id: 'p', name: 'P', bindings: { 'button-1': { press: start }, 'button-2': { press: { type: 'macro', param: 'other' } } }, looks: {} }],
  };
  assert.deepEqual(macroUses([profile], 'm'), [{ profile: 'Praca', control: 'button-1' }, { profile: 'Praca', control: 'dial' }]);
  const clean = withoutMacro(profile, 'm');
  assert.deepEqual(clean.bindings, { 'button-1': { double: play }, dial: { 'menu-1': play } });
  assert.deepEqual(clean.looks, { 'button-1': { label: 'x' } });
  assert.deepEqual(clean.pages[0].bindings, { 'button-1': {}, 'button-2': { press: { type: 'macro', param: 'other' } } });
  assert.deepEqual(macroUses([clean], 'm'), []);
});

test('a key shows the name of its macro', () => {
  const names = (type, id) => type === 'macro' && id === 'm' ? 'Start dnia' : undefined;
  assert.equal(defaultCaption({ type: 'macro', param: 'm' }, names), 'Start dnia');
  assert.equal(defaultCaption({ type: 'macro', param: 'old name' }, names), 'Makro');
});
