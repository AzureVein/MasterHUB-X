import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newFolder, targetPage, viewPage } from '../src/keyPages.ts';
import { faceOf } from '../src/looks.ts';
import { withMusicSet } from '../src/musicSet.ts';
import { deviceParam, isDevice, spotifyStatus, spotifyTexts } from '../src/spotify.ts';
import { playerStatus, repeatCaption, songPart, songPlace, tileOf } from '../src/songTile.ts';
import { newProfile } from '../src/storage.ts';
import { volumeFace } from '../src/volumeNotice.ts';
import { setLanguage } from '../src/i18n.ts';

setLanguage('pl');
const STATE = { index: 0, active: false };
const names = () => undefined;
const song = { title: 'Tytuł', artist: 'Wykonawca', playing: true, time: [83, 225], cover: 1, shuffle: false, repeat: 'off', spotify: true };
const empty = () => ({ ...newProfile('p', 'P'), bindings: {}, looks: {} });
const types = (bindings) => Object.fromEntries(Object.entries(bindings).map(([key, { press }]) => [key, press?.type]));

test('the dial shows both times and whether the song is liked', () => {
  const profile = { ...empty(), looks: { dial: { show: { type: 'song' } } } };
  const face = (more) => faceOf(profile, 'dial', STATE, names, { song: { ...song, ...more } }).song;
  assert.deepEqual([face({}).time, face({}).liked, face({ liked: true }).liked, face({ liked: false }).liked], ['1:23 / 3:45', undefined, true, false]);
  assert.equal(face({ time: null }).time, undefined);
  // A key has no room for the times, and a heart appears only on a liked track.
  const key = (liked) => faceOf({ ...empty(), looks: { 'button-1': { show: { type: 'song' } } } }, 'button-1', STATE, names, { song: { ...song, liked } }).song;
  assert.deepEqual([key(true).liked, key(false).liked, key(true).time], [true, undefined, undefined]);
});

test('on a tile the heart is in the corner of the cover', () => {
  const marked = (cols, rows) => Array.from({ length: cols * rows }, (_, index) => ({ col: index % cols, row: Math.floor(index / cols) }))
    .filter((place) => songPart({ anchor: 'button-1', cols, rows, left: 0, top: 0, ...place }, { ...song, liked: true }, true).liked).map(({ col, row }) => [col, row]);
  assert.deepEqual([marked(3, 2), marked(3, 1), marked(2, 3), marked(3, 3)], [[[1, 0]], [[0, 0]], [[1, 0]], [[2, 0]]]);
});

test('keys show how the player is set', () => {
  assert.deepEqual([playerStatus({ type: 'shuffle' }, { ...song, shuffle: true }), playerStatus({ type: 'shuffle' }), playerStatus({ type: 'repeat' }, { ...song, repeat: 'track' }), playerStatus({ type: 'play' }, song)], ['on', 'off', 'on', undefined]);
  assert.deepEqual(['off', 'list', 'track'].map((repeat) => repeatCaption({ type: 'repeat' }, { ...song, repeat })), [undefined, 'Cała lista', '1 utwór']);
});

test('the queue and the devices of Spotify are shown by name', () => {
  const device = { id: 'd1', name: 'Salon', volume: 40 };
  const state = { phase: 'connected', liked: null, device, upcoming: { title: 'Dalej', artist: 'A' } };
  assert.deepEqual(spotifyTexts({ type: 'spotifyQueue' }, state), { caption: 'Dalej', note: 'A' });
  assert.deepEqual(spotifyTexts({ type: 'spotifyDevice' }, state), { caption: 'Salon' });
  const chosen = { type: 'spotifyDevice', param: deviceParam(device), name: 'Salon' };
  assert.deepEqual([spotifyStatus(chosen, state), spotifyStatus({ type: 'spotifyDevice' }, state), spotifyStatus(chosen, { ...state, device: null })], ['on', 'off', 'off']);
  assert.ok(isDevice(chosen, { ...device, id: 'inny' }), 'Spotify may change the id');
  const profile = { ...empty(), bindings: { 'button-1': { press: { type: 'spotifyQueue' } }, dial: { press: { type: 'spotifyQueue' } } } };
  const live = spotifyTexts({ type: 'spotifyQueue' }, state);
  assert.equal(faceOf(profile, 'button-1', STATE, names, live).title, 'Dalej\nA');
  const dial = faceOf(profile, 'dial', STATE, names, live);
  assert.deepEqual([dial.title, dial.subtitle], ['Dalej', 'A']);
});

