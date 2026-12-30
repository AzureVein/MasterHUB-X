import assert from 'node:assert/strict';
import test from 'node:test';
import { fitProfile, freeKeys } from '../src/fitModules.ts';
import { keepOn } from '../src/keepPlace.ts';
import { clipParam, clipParts } from '../src/clipSave.ts';
import { AFTER, answered, happened, likely, markOf, readHabits } from '../src/nextKey.ts';
import { DEFAULT_NIGHT, isNight, nextHour, nightLevels, setNight } from '../src/night.ts';
import { pageFace } from '../src/pageNotice.ts';
import { CALL, followProgram, listRules, matchRule, readPrograms, setRule } from '../src/programProfiles.ts';
import { newProfile } from '../src/storage.ts';
import { fillKeys, suggestions } from '../src/suggest.ts';

const profile = (bindings = {}, more = {}) => ({ ...newProfile('p', 'P'), bindings, ...more });
const at = (hour, minute = 0) => new Date(2026, 11, 30, hour, minute).getTime();
const ALL = ['dial', 'knobs', 'keys', 'faders', 'roller'];

test('the night follows its hours, also over midnight', () => {
  const night = { ...DEFAULT_NIGHT, auto: true };
  assert.deepEqual([21, 22, 3, 7].map((hour) => isNight(night, at(hour))), [false, true, true, false]);
  assert.equal(isNight({ ...night, auto: false }, at(23)), false);
  assert.deepEqual(['from', 'to'].map((side) => isNight({ ...night, from: 60, to: 180, [side]: 120 }, at(2, 30))), [true, false]);
});

test('a choice of the user holds until the next hour of the plan', () => {
  const night = setNight({ ...DEFAULT_NIGHT, auto: true }, null, at(23));
  assert.equal(night.set.on, false);
  assert.equal(night.set.until, new Date(2026, 11, 31, 7).getTime());
  assert.equal(isNight(night, at(23, 30)), false);
  assert.equal(isNight(night, new Date(2026, 11, 31, 22, 1).getTime()), true);
  assert.equal(setNight(DEFAULT_NIGHT, true, at(12)).set.until, undefined);
  assert.equal(nextHour(night, at(12)), at(22));
});

test('the night takes a part of the brightness and never turns the screens off', () => {
  const usual = { screens: 80, lights: 50, lightsOn: true };
  assert.deepEqual(nightLevels(usual, { ...DEFAULT_NIGHT, screens: 50, lights: 0 }), { screens: 40, lights: 0, lightsOn: true });
  assert.equal(nightLevels({ ...usual, screens: 10 }, { ...DEFAULT_NIGHT, screens: 5 }).screens, 5);
});

test('a call opens its profile before the program in front', () => {
  const [talk, work] = [profile({}, { id: 'talk', programs: [CALL] }), profile({}, { id: 'work', programs: ['word.exe'] })];
  assert.equal(matchRule([work, talk], 'word.exe', '').owner, work);
  assert.equal(matchRule([work, talk], 'word.exe', '', true).owner, talk);
  assert.equal(matchRule([work], 'word.exe', '', true).owner, work);
  assert.deepEqual(readPrograms(['call:', 'word.exe'], []), ['call:', 'word.exe']);
  assert.equal(listRules([work, talk])[0].program, CALL);
  assert.deepEqual(setRule([work, talk], { program: CALL, profileId: 'work' }).map(({ programs }) => programs.includes(CALL)), [true, false]);
  const started = followProgram([work, talk], { activeId: 'work', page: 'root' }, null, 'word.exe', '', true);
  assert.equal(started.place.activeId, 'talk');
  assert.equal(followProgram([work, talk], started.place, started.auto, 'word.exe', '', false).place.activeId, 'work');
});

test('functions of missing modules go to those that are here, and nothing is lost', () => {
  const full = profile({ dial: { turn: { type: 'volume', param: 'Cały system' } }, 'knob-1': { turn: { type: 'zoom' }, press: { type: 'play' } }, 'fader-1': { turn: { type: 'microphone' } }, 'roller-1': { turn: { type: 'scroll', param: 'W pionie' } } });
  assert.equal(fitProfile(full, ALL).profile, full);
  const { profile: fitted, moved, left } = fitProfile(full, ['keys', 'knobs']);
  assert.deepEqual(moved.map(({ from, to }) => [from, to[0]]), [['dial', 'knob-1'], ['fader-1', 'knob-1'], ['roller-1', 'knob-2']]);
  assert.deepEqual(left, []);
  assert.equal(fitted.bindings['knob-1']['turn-2'].type, 'volume');
  assert.equal(fitted.bindings['knob-1'].double.type, 'nextTurn');
  for (const [control, own] of Object.entries(full.bindings)) for (const [gesture, action] of Object.entries(own)) assert.deepEqual(fitted.bindings[control][gesture], action);
  assert.deepEqual(fitProfile(fitted, ['keys', 'knobs']).moved, []);
});

