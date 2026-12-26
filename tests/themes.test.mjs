import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceOf } from '../src/looks.ts';
import { DEFAULT_LIGHT, lightsAfter } from '../src/moduleLights.ts';
import { exportProfile, exportTheme, importProfiles, importTheme, loadProfiles, newProfile } from '../src/storage.ts';
import {
  BASIC, NO_BACKDROP, READY_THEMES, adoptLooks, allBackToTheme, dropTheme, handMade, newTheme, ownTheme, pageTree, partOwner, setGeneralTheme, setPageTheme, themeBy, themeFrom, themeId, withTheme, withoutTheme,
} from '../src/themes.ts';

const IMAGE = 'data:image/jpeg;base64,x';
const page = (id, more = {}) => ({ id, name: id, bindings: {}, looks: {}, ...more });
const profile = (more = {}) => ({ ...newProfile('a', 'A'), pages: [page('one'), page('folder', { parent: 'one' }), page('two')], ...more });
const red = { ...DEFAULT_LIGHT, color: '#ff0000' };
const blue = { ...DEFAULT_LIGHT, color: '#0000ff' };
const keysOf = (look) => Object.fromEntries(Array.from({ length: 15 }, (_, index) => [`button-${index + 1}`, { ...look }]));

test('a folder looks like the page above it, and other pages like the general theme', () => {
  const source = setPageTheme(profile({ theme: 'gold' }), 'one', 'neon');
  assert.deepEqual(['root', 'one', 'folder', 'two', 'gone'].map((id) => themeId(source, id)), ['gold', 'neon', 'neon', 'gold', 'gold']);
  assert.equal(themeId(setPageTheme(source, 'folder', 'deep'), 'folder'), 'deep');
  assert.deepEqual(pageTree(source).map(({ id, depth }) => [id, depth]), [['root', 0], ['one', 0], ['folder', 1], ['two', 0]]);
  assert.equal(ownTheme(setGeneralTheme(source, 'night', false), 'one'), 'neon');
  assert.equal(ownTheme(setGeneralTheme(source, 'night', true), 'one'), undefined);
  assert.deepEqual([dropTheme(source, 'neon').pages[0].theme, dropTheme(source, 'gold').theme], [undefined, BASIC]);
});

test('a page may change its background and light alone', () => {
  const general = newTheme('general', 'G', { keys: { color: '#111111' }, lights: { base: red } });
  const own = newTheme('own', 'O', { parts: { background: true, keys: false, dial: false, lights: true }, background: { ...NO_BACKDROP, kind: 'color', color: '#222222' }, keys: { color: '#999999' }, lights: { base: blue } });
  const themes = [...READY_THEMES, general, own];
  const source = setPageTheme(profile({ theme: 'general', bindings: { 'button-1': { press: { type: 'play' } } } }), 'one', 'own');
  const root = withTheme(source, 'root', themes);
  const one = withTheme(source, 'one', themes);
  assert.deepEqual([root.lights.base.color, one.lights.base.color], ['#ff0000', '#0000ff']);
  const face = faceOf(one, 'button-1', { index: 0, active: false }, () => undefined);
  assert.deepEqual([face.fill, face.color], ['#222222', '#111111']);
  assert.equal(partOwner(own, general, 'keys').id, 'general');
  assert.equal(withTheme(source, 'root', themes, 'own').lights.base.color, '#0000ff');
  assert.deepEqual([withoutTheme(one).skin, withoutTheme(one).lights], [undefined, {}]);
});

test('what was set on a key by hand lies over the theme', () => {
  const looks = { 'button-1': { label: 'A', color: '#ff0000', image: IMAGE }, 'button-2': { label: 'B' }, dial: { color: '#ff0000' } };
  assert.equal(handMade(looks), 1);
  assert.deepEqual(allBackToTheme(looks), { 'button-1': { label: 'A' }, 'button-2': { label: 'B' }, dial: { color: '#ff0000' } });
  const made = themeFrom('t', 'T', { label: 'A', fill: '#123456', color: '#ffffff', round: true }, newTheme('', '', { lights: { base: red } }));
  assert.deepEqual([made.background.kind, made.background.color, made.keys, made.lights], ['color', '#123456', { color: '#ffffff', round: true }, { base: red }]);
});

test('looks from before 0.30 become themes', () => {
  const neon = { fill: '#111111', round: true, color: '#ffffff' };
  const old = { ...profile(), theme: undefined, lights: { base: red }, looks: keysOf(neon), pages: [page('one', { looks: keysOf(neon) }), page('two', { looks: keysOf(neon), wallpaper: { image: IMAGE, shade: 20 } })] };
  const { profiles: [read], themes } = adoptLooks([old], READY_THEMES);
  const general = themeBy(themes, read.theme);
  assert.deepEqual([general.background.color, general.keys, general.lights], ['#111111', { round: true, color: '#ffffff' }, { base: red }]);
  assert.deepEqual([read.looks, read.lights, ownTheme(read, 'one')], [{}, {}, undefined]);
  const picture = themeBy(themes, ownTheme(read, 'two'));
  assert.deepEqual([picture.background.image, picture.background.shade, picture.parts.lights], [IMAGE, 20, false]);
  // Once is enough.
  assert.deepEqual(adoptLooks([read], themes), { profiles: [read], themes });
});

test('a profile without any look takes the basic theme', () => {
  const { profiles: [read], themes } = adoptLooks([{ ...profile(), theme: undefined }], READY_THEMES);
  assert.deepEqual([read.theme, themes.length], [BASIC, READY_THEMES.length]);
  assert.deepEqual(themeBy(themes, BASIC).lights, {});
});

test('themes go to files with their profiles and come back once', () => {
  const own = newTheme('own', 'Mój', { lights: { base: red } });
  const source = profile({ theme: 'own' });
  const text = exportProfile(source, [], [...READY_THEMES, own]);
  assert.deepEqual(JSON.parse(text).themes.map(({ id }) => id), ['own']);
  const added = importProfiles(text, [], [], READY_THEMES);
  assert.deepEqual([added.themes.length, added.profiles[0].theme], [1, added.themes[0].id]);
  const again = importProfiles(text, [], [], [...READY_THEMES, own]);
  assert.deepEqual([again.themes, again.profiles[0].theme], [[], 'own']);
  assert.deepEqual(importTheme(exportTheme(own), [own]), { id: 'own', themes: [] });
  assert.equal(importTheme(exportTheme(own), []).themes[0].name, 'Mój');
  assert.throws(() => importTheme('{}', []));
});

test('ready themes are there from the start', () => {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const { profiles, themes } = loadProfiles();
  assert.deepEqual(themes.map(({ id }) => id), READY_THEMES.map(({ id }) => id));
  assert.equal(profiles[0].theme, BASIC);
});

test('a light that the open page does not set goes back to the usual one', () => {
  const levels = { screens: 100, lights: 50, lightsOn: true };
  const lights = lightsAfter(['base', 'knob-1'], { base: red }, { levels, dark: false });
  assert.deepEqual([lights.base, lights['knob-1'].color, lights['knob-1'].brightness], [red, DEFAULT_LIGHT.color, DEFAULT_LIGHT.brightness / 2]);
  assert.equal(lightsAfter(['knob-1'], {}, { levels, dark: true })['knob-1'].effect, 0);
});
