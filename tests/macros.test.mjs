import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEP_ACTIONS, macroUses, moveStep, newMacro, newStep, readEvents, readWait, readWhole, recordingTime, withoutMacro } from '../src/macros.ts';
import { defaultCaption } from '../src/model.ts';
import { entries, withGap, withKey, withoutPress } from '../src/recording.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';

test('a macro contains only actions that make sense without a control', () => {
  for (const type of ['app', 'keys', 'web', 'profile', 'page', 'volume', 'appVolume', 'microphone', 'brightness', 'lock', 'sleep']) assert.ok(STEP_ACTIONS.includes(type), type);
  for (const type of ['macro', 'timer', 'stopwatch', 'screen', 'keyFolder', 'scroll', 'zoom']) assert.ok(!STEP_ACTIONS.includes(type), type);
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
  assert.deepEqual(entries(events).map(({ name, kind, gap }) => [name, kind, gap]), [['A', 'down', 0], ['A', 'up', 600], ['Kółko w górę', 'wheel', 400], ['Kółko w górę', 'wheel', 5], ['Lewy przycisk', 'down', 50]]);
  assert.equal(recordingTime(events, null), 1055);
  assert.equal(recordingTime(events, 10), 50);
  assert.equal(recordingTime([], 10), 0);
  for (const wrong of ['x', [null], [{ after: -1, key: 65, scan: 30 }], [...raw, { after: 0, button: 'other', x: 1, y: 1 }], Array(3001).fill(raw[0])]) assert.equal(readEvents(wrong), null);
});

const key = (after, code, up) => ({ after, key: code, scan: 1, ...(up ? { up: true } : {}) });
const shown = (events) => entries(events).map(({ name, kind, gap }) => `${name} ${kind} ${gap}`);

test('a press and a release are separate, and times between them can be changed', () => {
  const events = [key(0, 0xA2), key(120, 67), key(60, 67, true), key(20, 0xA2, true)];
  assert.deepEqual(shown(events), ['Ctrl down 0', 'C down 120', 'C up 60', 'Ctrl up 20']);
  assert.deepEqual(shown(withGap(events, entries(events)[2], 0)), ['Ctrl down 0', 'C down 120', 'C up 0', 'Ctrl up 20']);
  // A held key repeats every 30 ms after half a second.
  const held = [key(0, 65), key(500, 65), key(30, 65), key(10, 65, true), key(7, 66), key(9, 66, true)];
  assert.deepEqual(shown(held), ['A down 0', 'A up 540', 'B down 7', 'B up 9']);
  const longer = withGap(held, entries(held)[1], 700);
  assert.deepEqual([longer.length, shown(longer)[1]], [6, 'A up 700']);
  const shorter = withGap(held, entries(held)[1], 100);
  assert.deepEqual(shorter, [key(0, 65), key(100, 65, true), key(7, 66), key(9, 66, true)]);
});

test('a key is replaced and removed together with its release', () => {
  const events = [key(0, 65), key(50, 65, true), key(100, 65), key(40, 66), key(30, 65), key(10, 65, true), key(20, 66, true)];
  const replaced = withKey(events, 5, { after: 999, key: 0x27, scan: 77, extended: true });
  assert.deepEqual(shown(replaced), ['A down 0', 'A up 50', '→ down 100', 'B down 40', '→ up 40', 'B up 20']);
  assert.deepEqual(replaced[4], { after: 30, key: 0x27, scan: 77, extended: true });
  assert.deepEqual(shown(withKey(events, 0, { after: 0, button: 'right' })).slice(0, 3), ['Prawy przycisk down 0', 'Prawy przycisk up 50', 'A down 100']);
  assert.deepEqual(shown(withoutPress(events, 2)), ['A down 0', 'A up 50', 'B down 140', 'B up 60']);
  assert.deepEqual(shown(withoutPress(events, 1))[0], 'A down 0');
  assert.deepEqual(withoutPress([key(0, 65), key(5, 65, true)], 0), []);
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

test('a macro from a file opens the page of the profile from the same file', () => {
  const step = (param) => ({ action: { type: 'page', param } });
  const macro = { ...newMacro('m', 'M'), steps: [step('a/f'), step('next'), step('other/p')] };
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'macro', param: 'm' } } }, pages: [{ id: 'f', name: 'F', parent: 'root', bindings: {}, looks: {} }] };
  const { profiles, macros } = importProfiles(exportProfiles([profile], [macro], []), [newProfile('a', 'A')], [], []);
  assert.notEqual(profiles[0].id, 'a');
  assert.deepEqual(macros[0].steps.map(({ action }) => action.param), [`${profiles[0].id}/f`, 'next', 'other/p']);
});

test('game mode and a text for the clipboard stay in a file', () => {
  const steps = [{ action: { type: 'keys', param: 'W', game: true } }, { action: { type: 'copyText', param: 'Dzień dobry' } }];
  const macro = { ...newMacro('m', 'M'), steps, game: true };
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'keys', param: 'W', game: true } }, 'button-2': { press: { type: 'play', game: true } }, 'knob-1': { turn: { type: 'turnKeys', param: 'A | D', game: true } } } };
  const { profiles, macros } = importProfiles(exportProfiles([profile], [macro], []), [], [], []);
  assert.deepEqual([macros[0].steps, macros[0].game], [steps, true]);
  const { bindings } = profiles[0];
  assert.deepEqual([bindings['button-1'].press.game, bindings['button-2'].press.game, bindings['knob-1'].turn.game], [true, undefined, true]);
  assert.ok(!('game' in importProfiles(exportProfiles([profile], [newMacro('n', 'N')], []), [], [], []).macros[0]));
  assert.ok(STEP_ACTIONS.includes('copyText'));
});