test('without knobs the dial gets a list, and with keys alone the volume gets two of them', () => {
  const full = profile({ dial: { turn: { type: 'volume', param: 'Cały system' } }, 'fader-1': { turn: { type: 'microphone' } }, 'fader-2': { turn: { type: 'volume', param: 'Cały system' } } });
  const dial = fitProfile(full, ['keys', 'dial']);
  assert.equal(dial.profile.dialMenu, true);
  assert.deepEqual(Object.keys(dial.profile.bindings.dial), ['turn', 'menu-1', 'menu-2']);
  const keys = fitProfile(full, ['keys']);
  assert.deepEqual([keys.profile.bindings['button-1'].press.param, keys.profile.bindings['button-2'].press.param], ['VolumeUp', 'VolumeDown']);
  assert.deepEqual(keys.left.map(({ type }) => type), ['microphone']);
  assert.deepEqual(fitProfile(keys.profile, ['keys']).moved, []);
});

test('suggestions start with the program and leave out what the profile has', () => {
  const fits = () => true;
  assert.equal(suggestions(profile(), 'button-1', fits)[0].type, 'play');
  assert.ok(!suggestions(profile({ 'button-3': { hold: { type: 'play' } } }), 'button-1', fits).some(({ type }) => type === 'play'));
  const word = profile({}, { programs: ['winword.exe'] });
  const [first] = suggestions(word, 'button-1', fits);
  assert.equal(first.type, 'keys');
  assert.notDeepEqual(suggestions({ ...word, bindings: { 'button-2': { press: { type: 'keys', param: first.param.toLowerCase() } } } }, 'button-1', fits)[0], first);
  assert.equal(suggestions(profile({}, { programs: [CALL] }), 'button-1', fits)[0].type, 'mute');
  assert.ok(suggestions(word, 'fader-1', fits).every(({ type }) => type !== 'keys'));
  assert.equal(suggestions(profile(), 'base', fits).length, 0);
});

test('free keys are filled once each', () => {
  const some = profile({ 'button-1': { press: { type: 'next' } } }, { looks: { 'button-2': { label: 'A' } } });
  const free = freeKeys(some, 'root', 'button-15');
  assert.deepEqual([free.length, free[0]], [12, 'button-3']);
  const filled = fillKeys(some, free);
  const jobs = Object.values(filled).map(({ type, param }) => `${type}${param}`);
  assert.equal(new Set(jobs).size, jobs.length);
  assert.ok(!jobs.some((job) => job.startsWith('next')));
});

const shown = { 'button-2': 'play#1', 'button-3': 'next#1' };
const press = (habits, control, now = 0) => answered(happened(habits, 'p', 'call'), [{ profile: 'p', name: 'call', at: 0 }], 'p', control, shown[control], now);

test('the usual next key is known after three times', () => {
  let habits = {};
  for (let time = 0; time < 2; time++) habits = press(habits, 'button-2');
  assert.equal(likely(habits.p.call, shown), undefined);
  habits = press(habits, 'button-2');
  assert.equal(likely(habits.p.call, shown), 'button-2');
  assert.equal(likely(habits.p.call, { 'button-2': 'lock#1' }), undefined);
  assert.equal(press({}, 'button-2', AFTER).p.call.then['button-2'], undefined);
  for (let time = 0; time < 5; time++) habits = press(habits, 'button-3');
  assert.equal(likely(habits.p.call, shown), 'button-3');
});

test('habits stay small, and a damaged file means none', () => {
  let habits = {};
  for (let time = 0; time < 30; time++) habits = press(habits, 'button-2');
  assert.ok(habits.p.call.times <= 24);
  for (let index = 0; index < 250; index++) habits = happened(habits, 'p', `app:${index}`);
  assert.equal(Object.keys(habits.p).length, 200);
  assert.ok(habits.p.call);
  assert.deepEqual(readHabits(habits), habits);
  for (const raw of [null, 5, 'x', []]) assert.deepEqual(readHabits(raw), {});
  assert.deepEqual(readHabits({ p: { call: { times: 'x', then: { a: { count: -1, does: 1 } } } } }), { p: { call: { times: 0, then: {} } } });
});

test('the mark of an action does not hold its text', () => {
  const mark = markOf({ type: 'web', param: 'https://example.com/tajne' });
  assert.match(mark, /^web#[0-9a-f]+$/);
  assert.notEqual(mark, markOf({ type: 'web', param: 'https://example.com' }));
});

test('a key that keeps places on holding gets a new place on the press', () => {
  const place = { type: 'web', param: 'https://example.com' };
  const own = { press: { type: 'play' }, hold: { type: 'keepPlace' } };
  assert.deepEqual(keepOn(profile({ 'button-1': own }), 'root', 'button-1', place).bindings['button-1'], { ...own, press: place });
  assert.equal(keepOn(profile({ 'button-1': { press: { type: 'play' } } }), 'root', 'button-1', place), null);
  assert.deepEqual(keepOn(profile(), 'root', 'button-1', place).bindings['button-1'], { press: place });
});

test('the folder with clips is the last line', () => {
  const parts = clipParts('Medal\n\nD:\\Klipy\nfolder');
  assert.deepEqual(parts, { recorder: 'Medal', keys: '', folder: 'D:\\Klipy', opens: true });
  assert.equal(clipParam(parts), 'Medal\n\nD:\\Klipy\nfolder');
  assert.equal(clipParts('Medal').opens, false);
});

test('the dial names the page that was turned to', () => {
  const face = pageFace(profile({}, { pages: [{ id: 'a', name: 'Muzyka', bindings: {}, looks: {} }] }), 'a');
  assert.deepEqual([face.title, face.subtitle, face.menu], ['Muzyka', '2 / 2', { index: 1, count: 2, active: false }]);
});
