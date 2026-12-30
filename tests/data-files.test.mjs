import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DataFiles, profileFile } from '../src/dataFiles.ts';
import { brokenFiles, loadMacros, loadProfiles, loadSettings, newProfile, openData, saveProfiles, saveSettings } from '../src/storage.ts';

const old = new Map();
globalThis.localStorage = { getItem: (key) => old.get(key) ?? null, setItem: (key, value) => old.set(key, String(value)) };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A disk in memory. */
function disk(files = {}, broken = []) {
  const it = { files: { ...files }, broken, writes: [], full: false, locked: false };
  it.bridge = {
    load: async () => { if (it.locked) throw new Error('locked'); return { files: { ...it.files }, broken: it.broken }; },
    save: async (changed, removed) => {
      if (it.full) throw new Error('full');
      it.writes.push([Object.keys(changed), removed]);
      Object.assign(it.files, changed);
      for (const name of removed) delete it.files[name];
    },
  };
  return it;
}
const three = () => ['a', 'b', 'c'].map((id) => newProfile(id, id.toUpperCase()));
const ids = () => loadProfiles().profiles.map(({ id }) => id);

let kept = [];
const keep = async (backup) => { kept.push(JSON.parse(backup)); };
beforeEach(() => { old.clear(); kept = []; });

test('the first start moves the data and leaves the old copy', async () => {
  old.set('masterhubx.profiles.v2', JSON.stringify(three()));
  old.set('masterhubx.activeProfile.v1', 'b');
  old.set('masterhubx.macros.v1', JSON.stringify([{ id: 'm', name: 'M', steps: [], onError: 'stop', repeat: 'ignore' }]));
  old.set('masterhubx.settings.v1', JSON.stringify({ language: 'en', holdTime: 700 }));
  const before = new Map(old);
  const it = disk();
  await openData(it.bridge, keep);
  assert.deepEqual(Object.keys(it.files).sort(), ['macros', 'order', 'profiles/a', 'profiles/b', 'profiles/c', 'rules', 'settings', 'themes']);
  assert.deepEqual(ids(), ['a', 'b', 'c']);
  assert.equal(loadProfiles().activeId, 'b');
  assert.equal(loadMacros()[0].name, 'M');
  assert.equal(loadSettings().holdTime, 700);
  for (const [key, value] of before) assert.equal(old.get(key), value);

  // The old copy is not read again, even when it is newer.
  old.set('masterhubx.profiles.v2', '[]');
  await openData(it.bridge, keep);
  assert.deepEqual(ids(), ['a', 'b', 'c']);
});

test('data that could not be moved stays where it was', async () => {
  for (const problem of ['full', 'locked']) {
    old.clear();
    old.set('masterhubx.profiles.v2', JSON.stringify(three()));
    const it = disk();
    it[problem] = true;
    await openData(it.bridge, keep);
    assert.deepEqual(ids(), ['a', 'b', 'c']);
    saveProfiles([newProfile('d', 'D')], 'd');
    assert.equal(JSON.parse(old.get('masterhubx.profiles.v2'))[0].id, 'd');
    it[problem] = false;
    await openData(it.bridge, keep);
    assert.ok(it.files['profiles/d'], problem);
  }
});

test('files that cannot be read stop the start', async () => {
  const it = disk();
  await openData(it.bridge, keep);
  it.locked = true;
  await assert.rejects(openData(it.bridge, keep), /locked/);
});

test('only what changed is written, and a deleted profile loses its file', async () => {
  const it = disk();
  await openData(it.bridge, keep);
  const profiles = three();
  loadProfiles();
  saveProfiles(profiles, 'a');
  await settle();
  it.writes.length = 0;
  saveProfiles([profiles[0], { ...profiles[1], name: 'New' }, profiles[2]], 'a');
  await settle();
  assert.deepEqual(it.writes, [[['profiles/b'], []]]);
  saveProfiles([profiles[2], profiles[0]], 'c');
  await settle();
  assert.deepEqual(it.writes[1], [['order'], ['profiles/b']]);
  assert.deepEqual(ids(), ['c', 'a']);
});

test('a profile put there by hand is taken, and other files are left alone', async () => {
  const it = disk();
  await openData(it.bridge, keep);
  saveProfiles([newProfile('a', 'A')], 'a');
  await settle();
  Object.assign(it.files, { 'profiles/From a friend': JSON.stringify(newProfile('b', 'B')), 'profiles/copy': it.files['profiles/a'], 'profiles/other': '[1]' });
  await openData(it.bridge, keep);
  const { profiles, activeId } = loadProfiles();
  assert.deepEqual(profiles.map(({ id }) => id), ['a', 'b']);
  saveProfiles(profiles, activeId);
  await settle();
  assert.deepEqual(Object.keys(it.files).filter((name) => name.startsWith('profiles/')).sort(), ['profiles/a', 'profiles/b', 'profiles/copy', 'profiles/other']);
});

test('a file that differs only in capital letters is not removed', async () => {
  const it = disk({ order: '{}', 'profiles/A': JSON.stringify(newProfile('a', 'A')) });
  await openData(it.bridge, keep);
  const { profiles } = loadProfiles();
  saveProfiles(profiles, 'a');
  await settle();
  assert.ok(it.writes.every(([, removed]) => !removed.length));
});

test('a damaged file does not bring the old data back', async () => {
  old.set('masterhubx.profiles.v2', JSON.stringify(three()));
  await openData(disk({ 'profiles/x': JSON.stringify(newProfile('x', 'X')) }, ['order.json']).bridge);
  assert.deepEqual(ids(), ['x']);
  assert.deepEqual(brokenFiles(), ['order.json']);
});

test('a failed write is reported and repeated with the next change', async () => {
  const it = disk();
  const files = new DataFiles(it.bridge, { files: {}, broken: [] });
  const errors = [];
  files.onError((error) => errors.push(error.message));
  it.full = true;
  files.set('a', '1');
  await assert.rejects(files.saved());
  assert.deepEqual(errors, ['full']);
  it.full = false;
  files.set('b', '2');
  files.set('b', '3');
  await files.saved();
  assert.deepEqual(it.files, { a: '1', b: '3' });
  assert.equal(it.writes.length, 1);
});

test('every id has its own allowed file name', () => {
  assert.equal(profileFile('profile-12'), 'profiles/profile-12');
  const names = ['A', 'a', 'con', '../x', 'Zażółć', '', 'x'.repeat(200)].map(profileFile);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^profiles\/[a-z0-9-]{1,80}$/);
});

test('settings are kept too', async () => {
  const it = disk();
  await openData(it.bridge, keep);
  saveSettings({ ...loadSettings(), holdTime: 900 });
  await settle();
  assert.equal(JSON.parse(it.files.settings).holdTime, 900);
});

test('the settings of songs and faders load, and broken ones become the usual ones', async () => {
  await openData(null);
  const { media, faderThreshold } = loadSettings();
  assert.deepEqual([media.pages.music, media.pages.youtube, media.others, media.least, faderThreshold], [true, false, false, 30, 2]);
  saveSettings({ ...loadSettings(), faderThreshold: 5, media: { ...media, pages: { ...media.pages, youtube: true }, programs: ['vlc.exe', 7], least: 9999 } });
  const read = loadSettings();
  assert.deepEqual([read.media.pages.youtube, read.media.programs, read.media.least, read.faderThreshold], [true, ['vlc.exe'], 30, 5]);
});
