import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentTurn, freeTurnSlot, withTurns } from '../src/knobTurns.ts';
import { faceOf } from '../src/looks.ts';
import { DEFAULT_SAVER, hasTime, keyTexts, saverFaces, saverLights } from '../src/saver.ts';
import { NO_HOME } from '../src/home.ts';
import { NO_OBS } from '../src/obs.ts';
import { isMet, metLook, readCondition } from '../src/whenLook.ts';
import { SCENE_GROUPS, SCENE_IDS, changeScene, hasOwnColors, newScene, sceneFilm, uses } from '../src/scenes.ts';
import { exportProfiles, importProfiles, importTheme, exportTheme, newProfile } from '../src/storage.ts';
import { READY_THEMES, addedThemes, lightsOfScene, readyTheme, skinOf } from '../src/themes.ts';
import { answered, silentNames, trialsOf } from '../src/trials.ts';
import { EFFECT } from '../src/light.ts';

const profile = newProfile('p', 'P');

test('a scene lies behind the keys and each key shows its own part', () => {
  const theme = readyTheme('scene-drive');
  const view = { ...profile, ...skinOf(theme, theme) };
  const wall = (control) => faceOf(view, control, { index: 0, active: false }, () => undefined).wall;
  const [first, second, dial] = ['button-1', 'button-2', 'dial'].map(wall);
  assert.equal(first.scene.id, 'drive');
  assert.notEqual(first.x, second.x);
  const film = JSON.parse(sceneFilm(second, 90).slice('scene/'.length));
  assert.deepEqual([film.scene, film.width, film.height, film.turn, film.x], ['drive', 480, 272, 90, second.x]);
  assert.deepEqual([dial.width, dial.height], [240, 240]);
});

test('another scene has its own colors and keeps the movement', () => {
  const scene = changeScene({ ...newScene('drive'), color: '#123456', speed: 90, reacts: false }, 'lava');
  assert.deepEqual([scene.speed, scene.reacts, hasOwnColors(scene)], [90, false, true]);
  assert.equal(lightsOfScene({ ...scene, music: true }).base.effect, EFFECT.music);
});

test('a theme with a scene survives a file, and an unknown scene does not', () => {
  const theme = { ...readyTheme('scene-pond'), id: 'own', background: { ...readyTheme('scene-pond').background, scene: { ...newScene('pond'), speed: 77 } } };
  assert.equal(importTheme(exportTheme(theme), []).themes[0].background.scene.speed, 77);
  const strange = importTheme(exportTheme({ ...theme, background: { ...theme.background, scene: { id: 'other' } } }), []).themes[0];
  assert.deepEqual([strange.background.kind, strange.background.scene], ['none', undefined]);
});

test('scenes are in groups, and each has the settings that it uses', () => {
  assert.deepEqual(SCENE_GROUPS.flatMap(([, ids]) => ids).sort(), [...SCENE_IDS].sort());
  assert.deepEqual(['graph', 'aurora'].map((id) => uses(id, 'speed')), [false, true]);
  // Somebody who has had the first set and removed a part of it gets only the new ones.
  const added = addedThemes([], 1);
  assert.ok(added.some(({ background }) => background.scene.id === 'garage') && !added.some(({ background }) => background.scene.id === 'aurora'));
});

test('a scene that is a clock hides the clock of the saver', () => {
  const saver = { ...DEFAULT_SAVER, background: { ...DEFAULT_SAVER.background, scene: newScene('time') } };
  assert.deepEqual([hasTime(saver), hasTime(DEFAULT_SAVER)], [true, false]);
  assert.ok(Object.values(saverFaces(saver, newProfile('a', 'A'), Date.now(), false)).every(({ sign, hands }) => !sign && !hands));
});

test('a look may depend on a condition', () => {
  const facts = (more = {}) => ({ now: new Date(2026, 0, 5, 23, 30).getTime(), running: [], readings: {}, muted: false, call: false, playing: false, obs: NO_OBS, home: NO_HOME, ...more });
  const hot = { type: 'reading', metric: 'cpuTemp', above: true, limit: 80 };
  const look = { color: '#ffffff', when: [{ if: hot, look: { color: '#ff0000' } }, { if: { type: 'time', from: 1320, to: 360 }, look: { label: 'Noc' } }] };
  const held = new Set();
  assert.equal(metLook(look, facts({ readings: { cpuTemp: { value: 81 } } }), held), 0);
  assert.equal(metLook(look, facts({ readings: { cpuTemp: { value: 79 } } }), held), 0, 'it does not go back and forth near the limit');
  assert.equal(metLook(look, facts({ readings: { cpuTemp: { value: 70 } } }), held), 1);
  assert.equal(metLook(look, facts({ readings: { cpuTemp: { value: 79 } } }), held), 1);
  assert.equal(metLook(look, facts({ now: new Date(2026, 0, 5, 12).getTime() }), held), undefined);
  assert.ok(isMet({ type: 'running', program: 'a.exe' }, facts({ running: ['a.exe'] })) && !isMet({ type: 'front', program: '' }, facts({ front: '' })));

  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'copy' } } }, looks: { 'button-1': look } };
  const color = (live) => faceOf(profile, 'button-1', { index: 0, active: false }, () => undefined, live).color;
  assert.deepEqual([color({}), color({ met: 0 })], ['#ffffff', '#ff0000']);
  const again = importProfiles(exportProfiles([profile], []), [], []).profiles[0].looks['button-1'];
  assert.deepEqual(again, look);
  assert.deepEqual([readCondition({ type: 'reading', metric: 'x', limit: 1 }), readCondition({ type: 'toString' }), readCondition({ type: 'time', from: 1, to: 2000 })], [null, null, null]);
});

