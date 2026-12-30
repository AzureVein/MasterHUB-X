import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraSet, cameraSetParam, cameraText, cameraTurn, cameraTurnParam, keptValues } from '../src/camera.ts';
import { cameraFace } from '../src/volumeNotice.ts';
import { NO_STREAMLABS, countsStreamlabsTime, streamlabsProblem, streamlabsStatus, streamlabsWidget, streamlabsWorks } from '../src/streamlabs.ts';
import { NO_TWITCH, countsLive, twitchProblem, twitchStatus, twitchWanted, twitchWidget } from '../src/twitch.ts';
import { defaultCaption } from '../src/model.ts';
import { loadSettings } from '../src/storage.ts';

test('settings of a camera are read and written in one way', () => {
  assert.deepEqual(cameraTurn(), { part: 'Zoom', camera: '', picture: false });
  for (const param of ['Zoom', 'Ostrość\nCam', 'Ciepło\n\nPodgląd na Dialu']) assert.equal(cameraTurnParam(cameraTurn(param)), param);
  assert.deepEqual(cameraSet('Cam\n150\n\nauto'), { camera: 'Cam', values: ['150', '', 'auto', ''] });
  assert.equal(cameraSetParam('Cam', ['', '', '', '']), 'Cam');
  // Zero is a value, and what cannot be set is left out.
  assert.deepEqual(keptValues([{ part: 'warmth', value: 0, has: true }, { part: 'zoom', value: null, has: true }, { part: 'focus', value: 3, has: false }]), ['auto', '', '', '0']);
});

test('a camera speaks as people do', () => {
  assert.equal(cameraText({ part: 'zoom', value: 220, lowest: 100, percent: 40 }), '2,2×');
  assert.equal(cameraText({ part: 'zoom', value: 5, lowest: 0, percent: 40 }), '40%');
  assert.equal(cameraText({ part: 'warmth', value: 4600, lowest: 2800, percent: 51 }), '4600 K');
  const level = { control: 'knob-1', part: 'brightness', value: 12, lowest: -64, percent: 60 };
  assert.equal(cameraFace(level, 'ring').image, undefined);
  const seen = cameraFace(level, 'ring', 'data:x');
  assert.equal(seen.image, 'data:x');
  assert.equal(seen.moment.style, 'cover');
});

const live = { ...NO_TWITCH, phase: 'connected', known: true, live: { viewers: 128, since: 1000 }, followers: 9, modes: { ...NO_TWITCH.modes, slow: true }, title: 'Hello', category: 'Chess' };

test('Twitch is asked only about what is shown', () => {
  const none = { live: false, followers: false, modes: false, shield: false, channel: false };
  assert.deepEqual(twitchWanted([undefined, { type: 'play' }, { type: 'twitchChat', param: 'x' }]), none);
  assert.deepEqual(twitchWanted([{ type: 'twitchViewers' }]), { ...none, live: true });
  assert.deepEqual(twitchWanted([{ type: 'twitchViewers', param: 'Obserwujący' }, { type: 'twitchMode', param: 'Tarcza\nWłącz' }]), { ...none, followers: true, shield: true });
  assert.deepEqual(twitchWanted([{ type: 'twitchMode' }, { type: 'twitchTitle', param: 'a' }]), { ...none, modes: true, channel: true });
});

