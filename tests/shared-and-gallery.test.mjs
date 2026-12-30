import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fitProfile } from '../src/fitModules.ts';
import { readGalleryList } from '../src/gallery.ts';
import { setLanguage } from '../src/i18n.ts';
import { joinRules, markOf, markOfBundle, mergeShared, planPart, planShared, seenNow } from '../src/shared.ts';
import { commonSettings, exportProfile, importProfiles, importTheme, newProfile, readBundle, readSettings, withCommon } from '../src/storage.ts';
import { READY_THEMES } from '../src/themes.ts';

const none = { write: [], take: [], both: [], drop: [], tell: [], revive: [] };
const plan = (sides, setup = {}) => planShared({ here: {}, there: {}, unread: [], gone: [], ...sides }, { seen: {}, removed: [], ...setup });

test('the newer side wins, and two changes keep both', () => {
  assert.deepEqual(plan({ here: { a: '1' }, there: { a: '1' } }), none);
  assert.deepEqual(plan({ here: { a: '2' }, there: { a: '1' } }, { seen: { 'p:a': '1' } }), { ...none, write: ['a'] });
  assert.deepEqual(plan({ here: { a: '1' }, there: { a: '2' } }, { seen: { 'p:a': '1' } }), { ...none, take: ['a'] });
  assert.deepEqual(plan({ here: { a: '2' }, there: { a: '3' } }, { seen: { 'p:a': '1' } }), { ...none, both: ['a'] });
  assert.deepEqual(plan({ here: { a: '2' }, there: { a: '3' } }), { ...none, both: ['a'] });
  assert.deepEqual(plan({ here: { a: '1' }, there: { b: '1' } }), { ...none, write: ['a'], take: ['b'] });
});

test('only what the user has deleted is deleted', () => {
  const seen = { 'p:a': '1' };
  // The service has not copied the file yet, or the user has emptied the account.
  assert.deepEqual(plan({ here: { a: '1' } }, { seen }), { ...none, write: ['a'] });
  assert.deepEqual(plan({ here: { a: '1' }, gone: ['a'] }, { seen }), { ...none, drop: ['a'] });
  // It was changed here after it had been deleted there.
  assert.deepEqual(plan({ here: { a: '2' }, gone: ['a'] }, { seen }), { ...none, write: ['a'], revive: ['a'] });
  // Restoring a copy of data is not deleting.
  assert.deepEqual(plan({ there: { a: '1' } }, { seen }), { ...none, take: ['a'] });
  assert.deepEqual(plan({ there: { a: '1' } }, { seen, removed: ['a'] }), { ...none, tell: ['a'] });
  assert.deepEqual(plan({ there: { a: '2' } }, { seen, removed: ['a'] }), { ...none, take: ['a'] });
  assert.deepEqual(plan({ here: { a: '2' }, unread: ['a'] }, { seen }), none);
});

const profile = (id, more = {}) => ({ ...newProfile(id, id.toUpperCase()), ...more });
const macro = (id, name) => ({ id, name, onError: 'stop', repeat: 'ignore', times: 1, steps: [{ wait: 100 }] });
const options = () => { let count = 0; return { copyName: (name) => `${name} 2`, newId: () => `new-${++count}` }; };

test('a mark does not depend on the order of fields, and the usual profile is a matter of each computer', () => {
  assert.equal(markOf({ a: 1, b: [2, { c: 3, d: undefined }] }), markOf({ b: [2, { c: 3 }], a: 1 }));
  assert.notEqual(markOf({ a: 1 }), markOf({ a: 2 }));
  const bundle = readBundle(exportProfile(profile('a'), [], READY_THEMES));
  assert.equal(markOfBundle(bundle), markOfBundle({ ...bundle, profile: { ...bundle.profile, isDefault: true } }));
  assert.equal(markOfBundle(readBundle(JSON.stringify({ format: 'masterhub-x-profiles', version: 1, profiles: [bundle.profile], macros: [], themes: bundle.themes }))), markOfBundle(bundle));
});

test('both versions of a profile stay after two changes', () => {
  const here = profile('a', { programs: ['x.exe'], bindings: { 'button-1': { press: { type: 'copy' } } } });
  const there = profile('a', { bindings: { 'button-1': { press: { type: 'paste' } } } });
  const merged = mergeShared({ profiles: [here, profile('b')], macros: [], themes: [] }, { take: [], both: ['a'], drop: ['b'] }, { a: { profile: there, macros: [], themes: [] } }, {}, options());
  assert.deepEqual(merged.profiles.map(({ id, name }) => [id, name]), [['a', 'A'], ['new-1', 'A 2']]);
  assert.equal(merged.profiles[0].bindings['button-1'].press.type, 'paste');
  assert.equal(merged.profiles[1].bindings['button-1'].press.type, 'copy');
  assert.deepEqual([merged.profiles[1].programs, merged.renamed], [[], { a: 'new-1' }]);
});

