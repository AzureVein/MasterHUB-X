import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setLanguage } from '../src/i18n.ts';
import { MASTERHUB_FORMAT, convertMasterHub } from '../src/masterhub.ts';
import { exportProfiles, importProfiles, newProfile } from '../src/storage.ts';

setLanguage('pl');
const JPEG = '/9j/4AAQ';
const hotkey = (...key) => ({ key, code: [] });
const key = (btnFunc, extra = {}) => ({ btnFunc, title: '', enableTitle: false, dropdownOption: 0, hotkey: hotkey(), folder: [], ...extra });
const turning = (btnFunc, extra = {}) => ({ btnFunc, functionIndex: 0, functionList: [], left: { dropdownOption: 0, hotkey: hotkey() }, right: { dropdownOption: 1, hotkey: hotkey() }, ...extra });
const source = (parts = {}) => ({ profileName: 'Praca', keypad: {}, ...parts });
const convert = (parts) => convertMasterHub(source(parts), newProfile('p', ''));
const keys = (...items) => ({ keypad: { S1: [items] } });
const press = (item) => { const { profile, leftovers } = convert(keys(item)); return [profile.bindings['button-1']?.press, leftovers[0]?.reason]; };

test('keys keep their programs, pages, sounds and pictures', () => {
  const { profile, leftovers } = convert(keys(
    key('app-files', { appFilePath: 'C:\\a b\\x.lnk', actionAppMode: 'Open', imageIcon: JPEG, title: 'Program', enableTitle: true }),
    key('web-url', { url: 'https://example.com/', title: 'Sklep', enableTitle: true }),
    key('play-pause', { appFilePath: 'C:\\gong.mp3' }), key(''), key('next-page'),
  ));
  assert.equal(profile.name, 'Praca');
  assert.deepEqual(profile.bindings, {
    'button-1': { press: { type: 'app', param: 'C:\\a b\\x.lnk' } }, 'button-2': { press: { type: 'web', param: 'https://example.com/' } },
    'button-3': { press: { type: 'sound', param: 'C:\\gong.mp3' } }, 'button-5': { press: { type: 'page', param: 'next' } },
  });
  // The title is already painted on the picture.
  assert.deepEqual(profile.looks, { 'button-1': { image: `data:image/jpeg;base64,${JPEG}` }, 'button-2': { label: 'Sklep' } });
  assert.deepEqual(leftovers, []);
});

test('a folder and a folder inside it become ours, without the way back', () => {
  const inner = key('new-folder', { title: 'Głębiej', folder: [key('new-folder'), key('undo-redo', { dropdownOption: 1 })] });
  const { profile } = convert(keys(key(''), key('new-folder', { title: 'Dev', enableTitle: true, folder: [key('new-folder'), inner, key('screen-capture')] })));
  const [dev, deeper] = profile.pages;
  assert.deepEqual([dev.name, dev.parent, deeper.name, deeper.parent], ['Dev', 'root', 'Głębiej', dev.id]);
  assert.deepEqual(profile.bindings, { 'button-2': { press: { type: 'keyFolder', param: dev.id } } });
  assert.deepEqual(dev.bindings, { 'button-2': { press: { type: 'keyFolder', param: deeper.id } }, 'button-3': { press: { type: 'screenshot', param: 'Wybrany fragment' } } });
  assert.deepEqual(deeper.bindings, { 'button-2': { press: { type: 'redo' } } });
});

test('further pages follow the first one', () => {
  const { profile } = convert({ keypad: { old: [[key('undo-redo')]], S1: [[key('undo-redo')], [key('zoom-in-out', { dropdownOption: 1 }), key('scroll-up-down')]] } });
  assert.equal(profile.pages.length, 1);
  assert.equal(profile.pages[0].parent, undefined);
  assert.deepEqual(profile.pages[0].bindings, { 'button-1': { press: { type: 'zoomOut' } }, 'button-2': { press: { type: 'scrollUp' } } });
});

