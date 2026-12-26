import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setLanguage } from '../src/i18n.ts';
import { actionTitle, defaultCaption, withParam } from '../src/model.ts';
import { PROGRAM_SETS, findFunctions, functionAction, programProfile } from '../src/programSets.ts';
import { SHORTCUT_KEY_NAMES } from '../src/shortcut.ts';
import { loadProfiles, newProfile } from '../src/storage.ts';

const ICONS = readFileSync(new URL('../src/setIcons.ts', import.meta.url), 'utf8');
const pascal = (name) => name.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join('');

test('every function has a shortcut that can be pressed, two names and an icon', () => {
  const known = (key) => /^([A-Z0-9]|F([1-9]|1\d|2[0-4])|=)$/.test(key) || SHORTCUT_KEY_NAMES.includes(key);
  assert.equal(new Set(PROGRAM_SETS.map(({ id }) => id)).size, PROGRAM_SETS.length);
  for (const { id, exes, icon, functions } of PROGRAM_SETS) {
    assert.ok(functions.length >= 15, id);
    assert.ok(exes.every((exe) => /^[^A-Z\\/]+\.exe$/.test(exe)), id);
    assert.equal(new Set(functions.map(({ keys }) => keys)).size, functions.length, id);
    for (const item of [...functions, { icon, keys: 'A', pl: 'a', en: 'a' }]) {
      const keys = item.keys.split(' + ');
      assert.ok(known(keys.pop()), `${id}: ${item.keys}`);
      assert.ok(keys.every((key) => ['Ctrl', 'Shift', 'Alt'].includes(key)), `${id}: ${item.keys}`);
      assert.ok(item.pl && item.en, `${id}: ${item.keys}`);
      assert.ok(ICONS.includes(`import { fa${pascal(item.icon)} }`), item.icon);
    }
  }
});

test('a function is found by its name and by the program', () => {
  assert.ok(findFunctions('excel wykres').some(({ item }) => item.keys === 'Alt + F1'));
  setLanguage('en');
  assert.deepEqual(findFunctions('excel chart').map(({ item }) => item.keys), ['Alt + F1']);
  setLanguage('pl');
  assert.deepEqual(findFunctions('  '), []);
});

test('a ready profile keeps everything but the keys', () => {
  const word = PROGRAM_SETS.find(({ id }) => id === 'word');
  const current = { ...newProfile('a', 'A'), bindings: { 'fader-1': { turn: { type: 'volume' } }, 'button-1': { press: { type: 'mute' } } }, theme: 'neon', homeTheme: 'gold' };
  const made = programProfile(word, 'b', current, [current]);
  assert.deepEqual([made.programs, made.bindings['fader-1'], made.bindings['button-1'].press.param, Object.keys(made.bindings).length], [['winword.exe'], { turn: { type: 'volume' } }, 'Ctrl + S', 16]);
  assert.deepEqual([made.theme, made.homeTheme], ['neon', 'gold']);
  assert.deepEqual(programProfile(word, 'c', current, [current, made]).programs, []);
});

test('the name and the icon are kept, until another shortcut is set', () => {
  const action = functionAction(PROGRAM_SETS[0].functions[0]);
  assert.deepEqual([actionTitle(action), defaultCaption(action, () => undefined)], ['Nowa karta', 'Nowa karta']);
  assert.deepEqual(withParam(action, 'Ctrl + K'), { type: 'keys', param: 'Ctrl + K' });
  const data = { 'masterhubx.profiles.v2': JSON.stringify([{ ...newProfile('a', 'A'), bindings: { 'button-1': { press: action }, 'button-2': { press: { ...action, icon: '<svg>' } } } }]) };
  globalThis.localStorage = { getItem: (key) => data[key] ?? null, setItem() {} };
  const { bindings } = loadProfiles().profiles[0];
  assert.deepEqual([bindings['button-1'].press, 'icon' in bindings['button-2'].press], [action, false]);
});
