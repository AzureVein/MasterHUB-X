import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setLanguage } from '../src/i18n.ts';
import { faceOf } from '../src/looks.ts';
import { withPlaylists } from '../src/musicSet.ts';
import { movedTo, playlistFace } from '../src/playlistPicker.ts';
import { hiddenDetails } from '../src/songTile.ts';
import { spotifyStatus } from '../src/spotify.ts';
import { animationsOf, backupText, newProfile, readBackup } from '../src/storage.ts';

setLanguage('pl');
const STATE = { index: 0, active: false };
const names = () => undefined;
const song = { title: 'Tytuł', artist: 'Wykonawca', playing: true, time: [83, 225], cover: 1, shuffle: false, repeat: 'off', spotify: true, liked: true };
const empty = () => ({ ...newProfile('p', 'P'), bindings: {}, looks: {} });
const lists = (count) => Array.from({ length: count }, (_, index) => ({ id: `id${index}`, name: `Lista ${index}`, cover: null }));
const dial = (look) => faceOf({ ...empty(), looks: { dial: { show: { type: 'song' }, ...look } } }, 'dial', STATE, names, { song });

test('every part of the song on the dial can be left out', () => {
  const shown = (hide) => { const { title, artist, time, fraction, liked } = dial({ song: { hide } }).song; return [title, artist, time, fraction !== undefined, liked]; };
  assert.deepEqual(shown([]), ['Tytuł', 'Wykonawca', '1:23 / 3:45', true, true]);
  assert.deepEqual(shown(['title']), ['', 'Wykonawca', '1:23 / 3:45', true, true]);
  assert.deepEqual(shown(['title', 'artist', 'time', 'bar', 'like']), ['', '', undefined, false, undefined]);
  // The next track has to be drawn also when its title is not shown.
  assert.equal(dial({ song: { hide: ['title', 'artist'] } }).song.track, 'Tytuł\nWykonawca');
});

test('a caption that was turned off before still hides the texts', () => {
  assert.deepEqual([hiddenDetails({}), hiddenDetails({ place: 'none' }), hiddenDetails({ place: 'none', song: { hide: [] } })], [[], ['title', 'artist', 'time'], []]);
});

test('the visibility of the cover and of the information is kept', () => {
  const kept = (look) => readBackup(backupText({ profiles: [{ ...empty(), looks: { dial: { show: { type: 'song' }, ...look } } }], activeId: 'p', macros: [], rules: [] })).profiles[0].looks.dial;
  const face = dial({ seen: 80, song: { info: 50 } });
  assert.deepEqual([face.seen, face.song.info], [80, 50]);
  assert.deepEqual(kept({ seen: 80, song: { info: 5, hide: ['time', 'x'] } }), { show: { type: 'song' }, seen: 80, song: { hide: ['time'], info: 20 } });
});

test('a key with a playlist shows its cover', () => {
  const face = (look, live) => faceOf({ ...empty(), bindings: { 'button-1': { press: { type: 'spotifyPlay', param: 'id1', name: 'Praca' } } }, looks: { 'button-1': look } }, 'button-1', STATE, names, live);
  const covered = face({}, { cover: 'data:image/jpeg;base64,a' });
  assert.deepEqual([covered.image, covered.action, covered.title], ['data:image/jpeg;base64,a', undefined, 'Praca']);
  assert.equal(face({ image: 'data:image/png;base64,b' }, { cover: 'data:image/jpeg;base64,a' }).image, 'data:image/png;base64,b');
  assert.ok(face({}, {}).action);
  const state = { phase: 'connected', liked: null, playlist: 'id1' };
  assert.deepEqual([spotifyStatus({ type: 'spotifyPlay', param: 'id1' }, state), spotifyStatus({ type: 'spotifyPlay', param: 'id2' }, state)], ['on', 'off']);
});

test('playlists fill folders one after another', () => {
  const { profile, pageId } = withPlaylists(empty(), 'p', 'n', lists(30));
  const played = profile.pages.map(({ bindings }) => Object.values(bindings).filter(({ press }) => press?.type === 'spotifyPlay').map(({ press }) => press.param));
  assert.equal(pageId, 'n');
  assert.deepEqual(played.flat().sort(), lists(30).map(({ id }) => id).sort());
  assert.ok(played.length > 1 && played.every((page) => page.length > 0 && page.length <= 14));
  assert.ok(Object.values(profile.bindings).some(({ press }) => press?.type === 'keyFolder' && press.param === 'n'));
  assert.equal(withPlaylists(empty(), 'p', 'n', lists(14)).profile.pages.length, 1);
});

test('the dial goes round the playlists', () => {
  const by = (index, steps) => movedTo(index, 5, { by: steps, to: null });
  assert.deepEqual([by(4, 1), by(0, -1), by(1, -7), movedTo(0, 5, { by: null, to: 100 }), movedTo(3, 0, { by: 1, to: null })], [0, 4, 4, 4, 0]);
  const face = playlistFace(lists(3), 1, { playing: 'id1', turn: 0 });
  assert.deepEqual([face.moment.title, face.moment.detail, face.moment.press], ['Lista 1', '2 / 3 · gra teraz', 'odtwórz']);
  assert.deepEqual([playlistFace(undefined, 0, { turn: 0 }), playlistFace([], 0, { turn: 0 }), playlistFace(undefined, 0, { turn: 0, failed: true })].map(({ moment }) => moment.title), ['Wczytuję…', 'Brak playlist', 'Brak odpowiedzi']);
});

test('the dial has a picture of its own while nothing plays', () => {
  const PICTURE = 'data:image/jpeg;base64,AA==';
  const idle = { image: PICTURE, animation: 'a'.repeat(16), placing: { ratio: 2 } };
  const face = (look, playing, bindings = {}) => faceOf({ ...empty(), bindings, looks: { dial: { show: { type: 'song' }, ...look } } }, 'dial', STATE, names, { song: playing });
  const quiet = face({ idle });
  assert.deepEqual([quiet.image, quiet.animation, quiet.placing, quiet.title, quiet.song], [PICTURE, idle.animation, idle.placing, undefined, undefined]);
  // It also covers the function of the dial, as every picture does.
  assert.equal(face({ idle }, undefined, { dial: { press: { type: 'mute' } } }).action, undefined);
  const plays = face({ idle }, { ...song, picture: 'cover' });
  assert.deepEqual([plays.image, plays.animation, plays.song.title], ['cover', undefined, 'Tytuł']);
  assert.equal(face({}).title, 'Nic nie gra');
  // Only the dial that shows the song has it.
  assert.notEqual(face({ idle, show: { type: 'clock' } }).image, PICTURE);
});

test('the picture for the time without music survives saving', () => {
  const idle = { image: 'data:image/jpeg;base64,AA==', animation: 'a'.repeat(16), placing: { ratio: 2 }, smooth: true };
  const profile = (value) => ({ ...empty(), looks: { dial: { show: { type: 'song' }, idle: value } } });
  const stored = (value) => readBackup(backupText({ profiles: [profile(value)], activeId: 'p', macros: [], rules: [], themes: [] })).profiles[0];
  assert.deepEqual(stored(idle).looks.dial.idle, idle);
  assert.deepEqual(animationsOf([stored(idle)], []), [idle.animation]);
  assert.equal(stored({ image: 'https://example.com/a.png' }).looks.dial.idle, undefined);
});
