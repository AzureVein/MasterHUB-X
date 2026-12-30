import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MEDIA, countsAsSong } from '../src/mediaChoice.ts';

const counts = (playing, change = {}) => countsAsSong({ time: [0, 200], ...playing }, { ...DEFAULT_MEDIA, ...change });

test('only music counts until the user wants more', () => {
  assert.deepEqual(['music', 'youtube', 'twitch', 'social', null].map((site) => counts({ source: 'browser', site })), [true, false, false, false, false]);
  assert.deepEqual([counts({ source: 'music', time: [0, 5] }), counts({ source: 'other', player: 'vlc.exe' }), counts({})], [true, false, true]);
});

test('chosen pages and programs count, and short recordings do not', () => {
  const pages = { ...DEFAULT_MEDIA.pages, youtube: true };
  assert.deepEqual([[0, 200], [0, 12], null].map((time) => counts({ source: 'browser', site: 'youtube', time }, { pages })), [true, false, true]);
  assert.equal(counts({ source: 'other', player: 'VLC.exe', time: [0, 5] }, { programs: ['vlc.exe'] }), true);
  assert.equal(counts({ source: 'other', player: 'game' }, { others: true }), true);
});
