import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderByUse } from '../src/integrations.ts';
import { ACTION_TYPES, CATEGORIES, TURN_CATEGORY, inLibrary } from '../src/model.ts';

test('integrations used recently come first, and the others by name', () => {
  const items = [{ id: 'twitch', name: 'Twitch' }, { id: 'obs', name: 'OBS Studio' }, { id: 'home', name: 'Home Assistant' }];
  assert.deepEqual(orderByUse(items, []), ['home', 'obs', 'twitch']);
  assert.deepEqual(orderByUse(items, ['twitch', 'gone', 'obs']), ['twitch', 'obs', 'home']);
});

test('actions of an integration are only on its own list', () => {
  const list = (name) => ACTION_TYPES.filter((type) => inLibrary(type, name));
  assert.deepEqual(list('obs'), ['record', 'recordPause', 'stream', 'virtualCamera', 'replayBuffer', 'replaySave', 'scene', 'sourceVisibility', 'obsMute', 'obsVolume']);
  const others = [TURN_CATEGORY, ...CATEGORIES.slice(1)].flatMap(list);
  assert.deepEqual(others.sort(), list(CATEGORIES[0]).sort());
  assert.deepEqual(list('home'), ['haSwitch', 'haRun', 'haShow', 'haService', 'haLevel']);
  assert.deepEqual(list('spotify'), ['spotifyLike', 'spotifyAdd', 'spotifyRemove', 'spotifyPlay']);
  assert.equal(others.length + ['obs', 'home', 'spotify'].flatMap(list).length, ACTION_TYPES.length);
});
