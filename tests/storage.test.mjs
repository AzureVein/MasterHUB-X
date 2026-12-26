import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { defaultCaption, gestureFor, programOf } from '../src/model.ts';
import { backupText, exportProfile, exportProfiles, importProfiles, loadMacros, loadProfiles, loadSettings, migrateOldProfiles, newProfile, readBackup, saveMacros, saveProfiles, saveSettings } from '../src/storage.ts';
import { READY_THEMES, themeBy } from '../src/themes.ts';

const store = new Map();
globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
beforeEach(() => store.clear());

const old = (actionsByControl, extra = {}) => ({ id: 'production', name: 'Produkcja', orientation: 'portrait', moduleOrder: ['keys', 'dial'], moduleGap: 22, zoom: 110, createdAt: 5, actionsByControl, ...extra });

test('a 0.6 profile keeps its name, layout and actions', () => {
  const { profiles: [profile], skipped } = migrateOldProfiles([old({
    'button-2': [{ id: 'obs-record' }], 'dial-rotation': [{ id: 'brightness-1700' }], 'dial-button': [{ id: 'media-play-1700' }], 'knob-1': [{ id: 'hotkey-1' }],
  })], { 'button-2': 'REC', 'fader-1': 'Mikrofon' });
  assert.equal(skipped, 0);
  assert.equal(profile.name, 'Produkcja');
  assert.equal(profile.orientation, 'portrait');
  assert.equal(profile.moduleGap, 22);
  assert.deepEqual(profile.moduleOrder, ['keys', 'dial', 'knobs', 'faders', 'roller']);
  assert.deepEqual(profile.bindings, {
    'button-2': { press: { type: 'record' } }, dial: { turn: { type: 'brightness' }, press: { type: 'play' } }, 'knob-1': { press: { type: 'keys' } },
  });
  assert.deepEqual(profile.looks, { 'button-2': { label: 'REC' } });
});

test('the second action of a key becomes its hold action, the rest is counted as skipped', () => {
  const { profiles: [profile], skipped } = migrateOldProfiles([old({
    'button-1': [{ id: 'macro-1' }, { id: 'script-2' }, { id: 'hotkey-3' }], 'fader-1': [{ id: 'obs-record-4' }],
  })], null);
  assert.deepEqual(profile.bindings['button-1'], { press: { type: 'macro' }, hold: { type: 'script' } });
  assert.equal(profile.bindings['fader-1'], undefined);
  assert.equal(skipped, 2);
});

test('old data is not changed and the new format takes precedence', () => {
  const before = JSON.stringify([old({ 'button-2': [{ id: 'obs-record' }] })]);
  store.set('masterhubx.profiles.v1', before);
  const first = loadProfiles();
  first.profiles[0].name = 'Nowa';
  saveProfiles(first.profiles, first.activeId);
  assert.equal(store.get('masterhubx.profiles.v1'), before);
  assert.equal(loadProfiles().profiles[0].name, 'Nowa');
  assert.deepEqual(loadProfiles().profiles, first.profiles);
});

test('damaged data does not block the start', () => {
  for (const bad of ['{', '[]', '[null, 5, {"id": 1}]', '"x"']) {
    store.set('masterhubx.profiles.v1', bad);
    store.set('masterhubx.profiles.v2', bad);
    assert.equal(loadProfiles().profiles[0].name, 'Produkcja');
  }
  store.set('masterhubx.profiles.v2', JSON.stringify([{ id: 'a', name: 'A', bindings: { 'button-1': { press: { type: 'constructor' }, turn: { type: 'zoom' } } } }]));
  assert.deepEqual(loadProfiles().profiles[0].bindings, { 'button-1': {} });
});

test('an action is assigned only to a matching gesture', () => {
  assert.equal(gestureFor('button-1', 'play', 'hold'), 'hold');
  assert.equal(gestureFor('button-1', 'volume'), undefined);
  assert.equal(gestureFor('fader-1', 'play'), undefined);
  assert.equal(gestureFor('dial', 'play', 'turn'), 'press');
});