test('a macro changed in both places is copied, and the profiles from here keep theirs', () => {
  const mine = { profiles: [profile('b', { bindings: { 'button-1': { press: { type: 'macro', param: 'm' } } } })], macros: [macro('m', 'Tutaj')], themes: [] };
  const bundles = { a: { profile: profile('a', { bindings: { 'button-1': { press: { type: 'macro', param: 'm' } } } }), macros: [macro('m', 'Tam')], themes: [] } };
  const merged = mergeShared(mine, { take: ['a'], both: [], drop: [] }, bundles, {}, options());
  assert.deepEqual(merged.macros.map(({ id, name }) => [id, name]), [['m', 'Tam'], ['new-1', 'Tutaj 2']]);
  assert.deepEqual(merged.profiles.map(({ id, bindings }) => [id, bindings['button-1'].press.param]), [['b', 'new-1'], ['a', 'm']]);
  // Unchanged here since the last time: the new one simply takes its place.
  const calm = mergeShared(mine, { take: ['a'], both: [], drop: [] }, bundles, { 'm:m': markOf(mine.macros[0]) }, options());
  assert.deepEqual([calm.macros.length, calm.profiles[0].bindings['button-1'].press.param], [1, 'm']);
});

test('after taking and writing nothing is left to do', () => {
  const bundle = readBundle(exportProfile(profile('a'), [], READY_THEMES));
  const seen = seenNow([bundle]);
  assert.equal(seen['p:a'], markOfBundle(bundle));
  assert.deepEqual(plan({ here: { a: seen['p:a'] }, there: { a: seen['p:a'] } }, { seen }), none);
  for (const text of ['', '{', '{}', JSON.stringify({ format: 'masterhub-x-profiles', version: 1, profiles: [] })]) assert.equal(readBundle(text), null);
});

const file = (name) => readFileSync(`gallery/${name}`, 'utf8');

test('every entry of the gallery opens and starts nothing', () => {
  setLanguage('pl');
  const items = readGalleryList(file('index.json'));
  assert.deepEqual(items.map((item) => item.file).sort(), ['profiles', 'themes'].flatMap((folder) => readdirSync(`gallery/${folder}`).map((name) => `${folder}/${name}`)).sort());
  for (const { kind, file: name, about } of items) {
    assert.ok(about, name);
    if (kind === 'theme') { assert.equal(importTheme(file(name), []).themes.length, 1); continue; }
    const added = importProfiles(file(name), [], [], READY_THEMES);
    assert.deepEqual([added.profiles.length, added.macros, added.rules, added.themes], [1, [], [], []], name);
    const types = Object.values(added.profiles[0].bindings).flatMap((own) => Object.values(own)).map(({ type }) => type);
    assert.ok(!types.some((type) => ['app', 'script', 'http', 'scriptValue', 'webValue', 'web', 'folder', 'macro', 'text', 'shutdown'].includes(type)), name);
    assert.deepEqual(fitProfile(added.profiles[0], ['dial', 'knobs', 'keys', 'faders', 'roller']).moved, []);
  }
});

test('the list of the gallery leaves out what this version does not know', () => {
  const item = (file, name = { en: 'A' }) => ({ file, name, about: { en: 'x' } });
  const read = (items, version = 1) => readGalleryList(JSON.stringify({ version, items })).map(({ file }) => file);
  assert.deepEqual(read([item('profiles/a.json'), item('../a.json'), item('sounds/a.json'), item('themes/b.json', {}), null, {}]), ['profiles/a.json']);
  assert.deepEqual(read([item('profiles/a.json')], 2), []);
});

test('settings and rules go to the cloud or come from it, and what belongs to a computer stays', () => {
  assert.deepEqual([planPart('a', undefined, undefined), planPart('a', 'a', undefined), planPart('b', 'a', 'a'), planPart('a', 'b', 'a'), planPart('b', 'c', 'a'), planPart('a', 'b', undefined)], ['write', 'same', 'write', 'take', 'both', 'both']);
  assert.deepEqual(joinRules([{ id: 'a', name: 'here' }, { id: 'b' }], [{ id: 'a', name: 'there' }]), [{ id: 'a', name: 'there' }, { id: 'b' }]);
  const mine = readSettings({ holdTime: 500, obs: { enabled: true, port: 4460 }, night: { auto: true, set: { on: true } }, twitch: { clientId: 'mine' } });
  const common = commonSettings(mine);
  assert.ok(!('obs' in common) && !('twitch' in common) && !('hubs' in common) && !('modules' in common) && !('set' in common.night) && common.holdTime === 500);
  const next = withCommon(mine, { ...commonSettings(readSettings({ holdTime: 800, faderThreshold: 4 })), obs: { enabled: false }, autoConnect: true });
  assert.deepEqual([next.holdTime, next.faderThreshold, next.obs.port, next.twitch.clientId, next.night.set, next.night.auto, next.autoConnect], [800, 4, 4460, 'mine', { on: true }, false, false]);
  assert.equal(markOf(commonSettings(withCommon(mine, common))), markOf(common), 'nothing goes round without an end');
});