test('new ready themes join the ones of the user', () => {
  const mine = READY_THEMES.filter(({ background }) => background.kind !== 'scene').slice(0, 2);
  const all = addedThemes(mine);
  assert.equal(all.length, 2 + SCENE_IDS.length);
  assert.equal(addedThemes(all).length, all.length);
});

test('the saver writes the time over the keys, also on a module that stands on its side', () => {
  const now = new Date(2026, 4, 7, 9, 5);
  const flat = keyTexts({ clock: true, date: true }, now, false, 0);
  assert.deepEqual([5, 6, 7, 8, 9].map((key) => flat[key]), ['0', '9', ':', '0', '5']);
  assert.equal(flat[12], '7');
  const half = keyTexts({ clock: true, date: false }, now, true, 0);
  assert.deepEqual([half[5], half[6], Object.keys(half).length], [undefined, '9', 4]);
  const tall = Object.values(keyTexts({ clock: true, date: false }, now, false, 90));
  assert.deepEqual(tall.sort(), ['05', '09']);
  const faces = saverFaces({ ...DEFAULT_SAVER, background: { ...DEFAULT_SAVER.background, kind: 'none' } }, profile, now.getTime(), false);
  assert.deepEqual([Object.keys(faces).length, faces['button-1'].blank, faces.dial.hands.hours], [16, true, 9]);
});

test('the lights of the saver follow the scene, go dark or stay', () => {
  const usual = { base: { effect: EFFECT.solid, color: '#ff0000', color2: '#00ff00', reverse: false, brightness: 80, speed: 50 } };
  assert.equal(saverLights({ ...DEFAULT_SAVER, lights: 'scene' }, usual).base.color, DEFAULT_SAVER.background.scene.color);
  assert.equal(saverLights({ ...DEFAULT_SAVER, lights: 'off' }, usual).base.effect, EFFECT.off);
  assert.equal(saverLights({ ...DEFAULT_SAVER, lights: 'same' }, usual), usual);
});

test('a knob with several functions turns one of them at a time', () => {
  const bindings = { 'knob-1': { turn: { type: 'volume' }, 'turn-3': { type: 'microphone' }, press: { type: 'nextTurn' } }, 'knob-2': { turn: { type: 'zoom' } } };
  const view = { ...profile, bindings };
  assert.equal(freeTurnSlot(bindings['knob-1']), 'turn-2');
  const turned = (count) => withTurns(view, { 'p/knob-1': count }).bindings['knob-1'];
  assert.deepEqual([turned(0).turn.type, turned(1).turn.type, turned(2).turn.type], ['volume', 'microphone', 'volume']);
  assert.deepEqual([turned(1)['turn-3'], turned(1).press.type], [undefined, 'nextTurn']);
  assert.equal(withTurns({ ...view, bindings: { 'knob-2': bindings['knob-2'] } }, {}).bindings['knob-2'], bindings['knob-2']);
  assert.deepEqual(currentTurn(view, 'knob-1', { 'p/knob-1': 3 }), { index: 1, count: 2, slot: 'turn-3' });
});

test('the test of the modules knows which event proves what', () => {
  assert.deepEqual([trialsOf(['keys']).length, trialsOf(['knobs', 'faders', 'roller', 'dial']).length], [15, 9 + 10 + 4 + 3]);
  const knobs = trialsOf(['knobs']);
  assert.equal(silentNames(knobs, knobs).length, 3);
  assert.equal(silentNames(knobs.slice(1, 3), knobs).length, 2);
  const event = (controlType, controlIndex, eventType, more = {}) => answered({ deviceId: '', controlType, controlIndex, eventType, value: null, previous: null, direction: null, rawDirection: null, timestampMs: 0, ...more });
  assert.deepEqual(event('knobButton', 2, 'buttonPressed'), { control: 'knob-2', what: 'press' });
  assert.deepEqual(event('dialRotation', null, 'dialRotated', { direction: 'clockwise' }), { control: 'dial', what: 'right' });
  assert.deepEqual(event('fader', 4, 'faderValueChanged', { value: 99 }), { control: 'fader-4', what: 'high' });
  assert.equal(event('fader', 4, 'faderValueChanged', { value: 50 }), undefined);
  assert.equal(event('button', 3, 'buttonReleased'), undefined);
});