test('saving and loading loses nothing', () => {
  const profile = { ...loadProfiles().profiles[0], rows: 1, orientation: 'portrait', bindings: { dial: { press: { type: 'play' }, turn: { type: 'volume', param: 'Cały system' }, 'menu-2': { type: 'zoom' }, 'menu-10': { type: 'app', param: 'x' } }, 'button-2': { press: { type: 'record' }, double: { type: 'next' }, hold: { type: 'scene', param: 'Kamera' } } }, looks: { 'button-2': { color: '#a98bff', label: 'Start', image: 'data:image/jpeg;base64,AA' } },
    pages: [{ id: 'p', name: 'Montaż', bindings: { 'button-1': { press: { type: 'page', param: 'root' } } }, looks: {} }, { id: 'f', name: 'Efekty', parent: 'p', bindings: {}, looks: {} }],
    dialMenu: true,
    screens: { keys: 70 } };
  saveProfiles([profile], profile.id);
  assert.deepEqual(loadProfiles().profiles, [profile]);
});

test('lights of whole modules from 0.9 are given to their elements', () => {
  store.set('masterhubx.profiles.v2', JSON.stringify([{ id: 'a', name: 'A', lights: { knobs: { effect: 7, color: '#112233', brightness: 40, speed: 60 }, base: { effect: 77 } } }]));
  const { profiles, themes } = loadProfiles();
  const { lights } = themeBy(themes, profiles[0].theme);
  assert.deepEqual(Object.keys(lights), ['knob-1', 'knob-2', 'knob-3']);
  assert.deepEqual(lights['knob-2'], { effect: 9, color: '#112233', color2: '#ff40a0', reverse: false, brightness: 40, speed: 60 });
});

test('an effect stays only on controls that have it', () => {
  store.set('masterhubx.profiles.v2', JSON.stringify([{ id: 'a', name: 'A', lights: { 'knob-1': { effect: 12 }, 'fader-1': { effect: 12 }, 'fader-2': { effect: 11 }, base: { effect: 11 } } }]));
  const { profiles, themes } = loadProfiles();
  assert.deepEqual(Object.keys(themeBy(themes, profiles[0].theme).lights), ['knob-1', 'fader-2']);
});

test('full storage is reported', () => {
  const { setItem } = globalThis.localStorage;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(saveProfiles([], 'x'), false);
  globalThis.localStorage.setItem = setItem;
  assert.equal(saveProfiles([], 'x'), true);
});

test('profiles from a file join the existing ones', () => {
  const first = { ...newProfile('a', 'Praca'), bindings: { 'button-1': { press: { type: 'profile', param: 'b' } } }, pages: [{ id: 'p', name: 'P', bindings: { 'button-2': { press: { type: 'profile', param: 'gone' } } }, looks: {} }] };
  const text = exportProfiles([first, newProfile('b', 'Dom')], []);
  const { profiles: [work, home] } = importProfiles(`\uFEFF${text}`, [newProfile('a', 'Praca')], []);
  assert.deepEqual([work.name, home.name], ['Praca 2', 'Dom']);
  assert.ok(![work.id, home.id].includes('a') && work.id !== home.id);
  assert.equal(work.bindings['button-1'].press.param, home.id);
  assert.equal(work.pages[0].bindings['button-2'].press.param, 'gone');
});

test('macros from a file keep their assignments and are not repeated', () => {
  const macro = { id: 'm', name: 'Start', onError: 'stop', repeat: 'ignore', times: 1, steps: [{ action: { type: 'play' } }, { wait: 500 }] };
  const jump = { ...macro, id: 'n', name: 'Dom', steps: [{ action: { type: 'profile', param: 'a' } }] };
  const profile = { ...newProfile('a', 'Praca'), bindings: { 'button-1': { press: { type: 'macro', param: 'm' }, hold: { type: 'macro', param: 'n' } } } };
  const text = exportProfiles([profile], [macro, jump]);
  const fresh = importProfiles(text, [], [{ ...macro, id: 'x', steps: [] }]);
  const { press, hold } = fresh.profiles[0].bindings['button-1'];
  assert.deepEqual(fresh.macros.map(({ id, name }) => [id, name]), [[press.param, 'Start 2'], [hold.param, 'Dom']]);
  assert.equal(fresh.macros[1].steps[0].action.param, fresh.profiles[0].id);
  const again = importProfiles(text, [], [{ ...macro, id: 'mine' }]);
  assert.equal(again.profiles[0].bindings['button-1'].press.param, 'mine');
  assert.deepEqual(again.macros.map(({ name }) => name), ['Dom']);
  // A file of an older version has no macros.
  assert.deepEqual(importProfiles(JSON.stringify({ format: 'masterhub-x-profiles', version: 1, profiles: [profile] }), [], []).macros, []);
});

