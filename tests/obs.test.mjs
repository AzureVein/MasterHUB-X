import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceOf } from '../src/looks.ts';
import { STEP_ACTIONS, newStep } from '../src/macros.ts';
import { defaultCaption, paramText } from '../src/model.ts';
import { NO_OBS, countsTime, obsProblem, obsStatus, obsWidget } from '../src/obs.ts';
import { DEFAULT_OBS, exportProfiles, loadSettings, newProfile } from '../src/storage.ts';

const idle = { active: false, paused: false, since: 0, elapsed: 0 };
const obs = {
  phase: 'connected', scene: 'Kamera', record: idle, stream: { ...idle, active: true, since: 1000 }, virtualCamera: false,
  scenes: [{ name: 'Kamera', group: false, sources: [{ name: 'Obraz', visible: true }, { name: 'Napisy', visible: false }] }, { name: 'Ekran', group: false, sources: [] }, { name: 'Grupa', group: true, sources: [] }],
  inputs: [{ name: 'Mikrofon', muted: true, level: 60 }],
};
const names = () => undefined;

test('a state is shown only when OBS has told it', () => {
  const cases = [
    [{ type: 'record' }, 'off'], [{ type: 'recordPause' }, 'off'], [{ type: 'stream' }, 'on'], [{ type: 'virtualCamera' }, 'off'],
    [{ type: 'scene', param: 'Kamera' }, 'on'], [{ type: 'scene', param: 'Ekran' }, 'off'], [{ type: 'scene', param: 'Usunięta' }, 'missing'], [{ type: 'scene', param: 'Grupa' }, 'missing'],
    [{ type: 'sourceVisibility', param: 'Kamera\nObraz\nUkryj' }, 'on'], [{ type: 'sourceVisibility', param: 'Kamera\nNapisy' }, 'off'], [{ type: 'sourceVisibility', param: 'Ekran\nObraz' }, 'missing'],
    [{ type: 'obsMute', param: 'Mikrofon\nWycisz' }, 'on'], [{ type: 'obsMute', param: 'Muzyka' }, 'missing'],
  ];
  for (const [action, status] of cases) {
    assert.equal(obsStatus(action, obs), status, JSON.stringify(action));
    assert.equal(obsStatus(action, NO_OBS), 'missing');
  }
  assert.equal(obsStatus({ type: 'play' }, NO_OBS), undefined);
  assert.equal(obsStatus(undefined, obs), undefined);
});

test('the screen counts the time of a recording and of a stream', () => {
  assert.equal(obsWidget({ type: 'record' }, obs, 5000), undefined);
  assert.deepEqual(obsWidget({ type: 'stream' }, obs, 66_500), { label: 'LIVE', value: '01:05', alert: true });
  assert.ok(countsTime({ type: 'stream' }, obs));
  const paused = { ...obs, record: { active: true, paused: true, since: 0, elapsed: 12_000 } };
  assert.deepEqual(obsWidget({ type: 'record' }, paused, 99_000), { label: 'Pauza', state: true, value: '00:12' });
  assert.equal(countsTime({ type: 'record' }, paused), false);
  assert.deepEqual(obsWidget({ type: 'obsVolume', param: 'Mikrofon' }, obs, 0), { label: 'Mikrofon', value: '60', unit: '%', fraction: 0.6, detail: 'Wyciszone', alert: true });
  assert.equal(obsWidget({ type: 'obsVolume', param: 'Muzyka' }, obs, 0), undefined);
});

test('the reason of a problem is told', () => {
  const scene = { type: 'scene', param: 'Usunięta' };
  assert.equal(obsProblem({ type: 'scene', param: 'Ekran' }, obs), null);
  assert.match(obsProblem(scene, obs), /Usunięta/);
  assert.match(obsProblem(scene, NO_OBS), /Integracje/);
  assert.match(obsProblem(scene, { ...NO_OBS, phase: 'waiting' }), /uruchomisz/);
  assert.equal(obsProblem({ type: 'play' }, NO_OBS), null);
});

test('captions use the names from OBS', () => {
  assert.equal(defaultCaption({ type: 'scene', param: 'Kamera' }, names), 'Kamera');
  assert.equal(defaultCaption({ type: 'sourceVisibility', param: 'Kamera\nObraz\nUkryj' }, names), 'Obraz');
  assert.equal(defaultCaption({ type: 'obsMute', param: '\nWycisz' }, names), 'Wycisz');
  assert.equal(defaultCaption({ type: 'record', param: 'Zatrzymaj' }, names), 'REC');
  assert.equal(paramText({ type: 'record', param: 'Zatrzymaj' }, names), 'Zatrzymaj');
  assert.equal(paramText({ type: 'record', param: 'Przełącz' }, names), undefined);
  assert.equal(paramText({ type: 'obsVolume', param: 'Mikrofon' }, names), 'Mikrofon');
});

test('a face without a state stays the same as before', () => {
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'scene', param: 'Kamera' } } } };
  const face = (live) => faceOf(profile, 'button-1', { index: 0, active: false }, names, live);
  assert.ok(!('status' in face()));
  assert.equal(face({ status: 'on' }).status, 'on');
});

test('macros may use every OBS action', () => {
  for (const type of ['record', 'recordPause', 'stream', 'virtualCamera', 'scene', 'sourceVisibility', 'obsMute', 'obsVolume']) assert.ok(STEP_ACTIONS.includes(type), type);
  assert.deepEqual(newStep('obsVolume'), { action: { type: 'obsVolume' }, level: 50 });
});

test('the connection is a setting of the computer, not of a profile', () => {
  let stored = null;
  globalThis.localStorage = { getItem: () => stored, setItem() {} };
  assert.deepEqual(loadSettings().obs, DEFAULT_OBS);
  stored = JSON.stringify({ obs: { enabled: true, host: '', port: 99999 } });
  assert.deepEqual(loadSettings().obs, { ...DEFAULT_OBS, enabled: true });
  assert.doesNotMatch(exportProfiles([newProfile('a', 'A')], []), /4455|host/);
});
