import test from 'node:test';
import assert from 'node:assert/strict';
import { withCaught } from '../src/freeKnobs.ts';
import { EFFECT } from '../src/light.ts';
import { NO_MOMENTS, expire, happen, keep, momentFace, nextMoment, shownMoment, takesDial, timeLeft } from '../src/moments.ts';
import { loadSettings, newProfile } from '../src/storage.ts';

const moment = (kind, id, came = 0) => ({ kind, id, title: id, detail: '', came });
const all = (...items) => items.reduce(happen, NO_MOMENTS);
const ids = ({ list }) => list.map(({ id }) => id);

test('the newest moment is shown first, but a call stays in front', () => {
  assert.equal(shownMoment(all(moment('screenshot', 's'), moment('download', 'd'))).id, 'd');
  const call = all(moment('screenshot', 's'), moment('call', 'c'), moment('download', 'd'));
  assert.deepEqual(ids(call), ['c', 'd', 's']);
  assert.equal(shownMoment(call).id, 'c');
  assert.deepEqual([1, 1, 1].reduce((list, steps) => [...list, nextMoment(list.at(-1), steps)], [call]).map((item) => shownMoment(item).id), ['c', 'd', 's', 'c']);
  assert.equal(shownMoment(nextMoment(call, -1)).id, 's');
});

test('only the newest screenshot matters and moments pass on their own', () => {
  const list = all(moment('screenshot', 'a', 0), moment('timer', 't', 0), moment('screenshot', 'b', 5000), moment('song', 'x', 5000));
  assert.deepEqual(ids(list), ['x', 'b', 't']);
  assert.deepEqual(ids(expire(list, 11_000)), ['b', 't']);
  assert.deepEqual(ids(expire(list, 25_000)), ['t']);
  assert.equal(expire(list, 6000), list, 'nothing changes without a reason');
  assert.equal(timeLeft(list.list[1], 15_000), 0.5);
  assert.equal(timeLeft(list.list[2], 15_000), undefined);
});

test('taking a moment away keeps the shown one', () => {
  const shown = nextMoment(all(moment('timer', '1'), moment('timer', '2'), moment('timer', '3')), 1);
  assert.equal(shownMoment(shown).id, '2');
  assert.equal(shownMoment(keep(shown, ({ id }) => id !== '3')).id, '2');
  assert.equal(shownMoment(keep(shown, ({ id }) => id !== '1')).id, '2');
  assert.equal(shownMoment(keep(shown, () => false)), undefined);
});

test('a song leaves the dial to its own actions', () => {
  assert.equal(takesDial(all(moment('song', 'x'))), false);
  assert.equal(takesDial(all(moment('song', 'x'), moment('call', 'c'))), true);
  const face = momentFace(all(moment('call', 'c')), 0, true, 90, 'press');
  assert.deepEqual([face.turn, face.moment.muted, face.moment.press, face.moment.count], [90, true, 'press', 1]);
});

test('a program on a free knob has its volume in the light', () => {
  const view = { ...newProfile('a', 'A'), bindings: { 'knob-1': { turn: { type: 'zoom' } }, 'knob-2': { press: { type: 'play' } } } };
  const shown = withCaught(view, { 'knob-1': 'c:\\x\\a.exe', 'knob-2': 'c:\\x\\b.exe' });
  assert.equal(shown.bindings['knob-1'].turn.type, 'zoom');
  assert.deepEqual(shown.bindings['knob-2'], { press: { type: 'play' }, turn: { type: 'appVolume', param: 'c:\\x\\b.exe' } });
  assert.deepEqual(Object.entries(shown.lights).map(([id, { effect }]) => [id, effect]), [['knob-2', EFFECT.level]]);
  assert.equal(withCaught(view, {}), view);
});

test('nothing helps until the user turns it on', () => {
  const stored = new Map([['masterhubx.settings.v1', JSON.stringify({ help: { lend: true, call: 'yes', other: true } })]]);
  globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: () => {} };
  assert.deepEqual(loadSettings().help, { freeKnob: false, lend: true, call: false, screenshot: false, download: false, timer: false, song: false });
});