test('keys show the state of the stream', () => {
  const status = (type, param, state = live) => twitchStatus({ type, param }, state);
  assert.equal(status('play'), undefined);
  assert.equal(status('twitchChat', 'x', NO_TWITCH), 'missing');
  assert.deepEqual([status('twitchMode'), status('twitchMode', 'Powolny czat\nWłącz\n30')], ['off', 'on']);
  assert.deepEqual([status('twitchTitle', 'Hello\nchess'), status('twitchTitle', '\nChess'), status('twitchTitle', 'Hello\nPoker'), status('twitchTitle')], ['on', 'on', 'off', 'off']);
  const widget = (param, state = live) => twitchWidget({ type: 'twitchViewers', param }, state, 66_000);
  assert.deepEqual([widget('Widzowie').value, widget('Czas transmisji').value, widget('Obserwujący').value], ['128', '01:05', '9']);
  assert.deepEqual(widget('Widzowie', { ...live, live: null }), { label: 'Widzowie', value: '–', detail: 'Offline' });
  // Before the first answer it does not say that the stream is over.
  assert.equal(widget('Widzowie', { ...live, live: null, known: false }).detail, undefined);
  assert.equal(widget('Widzowie', NO_TWITCH), undefined);
  assert.deepEqual([countsLive({ type: 'twitchViewers', param: 'Czas transmisji' }, live), countsLive({ type: 'twitchViewers' }, live)], [true, false]);
  assert.equal(twitchProblem({ type: 'twitchClip' }, live), null);
  assert.notEqual(twitchProblem({ type: 'twitchClip' }, NO_TWITCH), twitchProblem({ type: 'twitchClip' }, { ...NO_TWITCH, phase: 'refused' }));
});

const labs = { ...NO_STREAMLABS, phase: 'connected', scene: 'Game', scenes: [{ name: 'Game', sources: [{ name: 'Cam', visible: false }] }], inputs: [{ name: 'Mic', muted: true, level: 40 }], record: { active: true, since: 1000 }, stream: { active: false, since: 0 }, replay: false, studio: false };

test('Streamlabs shows the same as OBS', () => {
  const status = (type, param, state = labs) => streamlabsStatus({ type, param }, state);
  // Functions of OBS itself stay with OBS.
  assert.equal(status('record'), undefined);
  assert.equal(status('streamlabsRecord', undefined, NO_STREAMLABS), 'missing');
  assert.deepEqual([status('streamlabsRecord'), status('streamlabsStream'), status('streamlabsScene', 'Game'), status('streamlabsSource', 'Game\nCam'), status('streamlabsMute', 'Mic'), status('streamlabsScene', 'Gone'), status('streamlabsReplaySave')], ['on', 'off', 'on', 'off', 'on', 'missing', 'missing']);
  assert.equal(streamlabsWidget({ type: 'streamlabsRecord' }, labs, 66_000).value, '01:05');
  assert.equal(countsStreamlabsTime({ type: 'streamlabsRecord' }, labs), true);
  // Without the time only the state is shown.
  const unknown = { ...labs, record: { active: true, since: 0 } };
  assert.equal(streamlabsWidget({ type: 'streamlabsRecord' }, unknown, 66_000), undefined);
  assert.equal(countsStreamlabsTime({ type: 'streamlabsRecord' }, unknown), false);
  assert.deepEqual([streamlabsWorks(labs), streamlabsWorks(NO_STREAMLABS)], [true, false]);
  assert.match(streamlabsProblem({ type: 'streamlabsScene', param: 'Gone' }, labs), /Gone/);
  assert.equal(streamlabsProblem({ type: 'streamlabsScene', param: 'Game' }, labs), null);
  assert.equal(streamlabsProblem({ type: 'record' }, NO_STREAMLABS), null);
});

test('names and settings of the new functions', () => {
  assert.equal(defaultCaption({ type: 'streamlabsScene', param: 'Game' }, {}), 'Game');
  assert.equal(defaultCaption({ type: 'streamlabsSource', param: 'Game\nCam' }, {}), 'Cam');
  assert.equal(defaultCaption({ type: 'twitchMode', param: 'Powolny czat\nWłącz\n30' }, {}), 'Powolny');
  assert.equal(defaultCaption({ type: 'camera', param: 'Ostrość\nCam' }, {}), 'Ostrość');
  assert.equal(defaultCaption({ type: 'cameraSet', param: 'Cam\n100' }, {}), 'Kamera');
  const text = JSON.stringify({ twitch: { clientId: 7 }, streamlabs: { enabled: 'yes' } });
  globalThis.localStorage = { getItem: (key) => key.includes('settings') ? text : null, setItem() {}, removeItem() {} };
  const settings = loadSettings();
  assert.deepEqual([settings.twitch, settings.streamlabs], [{ clientId: '' }, { enabled: false }]);
});