test('shortcuts get our names, in our order', () => {
  for (const [names, expected] of [
    [['Control', 'Shift', 'Equal'], 'Ctrl + Shift + Plus'], [['Shift', 'LeftControl', 'z'], 'Ctrl + Shift + Z'], [['LeftSuper', 'Num4'], 'Win + 4'],
    [['ALT', 'F13'], 'Alt + F13'], [['Shift', '}'], 'Shift + ]'], [['Control', ' '], 'Ctrl + Spacja'], [['Page Down'], 'PageDown'],
  ]) assert.deepEqual(press(key('hot-key', { hotkey: hotkey(...names) })), [{ type: 'keys', param: expected }, undefined], names.join());
  assert.deepEqual(press(key('ps-merge-visible', { hotkey: hotkey('Control', 'E') }))[0], { type: 'keys', param: 'Ctrl + E' });
  for (const names of [[], ['Control', 'constructor'], ['A', 'B'], [5]]) {
    const [action, reason] = press(key('hot-key', { hotkey: hotkey(...names) }));
    assert.equal(action, undefined);
    assert.match(reason, /klawiszy/);
  }
});

test('what cannot be moved is listed and says why', () => {
  const cases = [
    [key('record-start-stop'), { type: 'record', param: 'Przełącz' }, null], [key('record-continue-pause'), { type: 'recordPause' }, null], [key('scenes', { selectSceneId: 'Kamera' }), { type: 'scene', param: 'Kamera' }, null],
    [key('source-visibility'), { type: 'sourceVisibility' }, /źródło/], [key('audio-mixer', { TypeID: 'Mute', MuteMode: 2 }), { type: 'obsMute', param: '\nWycisz' }, /źródło/], [key('audio-mixer', { TypeID: 'Set' }), undefined, /fader/],
    [key('obs-other'), undefined, /OBS/], [key('replay-buffer'), { type: 'replayBuffer', param: 'Przełącz' }, null], [key('filter'), { type: 'obsFilter' }, /nazwę/], [key('clear-chat'), undefined, /Twitch/], [key('streamlabs-scenes'), undefined, /Streamlabs/],
    [key('discord-mute'), undefined, /Discord/], [key('text'), undefined, /jeszcze nie ma/], [key('app-files'), undefined, /plik/], [key('app-files', { appFilePath: 'C:\\x.exe', actionAppMode: 'Close' }), undefined, /zamykania/],
    [key('profile'), { type: 'profile' }, /profil/], [key('timer', { countDownSecondDuration: 90 }), { type: 'timer', param: '1:30' }, null], [key('timer', { countDownSecondDuration: 300 }), { type: 'timer', param: '5' }, null],
  ];
  for (const [item, action, reason] of cases) {
    const [made, said] = press(item);
    assert.deepEqual(made, action, item.btnFunc);
    if (reason) assert.match(said, reason, item.btnFunc); else assert.equal(said, undefined);
  }
});

test('several actions of one key become a macro', () => {
  const { profile, macros, leftovers } = convert(keys(key('multi-tasking', { actionList: [key('undo-redo'), key('create-clip'), key('web-url', { url: 'https://example.com' })] }), key('macro', { macro: 'Control+C,Control+V' })));
  assert.deepEqual(macros[0].steps, [{ action: { type: 'undo' } }, { wait: 280 }, { action: { type: 'web', param: 'https://example.com' } }]);
  assert.deepEqual(macros[1].steps.map(({ action }) => action.param), ['Ctrl + C', 'Ctrl + V']);
  assert.deepEqual(profile.bindings['button-1'].press, { type: 'macro', param: macros[0].id });
  assert.equal(leftovers.length, 1);
});

