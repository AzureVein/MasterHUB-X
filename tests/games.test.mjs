import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { copyLook } from '../src/copyLook.ts';
import { GAME_SETS, KNOWN_GAMES, inOrderOfPlay, setOfGame } from '../src/games.ts';
import { NO_HOME, usedEntities } from '../src/home.ts';
import { faceOf } from '../src/looks.ts';
import { defaultCaption, programOf } from '../src/model.ts';
import { withObsSet } from '../src/musicSet.ts';
import { NO_OBS } from '../src/obs.ts';
import { functionAction, programProfile } from '../src/programSets.ts';
import { SEASON_SCENES, seasonOf } from '../src/seasons.ts';
import { SHORTCUT_KEY_NAMES } from '../src/shortcut.ts';
import { sheetView } from '../src/sheet.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';
import { READY_THEMES, themeGroups } from '../src/themes.ts';
import { isMet } from '../src/whenLook.ts';

const profile = newProfile('p', 'P');
const game = (name, played = 0, more = {}) => ({ name, start: `steam://rungameid/${name.length}`, store: 'Steam', program: null, played, ...more });

test('every game has fifteen keys that can be pressed, with two names and an icon', () => {
  const icons = readFileSync(new URL('../src/setIcons.ts', import.meta.url), 'utf8');
  const pascal = (name) => name.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join('');
  for (const { id, exes, icon, functions } of GAME_SETS) {
    assert.equal(functions.length, 15, id);
    assert.ok(exes.every((exe) => /^[^A-Z\\/]+\.exe$/.test(exe)), id);
    assert.equal(new Set(functions.map(({ keys }) => keys)).size, 15, id);
    for (const item of [...functions, { icon, keys: 'A', pl: 'a', en: 'a' }]) {
      const key = item.keys.split(' + ').pop();
      assert.ok(/^([A-Z0-9]|F([1-9]|1[0-2]))$/.test(key) || SHORTCUT_KEY_NAMES.includes(key), `${id}: ${item.keys}`);
      assert.ok(item.pl && item.en && icons.includes(`import { fa${pascal(item.icon)} }`), `${id}: ${item.icon}`);
    }
  }
});

test('a game gets its own keys, or the usual ones, and its profile starts with it', () => {
  const [known] = KNOWN_GAMES;
  assert.equal(setOfGame({ name: 'Any', program: known.exes[0] }).id, known.id);
  const other = setOfGame({ name: 'Other', program: 'other.exe' });
  assert.deepEqual([other.pl, other.exes, other.functions === GAME_SETS[0].functions], ['Other', ['other.exe'], true]);
  assert.deepEqual(setOfGame({ name: 'Other', program: null }).exes, []);
  const made = programProfile(other, 'b', profile, [profile], true);
  assert.deepEqual(made.programs, ['other.exe']);
  // Games read the keyboard in their own way.
  assert.ok(Object.entries(made.bindings).filter(([control]) => control.startsWith('button-')).every(([, { press }]) => press.type !== 'keys' || press.game));
  assert.equal(functionAction(other.functions[0]).game, undefined);
});

test('games on the keys: the last played one is the first, and each starts itself', () => {
  assert.deepEqual(inOrderOfPlay([game('Zebra'), game('Ada'), game('New', 9), game('Old', 3)]).map(({ name }) => name), ['New', 'Old', 'Ada', 'Zebra']);
  const view = sheetView(profile, 'games', 0, { windows: [], clips: [], games: [game('Ada'), game('Zebra')] });
  const { press } = view.bindings['button-2'];
  assert.deepEqual([press, defaultCaption(press, () => undefined), programOf(press)], [{ type: 'game', param: 'steam://rungameid/3', name: 'Ada' }, 'Ada', programOf({ type: 'game', param: 'steam://rungameid/3' })]);
  assert.deepEqual(view.bindings['button-1'], { press: { type: 'page', param: 'parent' } });
});

test('a copied look leaves the own texts and pictures, unless the whole look is wanted', () => {
  const look = { label: 'One', color: '#ff0000', on: { label: 'Works', frame: '#ffffff' }, when: [{ if: { type: 'playing' }, look: { color: '#00ff00', label: 'On' } }, { if: { type: 'call' }, look: { label: 'Call' } }] };
  const looks = { 'button-1': look, 'button-2': { label: 'Two', color: '#0000ff', textColor: '#123456', on: { label: 'Mine', color: '#000000' } } };
  const style = copyLook({ ...profile, looks }, 'button-1', ['button-1', 'button-2', 'button-3'], false).looks;
  assert.deepEqual([style['button-1'], style['button-2'].label, style['button-2'].color, style['button-2'].textColor, style['button-3'].label], [look, 'Two', '#ff0000', undefined, undefined]);
  assert.deepEqual([style['button-2'].on, style['button-3'].on], [{ label: 'Mine', frame: '#ffffff' }, { frame: '#ffffff' }]);
  assert.deepEqual(style['button-3'].when, [{ if: { type: 'playing' }, look: { color: '#00ff00' } }]);
  assert.deepEqual(copyLook({ ...profile, looks }, 'button-1', ['button-2'], true).looks['button-2'], look);
  // A key without a look takes the look of others away.
  assert.equal('button-3' in copyLook({ ...profile, looks: { 'button-3': { color: '#ff0000' } } }, 'button-4', ['button-3'], false).looks, false);
});

