import test from 'node:test';
import assert from 'node:assert/strict';
import { withCaught } from '../src/freeKnobs.ts';
import { EFFECT } from '../src/light.ts';
import { BRIEF, NO_MOMENTS, countdownOf, expire, happen, keep, momentFace, nextEnd, nextMoment, prolong, shownMoment, takesDial, timeLeft } from '../src/moments.ts';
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
  assert.deepEqual([5000, 15_000, 30_000].map((now) => timeLeft(countdownOf(list.list[1]), now)), [1, 0.5, 0]);
  assert.equal(countdownOf(list.list[2]), undefined);
  assert.deepEqual([nextEnd(list), nextEnd(expire(list, 25_000))], [11_000, Infinity]);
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
  const face = momentFace(all(moment('call', 'c')), 'neon', true, 90, 'press');
  assert.deepEqual([face.turn, face.moment.muted, face.moment.press, face.moment.count, face.moment.style], [90, true, 'press', 1, 'neon']);
  // The same face for the whole time, so the picture is sent once and the native part moves it.
  const song = momentFace(all(moment('song', 'x', 700)), 'ring', false, 0);
  assert.deepEqual([song.moment.countdown, song.moment.ring], [{ came: 700, stays: 6000 }, undefined]);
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
  assert.deepEqual(loadSettings().help, { freeKnob: false, lend: true, call: false, screenshot: false, download: false, timer: false, claude: false, song: false });
});

test('a call gives the picture of the user back, and a touch keeps it a bit longer', () => {
  const call = { kind: 'call', came: 1000, title: 'Chat', detail: '', until: 1000 + BRIEF };
  const moments = happen(NO_MOMENTS, call);
  assert.equal(nextEnd(moments), 9000);
  assert.deepEqual(countdownOf(call), { came: 1000, stays: BRIEF });
  const touched = prolong(moments, 5000);
  assert.equal(shownMoment(expire(touched, 9500)).kind, 'call');
  assert.equal(shownMoment(expire(touched, 13_000)), undefined);
  const long = happen(NO_MOMENTS, { kind: 'call', came: 1000, title: 'Chat', detail: '' });
  assert.equal(shownMoment(expire(prolong(long, 5000), 9_999_999)).kind, 'call');
});