test('knobs, rollers, faders and the dial keep their places', () => {
  const list = (btnFunc, extra) => ({ functionIndex: 0, btnFunc: 'x', functionList: [turning(btnFunc, extra)] });
  const { profile, leftovers } = convert({
    knobsList: { S: { rotateG: list('volume-control', { volumeControlProcessId: 0 }), rotateB: list('undo-redo'), rotateR: { functionIndex: 1, functionList: [turning('scroll-up-down'), turning('switch-desktop')] } } },
    rollerBlock: { S: { left: turning('zoom-in-out', { up: {}, down: {} }), right: { btnFunc: 'hot-key', up: { hotkey: hotkey(']') }, down: { hotkey: hotkey('[') } } } },
    sliders5List: { S: { 0: { btnFunc: 'volume-control', volumeControlProcessId: 0 }, 1: { btnFunc: 'audio-mixer' }, 2: { btnFunc: '' }, 3: { btnFunc: 'volume-control', volumeControlProcessId: 4711 } } },
    dialEncoder: { junk: turning(''), S: { ...list('media-track-control'), lcdDisplayMode: 'CPU Usage', imageName: 'x.png', imageBuffer: { data: [255, 216, 255, 224] } } },
  });
  assert.deepEqual(Object.fromEntries(Object.entries(profile.bindings).map(([control, { turn }]) => [control, turn])), {
    'knob-1': { type: 'volume', param: 'Cały system' }, 'knob-2': { type: 'turnUndo' }, 'knob-3': { type: 'turnDesktop' },
    'roller-1': { type: 'zoom' }, 'roller-2': { type: 'turnKeys', param: '[ | ]' }, 'fader-1': { type: 'volume', param: 'Cały system' }, 'fader-2': { type: 'obsVolume' }, 'fader-4': { type: 'appVolume' }, dial: { type: 'turnTrack' },
  });
  assert.deepEqual(profile.looks.dial, { show: { type: 'gauge', metric: 'cpu' } });
  assert.deepEqual(leftovers.map(({ control }) => control), ['knob-3', 'fader-2', 'fader-4']);
});

test('a dial with its own picture keeps it', () => {
  const { profile } = convert({ dialEncoder: { S: { ...turning(''), lcdDisplayMode: 'Default', imageName: 'x.png', imageBuffer: { data: [255, 216, 255, 224, 0, 16] } } } });
  assert.deepEqual(profile.looks.dial, { image: 'data:image/jpeg;base64,/9j/4AAQ' });
});

test('lights come from the whole device or from each module', () => {
  const deviceLightingEffect = { currentLightingEffectDevice: 'whole', wholeDevice: { effect: 9, color: '#743ADF', brightness: 1 }, basex64: { B: { effect: '1', color: '#112233', brightness: 70 } }, m003: { undefined: { effect: '1' } }, slider: {} };
  const whole = convert({ deviceLightingEffect }).profile.lights;
  assert.equal(Object.keys(whole).length, 9);
  assert.deepEqual([whole['fader-3'].effect, whole['fader-3'].brightness], [9, 50]);
  const own = convert({ deviceLightingEffect: { ...deviceLightingEffect, currentLightingEffectDevice: 'basex64' }, devices: { basex64: [{ serialNumber: 'B' }] } }).profile.lights;
  assert.deepEqual(Object.keys(own), ['base']);
  assert.deepEqual([own.base.effect, own.base.color, own.base.brightness], [1, '#112233', 70]);
});

test('a loaded profile is like any other', () => {
  const file = (...profiles) => JSON.stringify({ format: MASTERHUB_FORMAT, profiles });
  const macro = source(keys(key('multi-tasking', { actionList: [key('undo-redo')] }), key('new-folder', { title: 'Dev', folder: [key('new-folder'), key('create-clip')] })));
  const { profiles, macros, original } = importProfiles(file(macro, macro), [newProfile('x', 'Praca')], []);
  assert.deepEqual(profiles.map(({ name }) => name), ['Praca 2', 'Praca 3']);
  for (const profile of profiles) assert.ok(macros.some(({ id }) => id === profile.bindings['button-1'].press.param));
  assert.deepEqual(original[1].leftovers.map(({ control, page }) => [control, page]), [['button-2', 'Dev']]);
  assert.equal(importProfiles(exportProfiles(profiles, macros), [], []).profiles[0].pages[0].name, 'Dev');
  for (const wrong of [[], [{}], [5]]) assert.throws(() => importProfiles(file(...wrong), [], []), /żadnego profilu/);
});
