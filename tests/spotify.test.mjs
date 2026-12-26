import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABOUT, aboutAction } from '../src/actionHelp.ts';
import { setLanguage } from '../src/i18n.ts';
import { ACTION_TYPES } from '../src/model.ts';
import { playlistId, spotifyProblem, spotifyStatus } from '../src/spotify.ts';

setLanguage('pl');

test('a playlist may be given as a link', () => {
  for (const text of ['37i9dQ', 'spotify:playlist:37i9dQ', ' https://open.spotify.com/playlist/37i9dQ?si=1 ', 'https://open.spotify.com/intl-pl/playlist/37i9dQ']) assert.equal(playlistId(text), '37i9dQ');
  for (const text of ['', undefined, 'https://open.spotify.com/track/1', 'a b']) assert.equal(playlistId(text), '');
});

test('only the like shows a state', () => {
  const state = { phase: 'connected', liked: true };
  assert.deepEqual(['spotifyLike', 'spotifyAdd', 'play'].map((type) => spotifyStatus({ type }, state)), ['on', 'off', undefined]);
  assert.equal(spotifyStatus({ type: 'spotifyLike' }, { ...state, liked: null }), 'off');
  assert.equal(spotifyStatus({ type: 'spotifyLike' }, { ...state, phase: 'refused' }), 'missing');
  assert.equal(spotifyProblem({ type: 'spotifyLike' }, state), null);
  assert.match(spotifyProblem({ type: 'spotifyAdd' }, { phase: 'off', liked: null }), /połącz Spotify/);
});

test('every action has a short description', () => {
  for (const type of ACTION_TYPES) {
    assert.ok(ABOUT[type]?.endsWith('.'), type);
    assert.ok(ABOUT[type].length <= 180, `${type}: ${ABOUT[type].length}`);
  }
  setLanguage('en');
  assert.match(aboutAction('away'), /^[\x20-\x7e]+$/);
  setLanguage('pl');
});