test('recordings and repeating survive saving and a file', () => {
  const recording = [{ after: 0, key: 65, scan: 30 }, { after: 80, key: 65, scan: 30, up: true }, { after: 9, button: 'left' }, { after: 9, button: 'left', up: true }, { after: 1, wheel: -120 }];
  const macro = { id: 'm', name: 'M', onError: 'stop', repeat: 'ignore', times: 0, steps: [{ recording, gap: 10 }] };
  saveMacros([macro, { ...macro, times: -1, steps: [{ recording, gap: 0 }, { recording: [{ after: 0, key: 'x' }], gap: null }] }]);
  const [same, repaired] = loadMacros();
  assert.deepEqual(same, macro);
  assert.deepEqual([repaired.times, repaired.steps], [1, [{ recording, gap: null }]]);
  assert.deepEqual(importProfiles(exportProfiles([newProfile('a', 'A')], [macro]), [], []).macros[0].steps, macro.steps);
});

test('stored macros are checked', () => {
  const steps = [{ wait: 200 }, { wait: 5 }, { wait: 'x' }, { action: { type: 'volume', param: 'Cały system' }, level: 30 }, { action: { type: 'volume' }, level: 900 }, { action: { type: 'macro', param: 'm' } }, { action: { type: 'timer' } }, null];
  assert.equal(saveMacros([{ id: 'm', name: 'M', steps, onError: 'other' }, { id: 1 }, null]), true);
  assert.deepEqual(loadMacros(), [{ id: 'm', name: 'M', onError: 'stop', repeat: 'ignore', times: 1, steps: [{ wait: 200 }, { action: { type: 'volume', param: 'Cały system' }, level: 30 }, { action: { type: 'volume' }, level: 50 }] }]);
});

test('a wrong file is refused', () => {
  for (const wrong of ['', '[]', '{"format":"other","profiles":[]}', '{"format":"masterhub-x-profiles","version":1,"profiles":[{}]}']) assert.throws(() => importProfiles(wrong, [], []), /profil/);
  assert.throws(() => importProfiles('{"format":"masterhub-x-profiles","version":2,"profiles":[]}', [], []), /nowszej/);
});

test('closing goes to the background until the user turns it off', () => {
  assert.deepEqual([loadSettings().background, loadSettings().backgroundExplained], [true, false]);
  saveSettings({ ...loadSettings(), background: false });
  assert.equal(loadSettings().background, false);
});

test('a backup brings back everything as it was', () => {
  const profiles = [{ ...newProfile('a', 'A'), group: 'Work', programs: ['code.exe'] }, { ...newProfile('b', 'B'), isDefault: true, bindings: { 'button-1': { press: { type: 'macro', param: 'm' } } } }, { ...newProfile('c', 'C'), isDefault: true }];
  const macros = [{ id: 'm', name: 'M', steps: [{ wait: 500 }], onError: 'stop', repeat: 'ignore', times: 1 }, { id: 'n', name: 'N', steps: [], onError: 'stop', repeat: 'ignore', times: 1 }];
  const rules = [{ id: 'r', enabled: true, when: { type: 'time', minute: 60, days: [1] }, action: { type: 'play' } }];
  const back = readBackup(backupText({ profiles, activeId: 'c', macros, rules, themes: READY_THEMES }));
  assert.deepEqual(back.profiles.slice(0, 2), profiles.slice(0, 2));
  assert.equal(back.profiles[2].isDefault, undefined);
  assert.deepEqual([back.activeId, back.macros, back.rules, back.themes], ['c', macros, rules, READY_THEMES]);
  for (const text of ['', '{}', '{"format":"masterhub-x-profiles","version":1,"profiles":[]}']) assert.throws(() => readBackup(text));
  const [one] = importProfiles(exportProfile(profiles[1], macros, []), profiles, [], []).profiles;
  assert.equal(one.isDefault, undefined);
  assert.deepEqual(JSON.parse(exportProfile(profiles[1], macros, [])).macros.map(({ id }) => id), ['m']);
});

test('the name of a program from the list stays with the action', () => {
  const binding = { type: 'app', running: true, param: 'C:\\Apps\\obs64.exe', name: 'OBS Studio' };
  const source = { ...newProfile('names', 'Nazwy'), bindings: { 'button-1': { press: binding } } };
  assert.deepEqual(readBackup(backupText({ profiles: [source], activeId: source.id, macros: [], rules: [] })).profiles[0].bindings['button-1'].press, binding);
  assert.equal(defaultCaption(binding, () => undefined), 'OBS Studio');
  assert.equal(programOf({ type: 'app', param: '"C:\\a b\\x.exe" --start' }), 'C:\\a b\\x.exe');
  assert.equal(programOf({ type: 'web', param: 'example.com' }), undefined);
});
