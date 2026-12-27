import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dialAction, dialSlot } from '../src/dialMenu.ts';
import { gestureFor } from '../src/model.ts';
import { newProfile } from '../src/storage.ts';
import { CLOCK_STYLES, METRICS, clock, gauge, isOver, isZone, nextPhase, pomodoroParts, pressTimer, timer, timerParam } from '../src/widgets.ts';

const GB = 1024 ** 3;
const pick = ({ value, unit, detail, alert }) => [value, unit, detail, Boolean(alert)];

test('gauges choose readable units', () => {
  assert.deepEqual(pick(gauge('cpu', { value: 49.6 })), ['50', '%', undefined, false]);
  assert.deepEqual(pick(gauge('cpu', { value: 97 })), ['97', '%', undefined, true]);
  assert.deepEqual(pick(gauge('cpuClock', { value: 3.127 })), ['3,1', 'GHz', undefined, false]);
  assert.deepEqual(pick(gauge('ram', { value: 24.1 * GB, of: 31.7 * GB })), ['76', '%', '24 z 32 GB', false]);
  assert.deepEqual(pick(gauge('diskFree', { value: 40 * GB, of: 900 * GB })), ['40', 'GB', 'z 900 GB', true]);
  assert.deepEqual(pick(gauge('download', { value: 6_828 })), ['7', 'kB/s', undefined, false]);
  assert.deepEqual(pick(gauge('download', { value: 1_250_000 })), ['1,3', 'MB/s', undefined, false]);
  assert.deepEqual(pick(gauge('upload', { value: 112_400_000 })), ['112', 'MB/s', undefined, false]);
  assert.deepEqual(pick(gauge('uptime', { value: 49_712 })), ['13:48', 'h', undefined, false]);
  assert.deepEqual(pick(gauge('uptime', { value: 2 * 86_400 + 3_900 })), ['1:05', '+ 2 d', undefined, false]);
  assert.deepEqual(pick(gauge('battery', { value: 12 })), ['12', '%', undefined, true]);
});

test('every gauge can be missing', () => {
  for (const metric of Object.keys(METRICS)) for (const none of [null, undefined]) assert.equal(gauge(metric, none).value, '–');
});

test('the clock has three looks', () => {
  const time = new Date(2026, 11, 22, 9, 5, 7).getTime();
  assert.equal(clock(time, CLOCK_STYLES[1]).value, '09:05:07');
  assert.equal(clock(time, CLOCK_STYLES[2]).value, '09:05');
  assert.match(clock(time, CLOCK_STYLES[0]).detail, /^22 gru/);
  const half = (hour, style) => { const { value, detail } = clock(new Date(2026, 11, 22, hour, 5, 7).getTime(), CLOCK_STYLES[style], true); return `${value} ${detail}`; };
  assert.deepEqual([half(0, 2), half(9, 1), half(12, 2), half(23, 2)], ['12:05 AM', '9:05:07 AM', '12:05 PM', '11:05 PM']);
  assert.match(half(15, 0), /^3:05 22 gru.*, PM$/);
});

test('a timer counts down, pauses and comes back after the end', () => {
  const five = { type: 'timer', param: '5' };
  const shown = (state, now) => timer(five, state, now).value;
  assert.equal(shown(undefined, 0), '05:00');
  const running = pressTimer(five, undefined, 1000, false);
  assert.equal(shown(running, 1000), '05:00');
  assert.equal(shown(running, 61_000), '04:00');
  const paused = pressTimer(five, running, 61_000, false);
  assert.deepEqual([shown(paused, 999_000), timer(five, paused, 0).label], ['04:00', 'Pauza']);
  const again = pressTimer(five, paused, 100_000, false);
  assert.equal(shown(again, 100_000 + 239_001), '00:01');
  assert.equal(isOver(five, again, 100_000 + 239_999), false);
  assert.equal(isOver(five, again, 100_000 + 240_000), true);
  assert.equal(timer(five, again, 500_000).label, 'Koniec');
  assert.equal(pressTimer(five, again, 500_000, false), undefined);
  assert.equal(pressTimer(five, running, 2000, true), undefined);
});

