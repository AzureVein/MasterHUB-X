import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveSlot, setDialMenu } from '../src/dialMenu.ts';
import { iconFilter } from '../src/iconSearch.ts';
import { changeLook, faceOf, hiddenTimers, screenContent, withStyle } from '../src/looks.ts';
import { loadProfiles, newProfile } from '../src/storage.ts';

const STATE = { index: 0, active: false };
const names = () => undefined;
const icon = { type: 'icon', name: 'house', width: 512, height: 512, path: 'M0 0h9' };
const profile = (press, look = {}, more = {}) => ({ ...newProfile('a', 'A'), bindings: { 'button-1': { ...(press ? { press } : {}), ...more } }, looks: { 'button-1': look } });
const face = (...values) => faceOf(profile(...values), 'button-1', STATE, names);

function load(stored) {
  const data = { 'masterhubx.profiles.v2': JSON.stringify([stored]) };
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem() {} };
  return loadProfiles().profiles[0];
}

test('the screen does not depend on the action', () => {
  const play = { type: 'play' };
  assert.deepEqual([face(play).action, face(play).title], [play, 'Play']);
  assert.deepEqual([face(play, { show: icon }).action, face(play, { show: icon }).icon.name, face(play, { show: icon }).title], [undefined, 'house', 'Play']);
  assert.deepEqual([face(undefined, { show: icon, label: 'Dom' }).icon.name, face(undefined, { show: icon, label: 'Dom' }).title], ['house', 'Dom']);
  assert.deepEqual([face(play, { show: { type: 'none' } }).action, face(play, { show: { type: 'none' } }).title], [undefined, undefined]);
  assert.equal(face(play, { place: 'none' }).title, undefined);
  assert.equal(face(play, { image: 'data:image/x' }).title, undefined);
});

test('a timer can be on any gesture', () => {
  const timer = { type: 'timer', param: '5' };
  const content = (...values) => screenContent(profile(...values), 'button-1', STATE).timer;
  assert.equal(content(timer), 'press');
  assert.equal(content({ type: 'play' }, {}, { double: timer }), undefined);
  assert.equal(content({ type: 'play' }, { show: { type: 'timer' } }, { double: timer }), 'double');
  assert.equal(content(undefined, {}, { hold: timer }), 'hold');
  assert.equal(content(timer, { show: icon }), undefined);
});

test('every function of the dial keeps its look when it moves', () => {
  const start = setDialMenu({ ...newProfile('a', 'A'), bindings: { dial: { turn: { type: 'volume' } } }, looks: { dial: { show: { type: 'gauge', metric: 'cpu' } } } }, true);
  assert.deepEqual(start.bindings.dial['menu-2'], { type: 'screen' });
  assert.equal(start.looks['dial:menu-2'].show.metric, 'cpu');
  const { profile: moved, slot } = moveSlot(start, 'menu-2', -1);
  assert.deepEqual([slot, moved.bindings.dial['menu-1'].type, moved.looks['dial:menu-1'].show.metric, moved.looks['dial:menu-2']], ['menu-1', 'screen', 'cpu', undefined]);
});

test('style is copied without the contents', () => {
  assert.deepEqual(withStyle({ label: 'A', show: icon, color: '#000000' }, { label: 'B', font: 'Arial', textSize: 120 }), { label: 'A', show: icon, font: 'Arial', textSize: 120 });
  assert.deepEqual(changeLook({ label: 'A', font: 'Arial' }, { font: undefined }), { label: 'A' });
});

test('gauges and clocks of 0.15 become looks', () => {
  const read = load({ ...newProfile('a', 'A'), dialMenu: true, looks: { 'button-1': { color: '#5fb4ff', label: 'X' } }, bindings: {
    'button-1': { press: { type: 'gauge', param: 'ram' } }, 'button-2': { press: { type: 'clock', param: 'Sama godzina' }, hold: { type: 'mute' } }, dial: { 'menu-1': { type: 'clock' } },
  } });
  assert.deepEqual(read.bindings, { 'button-1': { press: { type: 'app', param: 'taskmgr.exe' } }, 'button-2': { hold: { type: 'mute' } }, dial: { 'menu-1': { type: 'screen' } } });
  assert.deepEqual(read.looks['button-1'], { label: 'X', show: { type: 'gauge', metric: 'ram' }, gaugeColor: '#5fb4ff' });
  assert.deepEqual(read.looks['button-2'], { show: { type: 'clock', style: 'Sama godzina' } });
  assert.deepEqual(read.looks['dial:menu-1'], { show: { type: 'clock' } });
});

test('looks are read back, and wrong values are left out', () => {
  const look = { show: icon, label: 'A', place: 'middle', font: 'Arial', textSize: 120, mainSize: 80, color: '#123456', textColor: '#abcdef', gaugeColor: '#000000' };
  const { looks } = load({ ...newProfile('a', 'A'), looks: { 'button-1': look, 'button-2': { show: { type: 'gauge', metric: 'x' }, place: 'left', textSize: 999, color: 'red' } } });
  assert.deepEqual(looks, { 'button-1': look, 'button-2': {} });
});

test('icons are found in Polish and in English', () => {
  const finds = (search, words) => iconFilter(search)(words);
  assert.ok(finds('dom', 'house home'));
  assert.ok(finds('Głośność', 'volume-high'));
  assert.ok(finds('muzyka', 'music'));
  assert.ok(finds('hous', 'house home'));
  assert.ok(finds('volume high', 'volume-high'));
  assert.ok(!finds('dom', 'rocket'));
});

test('a timer next to another action waits hidden until it is started', () => {
  const hidden = (bindings, look = {}) => hiddenTimers({ ...newProfile('a', 'A'), bindings: { 'button-1': bindings }, looks: { 'button-1': look } }, 'button-1', { index: 0, active: false });
  const both = { press: { type: 'macro', param: 'm' }, double: { type: 'stopwatch' } };
  assert.deepEqual(hidden(both), ['double']);
  assert.deepEqual(hidden({ press: { type: 'play' }, hold: { type: 'timer', param: '5' } }), ['hold']);
  // A chosen gauge stays, and a timer that is visible anyway is not hidden.
  assert.deepEqual(hidden(both, { show: { type: 'clock' } }), []);
  assert.deepEqual(hidden(both, { show: { type: 'timer' } }), []);
  assert.deepEqual(hidden({ double: { type: 'stopwatch' } }), []);
});
