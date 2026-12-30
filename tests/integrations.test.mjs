import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderByUse } from '../src/integrations.ts';
import { typesKeys } from '../src/rules.ts';
import { ACTION_TYPES, CATEGORIES, inLibrary, keyColor } from '../src/model.ts';

test('integrations used recently come first, and the others by name', () => {
  const items = [{ id: 'twitch', name: 'Twitch' }, { id: 'obs', name: 'OBS Studio' }, { id: 'home', name: 'Home Assistant' }];
  assert.deepEqual(orderByUse(items, []), ['home', 'obs', 'twitch']);
  assert.deepEqual(orderByUse(items, ['twitch', 'gone', 'obs']), ['twitch', 'obs', 'home']);
});

test('actions of an integration are only on its own list', () => {
  const list = (name) => ACTION_TYPES.filter((type) => inLibrary(type, name));
  assert.deepEqual(list('obs'), ['record', 'recordPause', 'stream', 'virtualCamera', 'replayBuffer', 'replaySave', 'scene', 'sourceVisibility', 'obsMute', 'obsStudio', 'obsPreview', 'obsTransition', 'obsFilter', 'obsMedia', 'obsText', 'obsRefresh', 'obsCollection', 'obsProfile', 'obsScreenshot', 'obsSplit', 'obsChapter', 'obsHotkey', 'obsProjector', 'obsStats', 'obsScenes', 'obsVolume']);
  const others = CATEGORIES.slice(1).flatMap(list);
  assert.deepEqual(others.sort(), list(CATEGORIES[0]).sort());
  assert.deepEqual(list('home'), ['haSwitch', 'haRun', 'haShow', 'haService', 'haLevel']);
  assert.deepEqual(list('claude'), ['claudeSession', 'claudeAnswer', 'claudePrompt', 'claudePick', 'claudeStop', 'claudeNew', 'claudeLimit', 'assistant', 'claudeBrowse', 'assistantPick']);
  // Those that also work without the connection are on both lists.
  assert.deepEqual(list('spotify').sort(), ['next', 'play', 'previous', 'repeat', 'seek', 'shuffle', 'song', 'spotifyAdd', 'spotifyBrowse', 'spotifyDevice', 'spotifyLike', 'spotifyPick', 'spotifyPlay', 'spotifyQueue', 'spotifyRemove', 'spotifyVolume']);
  assert.equal(new Set([...others, ...['obs', 'home', 'spotify', 'claude', 'whatsapp', 'twitch', 'streamlabs'].flatMap(list)]).size, ACTION_TYPES.length);
});

test('every category has pressing and turning together, and the colors of icons stay', () => {
  const list = (name) => ACTION_TYPES.filter((type) => inLibrary(type, name));
  assert.deepEqual(CATEGORIES.map((name) => list(name).length), [86, 7, 19, 12, 10, 11, 9, 7, 11]);
  assert.deepEqual(list('Komputer').sort(), ['away', 'brightness', 'lock', 'monitorInput', 'shutdown', 'sleep', 'turnInput']);
  const color = (type) => keyColor({ type }, { filled: true });
  assert.deepEqual(['keys', 'crank', 'windows', 'weather'].map(color), Array(4).fill('#5fb4ff'));
  assert.deepEqual(['undo', 'zoomIn', 'play', 'mute', 'volume', 'scroll'].map(color), ['#f5b556', '#f5b556', '#b48cff', '#b48cff', '#5fc78e', '#5fc78e']);
  assert.deepEqual(['keys', 'text', 'paste', 'clips', 'crank', 'scroll', 'app'].map(typesKeys), [true, true, true, false, false, false, false]);
});