test('a look may depend on a device at home', () => {
  const when = (is, limit = 25, entity = 'light.a') => ({ type: 'home', entity, is, limit });
  const facts = (devices, phase = 'connected') => ({ now: 0, running: [], readings: {}, muted: false, call: false, playing: false, obs: NO_OBS, home: { ...NO_HOME, phase, devices } });
  const lamp = (state) => facts({ 'light.a': { state, name: 'Lamp' } });
  assert.deepEqual([isMet(when('on'), lamp('on')), isMet(when('off'), lamp('on')), isMet(when('off'), lamp('off')), isMet(when('off'), lamp('unavailable')), isMet(when('on'), facts({}))], [true, false, true, false, false]);
  assert.equal(isMet(when('on'), { ...lamp('on'), home: { ...lamp('on').home, phase: 'off' } }), false);
  const warm = (state) => facts({ 'sensor.t': { state, name: 'Room' } });
  assert.deepEqual(['25.4', '24', 'unknown'].map((state) => isMet(when('above', 25, 'sensor.t'), warm(state))), [true, false, false]);
  assert.equal(isMet(when('below', 25, 'sensor.t'), warm('24')), true);
  const look = { when: [{ if: when('on'), look: { color: '#ff0000' } }] };
  const own = { ...profile, looks: { 'button-1': look } };
  assert.deepEqual(usedEntities([own], [], []), ['light.a']);
  assert.deepEqual(importProfiles(exportProfiles([own], []), [], []).profiles[0].looks['button-1'], look);
});

test('the themes of the season stand first, and every theme is there once', () => {
  assert.deepEqual([0, 3, 6, 9, 11].map((month) => seasonOf(new Date(2026, month, 5))), ['winter', 'spring', 'summer', 'autumn', 'winter']);
  for (const [season, scenes] of Object.entries(SEASON_SCENES)) {
    const [first, ...others] = themeGroups(READY_THEMES, season);
    const all = [first, ...others].flatMap(([, themes]) => themes);
    assert.deepEqual(first[1].map(({ background }) => background.scene.id), scenes, season);
    assert.deepEqual([all.length, new Set(all).size], [READY_THEMES.length, READY_THEMES.length]);
  }
});

test('a set for OBS has the scenes, the sound and the sources that are there', () => {
  const source = (name) => ({ name, visible: true });
  const obs = { ...NO_OBS, phase: 'connected', scene: 'Game', scenes: [{ name: 'Start', group: false, sources: [source('Logo')] }, { name: 'Group', group: true, sources: [] }, { name: 'Game', group: false, sources: [source('Chat'), source('Camera')] }], inputs: [{ name: 'Mic', muted: false, level: 50 }], replay: null };
  const added = withObsSet(profile, 'root', 'o', obs);
  const page = added.profile.pages.find(({ id }) => id === added.pageId);
  const pressed = Object.values(page.bindings).map(({ press }) => press).filter(({ type }) => type !== 'page');
  assert.deepEqual(pressed.map(({ type, param }) => [type, param]), [['scene', 'Start'], ['scene', 'Game'], ['record', undefined], ['recordPause', undefined], ['stream', undefined], ['obsMute', 'Mic'], ['obsStats', 'Zgubione klatki'], ['sourceVisibility', 'Game\nChat'], ['sourceVisibility', 'Game\nCamera']]);
  const many = { ...obs, replay: false, scenes: Array.from({ length: 9 }, (_, index) => ({ name: `S${index}`, group: false, sources: [source('A'), source('B'), source('C')] })), inputs: ['a', 'b', 'c', 'd'].map((name) => ({ name, muted: false, level: 1 })) };
  const full = withObsSet(profile, 'root', 'o', many);
  const bindings = full.profile.pages.find(({ id }) => id === 'o').bindings;
  assert.equal(Object.keys(bindings).filter((control) => control.startsWith('button-')).length, 14, 'one key leads back');
  assert.ok(Object.values(bindings).some(({ press }) => press.type === 'replaySave'));
  assert.ok(faceOf(full.profile, 'button-1', { index: 0, active: false }, () => undefined));
});
