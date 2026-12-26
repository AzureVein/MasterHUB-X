import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { EN } from '../src/en.ts';
import { setLanguage } from '../src/i18n.ts';
import { newMacro } from '../src/macros.ts';
import { LIMITS, OBS_EVENTS, PROGRAM_STATES, WEEK, activeRules, daysText, newWhen, readLimit, readRules, readTime, readingText, sameRule, thenProblem, thenText, timeText, whenProblem, whenText } from '../src/rules.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';
import { METRICS } from '../src/widgets.ts';

after(() => setLanguage('pl'));
const names = (type, id) => ({ profile: { a: 'Praca' }, macro: { m: 'Start' } })[type]?.[id];
const play = { type: 'play' };
const rule = (when, action = play, more = {}) => ({ id: 'r', enabled: true, when, action, ...more });

test('a rule tells what it waits for and what it does', () => {
  assert.equal(whenText({ type: 'program', program: 'spotify.exe', state: 'closed' }), 'Zamknięcie programu: Spotify');
  assert.equal(whenText({ type: 'time', minute: 485, days: [1, 2, 3, 4, 5] }), '08:05, w dni robocze');
  assert.equal(whenText({ type: 'reading', metric: 'cpuClock', above: false, limit: 2.5, seconds: 0 }), 'Taktowanie procesora < 2,5 GHz');
  assert.equal(whenText({ type: 'obs', event: 'scene', scene: 'Gra' }), 'Włączenie sceny: Gra');
  assert.equal(thenText(rule(newWhen('time'), { type: 'volume', param: 'Cały system' }, { level: 30 }), names), 'Głośność: Cały system, 30%');
  assert.equal(thenText(rule(newWhen('time'), { type: 'macro', param: 'm' }), names), 'Makro: Start');
  assert.equal(thenText({ ...rule(newWhen('time')), action: undefined }, names), 'Wybierz akcję');
});

test('days and hours', () => {
  assert.deepEqual([[...WEEK], [6, 7], [1, 3]].map(daysText), ['codziennie', 'w weekendy', 'pon., śr.']);
  assert.deepEqual(['00:00', '23:59', '08:05:30', '24:00', '', 'x'].map(readTime), [0, 1439, 485, null, null, null]);
  assert.equal(timeText(65), '01:05');
  assert.deepEqual(['90', '2,5', ' 0 ', '-1', '', '1,', 'x', '999999'].map(readLimit), [90, 2.5, 0, null, null, 1, null, null]);
});

test('only rules that are on and complete go to the engine', () => {
  const ready = rule({ type: 'program', program: 'a.exe', state: 'front' });
  const rules = [ready, { ...ready, enabled: false }, rule(newWhen('program')), rule({ type: 'time', minute: 1, days: [] }), rule({ type: 'obs', event: 'scene' }),
    { ...ready, action: undefined }, rule(ready.when, { type: 'macro', param: 'gone' }), rule(ready.when, { type: 'profile', param: 'gone' })];
  assert.deepEqual(activeRules(rules, names), [{ id: 'r', when: ready.when, action: play, level: undefined }]);
  assert.equal(whenProblem(ready.when), null);
  assert.equal(thenProblem(rule(ready.when, { type: 'profile', param: 'a' }), names), null);
  assert.equal(activeRules([rule({ type: 'obs', event: 'disconnected' })], names).length, 1);
});

test('the engine gets limits in the units of Windows', () => {
  const sent = (metric, limit) => activeRules([rule({ type: 'reading', metric, above: true, limit, seconds: 5 })], names)[0].when;
  assert.deepEqual(sent('diskFree', 2), { type: 'reading', metric: 'diskFree', above: true, limit: 2 * 1024 ** 3, seconds: 5, share: false });
  assert.deepEqual([sent('ram', 90).limit, sent('ram', 90).share, sent('download', 5).limit, sent('uptime', 2).limit], [90, true, 5_000_000, 7200]);
  assert.deepEqual(Object.keys(LIMITS), Object.keys(LIMITS).filter((metric) => metric in METRICS));
  assert.equal(Object.keys(LIMITS).length, Object.keys(METRICS).length);
  assert.equal(readingText('ram', { value: 8, of: 16 }), '50 %');
  assert.equal(readingText('download', { value: 1_250_000 }), '1,3 MB/s');
});

test('wrong rules are left out, so they do not stop the others', () => {
  const good = rule({ type: 'reading', metric: 'cpu', above: true, limit: 90, seconds: 30 }, { type: 'volume', param: 'Cały system' }, { level: 40 });
  assert.deepEqual(readRules([good]), [good]);
  assert.deepEqual(readRules([null, {}, { id: 'x' }, rule({ type: 'other' }), rule({ type: 'program', program: 'a.exe', state: 'no' }), rule({ type: 'time', minute: 1440, days: [1] }),
    rule({ type: 'reading', metric: 'no', above: true, limit: 1, seconds: 0 }), rule({ type: 'reading', metric: 'cpu', above: true, limit: '1', seconds: 0 }), rule({ type: 'obs', event: 'toString' })]), []);
  const [cleaned] = readRules([{ ...rule({ type: 'time', minute: 5, days: [9, 3, '1', 1] }, { type: 'timer', param: '5' }), enabled: 'yes' }]);
  assert.deepEqual(cleaned, { id: 'r', enabled: false, when: { type: 'time', minute: 5, days: [1, 3] } }, 'a timer needs a control');
  assert.deepEqual([readRules(null), readRules({})], [[], []]);
});

test('rules from a file are turned off and lead to the loaded profile and macro', () => {
  const profile = newProfile('a', 'Praca');
  const macro = { ...newMacro('m', 'Start'), steps: [{ wait: 1000 }] };
  const rules = [rule(newWhen('time'), { type: 'profile', param: 'a' }), rule(newWhen('obs'), { type: 'macro', param: 'm' })];
  const text = exportProfiles([profile], [macro], [], rules);
  const added = importProfiles(text, [], [], []);
  assert.deepEqual(added.rules.map(({ enabled }) => enabled), [false, false]);
  assert.equal(added.rules[0].action.param, added.profiles[0].id);
  assert.equal(added.rules[1].action.param, added.macros[0].id);
  assert.equal(new Set(added.rules.map(({ id }) => id)).size, 2);
  // The macro is the same one, so its rule is as well.
  const again = importProfiles(text, [profile], [macro], [], rules);
  assert.deepEqual(again.rules.map(({ action }) => action.type), ['profile']);
  assert.deepEqual(importProfiles(exportProfiles([profile], [], []), [], [], []).rules, []);
  assert.ok(sameRule(rules[0], { ...rules[0], id: 'other', enabled: false }));
});

test('events have an English version', () => {
  for (const name of [...Object.values(PROGRAM_STATES), ...Object.values(OBS_EVENTS)]) assert.ok(EN[name], name);
  setLanguage('en');
  assert.equal(whenText({ type: 'time', minute: 60, days: [6, 7] }), '01:00, at weekends');
});