test('a level has the look chosen for the notifications', () => {
  const profile = { ...empty(), bindings: { 'fader-1': { turn: { type: 'appVolume', param: 'Spotify.exe' } }, 'knob-1': { turn: { type: 'seek', param: '5 s' } } } };
  assert.equal(volumeFace(profile, 'fader-1', names, 40).widget.value, '40');
  const { moment, widget } = volumeFace(profile, 'fader-1', names, 40, 'neon');
  assert.deepEqual([widget, moment.kind, moment.style, moment.title, moment.detail, moment.ring, moment.countdown], [undefined, 'level', 'neon', '40%', 'Spotify', 0.4, undefined]);
  assert.equal(volumeFace(profile, 'knob-1', names, undefined, 'fill', songPlace(song)).moment.title, '1:23 / 3:45');
  assert.equal(volumeFace(profile, 'knob-1', names), undefined, 'nothing plays');
});

test('the music set takes only free keys', () => {
  const { profile, pageId } = withMusicSet(empty(), 'root', 'm');
  assert.equal(pageId, 'root');
  assert.deepEqual(types(profile.bindings), { 'button-1': 'song', 'button-11': 'previous', 'button-12': 'play', 'button-13': 'next' });
  assert.equal(Array.from({ length: 15 }, (_, index) => tileOf(profile, `button-${index + 1}`)).filter(Boolean).length, 6);
  // The next free place is two columns further.
  const busy = { ...empty(), bindings: { 'button-1': { press: { type: 'copy' } }, 'button-7': { press: { type: 'copy' } } } };
  assert.deepEqual(types(withMusicSet(busy, 'root', 'm').profile.bindings), { 'button-1': 'copy', 'button-7': 'copy', 'button-3': 'song', 'button-13': 'previous', 'button-14': 'play', 'button-15': 'next' });
  const upright = withMusicSet({ ...empty(), orientation: 'portrait' }, 'root', 'm').profile;
  assert.equal(Object.keys(upright.bindings).length, 4);
});

test('without room the music set gets a folder, or a page when every key is taken', () => {
  const taken = (count) => ({ ...empty(), bindings: Object.fromEntries(Array.from({ length: count }, (_, index) => [`button-${index + 1}`, { press: { type: 'copy' } }])) });
  const folder = withMusicSet(taken(13), 'root', 'm');
  assert.deepEqual([folder.pageId, folder.profile.bindings['button-14'].press], ['m', { type: 'keyFolder', param: 'm' }]);
  const view = viewPage(folder.profile, 'm');
  assert.deepEqual(types(view.bindings), { 'button-1': 'page', 'button-2': 'song', 'button-12': 'previous', 'button-13': 'play', 'button-14': 'next' });
  const page = withMusicSet(taken(15), 'root', 'm');
  assert.equal(Object.keys(page.profile.bindings).length, 15);
  assert.equal(targetPage(page.profile, 'root', 'next'), 'm');
  // Inside a folder the way back stays free.
  const inside = withMusicSet({ ...empty(), pages: [newFolder('f', 'F', 'root')] }, 'f', 'm');
  assert.deepEqual([inside.pageId, inside.profile.pages[0].bindings['button-2'].press.type, inside.profile.pages[0].bindings['button-1']], ['f', 'song', undefined]);
});