test('long times show hours, and a wrong number of minutes shows nothing', () => {
  assert.equal(timer({ type: 'timer', param: '90' }, undefined, 0).value, '1:30:00');
  assert.equal(timer({ type: 'stopwatch' }, { elapsed: 3_725_900 }, 0).value, '1:02:05');
  assert.equal(isOver({ type: 'stopwatch' }, { elapsed: 1e12 }, 0), false);
  assert.equal(timer({ type: 'timer', param: '1:05' }, undefined, 0).value, '01:05');
  assert.deepEqual([90, 300, 61].map(timerParam), ['1:30', '5', '1:01']);
  for (const param of ['', '0', 'x', '1:60', '600']) assert.equal(timer({ type: 'timer', param }, undefined, 0).value, '–');
});

test('a clock of another place shows its hours and its name', () => {
  const time = Date.UTC(2026, 6, 1, 13, 5);
  assert.deepEqual([clock(time, CLOCK_STYLES[2], false, 'America/New_York').value, clock(time, CLOCK_STYLES[0], false, 'Asia/Tokyo').value, clock(time, CLOCK_STYLES[2], true, 'America/New_York').label], ['09:05', '22:05', 'New York']);
  assert.deepEqual(['Europe/Warsaw', 'Mars/Base'].map(isZone), [true, false]);
});

test('the Pomodoro goes from work to breaks and back', () => {
  const action = { type: 'pomodoro', param: '2 1 3 2' };
  const MINUTE = 60_000;
  assert.deepEqual([timer(action, undefined, 0).label, timer(action, undefined, 0).value], ['Pomodoro', '02:00']);
  const kinds = [];
  let phase;
  for (let step = 0; step < 5; step += 1) { phase = nextPhase(action.param, phase); kinds.push(phase.kind); }
  assert.deepEqual(kinds, ['short', 'work', 'long', 'work', 'short']);
  const work = pressTimer(action, undefined, 0, false);
  assert.deepEqual([isOver(action, work, 2 * MINUTE - 1), isOver(action, work, 2 * MINUTE)], [false, true]);
  assert.equal(timer(action, work, MINUTE).detail, '1 z 2');
  const rest = pressTimer(action, work, 2 * MINUTE, false);
  assert.deepEqual([timer(action, rest, 2 * MINUTE).label, timer(action, rest, 2 * MINUTE).value, rest.since], ['Przerwa', '01:00', 2 * MINUTE]);
  const paused = pressTimer(action, rest, 2.5 * MINUTE, false);
  assert.deepEqual([paused.phase.kind, timer(action, paused, 9 * MINUTE).value], ['short', '00:30']);
  assert.equal(pressTimer(action, paused, 0, true), undefined);
  assert.deepEqual([pomodoroParts(''), pomodoroParts('50 0 x 99')], [[25, 5, 15, 4], [50, 5, 15, 4]]);
});

test('gauges show a number, a percentage or both', () => {
  const ram = { value: 24.1 * GB, of: 31.7 * GB };
  assert.deepEqual(pick(gauge('ram', ram, 'percent')), ['76', '%', undefined, false]);
  assert.deepEqual(pick(gauge('ram', ram, 'value')), ['24', 'GB', 'z 32 GB', false]);
  assert.deepEqual(pick(gauge('diskFree', { value: 450 * GB, of: 900 * GB }, 'both')), ['50', '%', '450 z 900 GB', false]);
  const link = { value: 2_500_000, of: 125_000_000 };
  assert.deepEqual(pick(gauge('download', link, 'both')), ['2,0', '%', '2,5 MB/s', false]);
  assert.equal(gauge('download', { value: 10 }, 'percent').value, '–');
});

test('timers go only where a screen shows them', () => {
  assert.equal(gestureFor('button-1', 'timer', 'hold'), 'hold');
  assert.equal(gestureFor('dial', 'timer', 'turn'), 'press');
  assert.equal(gestureFor('knob-1', 'timer'), undefined);
  assert.equal(gestureFor('button-1', 'screen'), undefined);
});

test('the dial can show a timer and change the volume', () => {
  const state = { index: 0, active: false };
  const dial = (press) => ({ ...newProfile('a', 'A'), bindings: { dial: { turn: { type: 'volume' }, press } } });
  assert.equal(dialAction(dial({ type: 'timer', param: '5' }), state).type, 'timer');
  assert.equal(dialAction(dial({ type: 'play' }), state).type, 'volume');
  assert.equal(dialSlot({ ...newProfile('a', 'A'), dialMenu: true, bindings: { dial: { 'menu-2': { type: 'screen' }, 'menu-3': { type: 'play' } } } }, { index: 1, active: false }), 'menu-3');
});
