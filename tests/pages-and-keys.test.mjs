import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipParam, clipParts } from '../src/clipSave.ts';
import { clearControl, isEmptyControl, pasteControl, swapControls } from '../src/controls.ts';
import { keepOn, keptAction, withKeeping } from '../src/keepPlace.ts';
import { ROOT_PAGE, movePage, newFolder, newPage, storePage, targetPage, viewPage } from '../src/keyPages.ts';
import { gestureFor } from '../src/model.ts';
import { STEP_ACTIONS } from '../src/macros.ts';
import { changeBack, sideTime, turnedOver } from '../src/sides.ts';
import { newProfile } from '../src/storage.ts';

const base = () => ({ ...newProfile('p', 'Test'), bindings: {}, looks: {}, pages: [newPage('a', 'A'), newFolder('f', 'F', ROOT_PAGE), newPage('b', 'B'), newPage('c', 'C')] });
const order = (profile) => profile.pages.map(({ id }) => id).join('');

test('a fader has a place for every page, and turning goes around', () => {
  const profile = base();
  assert.deepEqual([0, 24, 25, 50, 75, 100].map((level) => targetPage(profile, 'a', `at-${level}`)), [ROOT_PAGE, ROOT_PAGE, 'a', 'b', 'c', 'c']);
  assert.deepEqual([targetPage(profile, ROOT_PAGE, 'previous'), targetPage(profile, 'c', 'next')], ['c', ROOT_PAGE]);
});

test('pages change their order, folders and the first page do not', () => {
  const profile = base();
  assert.equal(order(movePage(profile, 'c', 'a')), 'cafb');
  assert.equal(order(movePage(profile, 'a')), 'fbca');
  for (const [id, before] of [['f', 'a'], [ROOT_PAGE, 'b'], ['a', 'a'], ['c', undefined]]) assert.equal(movePage(profile, id, before), profile);
});

test('the other side of a key has a look of its own', () => {
  const side = { press: { type: 'copy' }, double: { type: 'otherSide', param: '5 s' } };
  const profile = { ...base(), bindings: { 'button-1': side, 'button-2': { press: { type: 'copy' } } }, looks: { 'button-1': { label: 'Front' }, 'button-2': { label: 'Two' } } };
  const label = (text) => (current) => ({ ...current, looks: { ...current.looks, 'button-1': { ...current.looks['button-1'], label: text } } });
  const changed = changeBack(profile, 'button-1', label('Back'));
  assert.deepEqual(changed.looks, { ...profile.looks, 'button-1:back': { label: 'Back' } });
  assert.equal(turnedOver(changed, ['button-1']).looks['button-1'].label, 'Back');
  // An empty other side shows only the function, and a key without this function has no other side.
  assert.equal(turnedOver(profile, ['button-1']).looks['button-1'], undefined);
  assert.equal(turnedOver(profile, ['button-2']), profile);
  assert.equal(changeBack(changed, 'button-1', (current) => ({ ...current, looks: { ...current.looks, 'button-1': {} } })).looks['button-1:back'], undefined);
  // It goes everywhere with its key.
  assert.equal(swapControls(changed, 'button-1', 'button-3').looks['button-3:back'].label, 'Back');
  assert.equal(pasteControl(changed, 'button-4', { source: changed, control: 'button-1' }, ROOT_PAGE, () => 'x').looks['button-4:back'].label, 'Back');
  assert.deepEqual(Object.keys(clearControl(changed, 'button-1').looks), ['button-2']);
  const onPage = storePage(base(), 'a', { ...viewPage(base(), 'a'), bindings: changed.bindings, looks: changed.looks });
  assert.equal(viewPage(onPage, 'a').looks['button-1:back'].label, 'Back');
  assert.deepEqual([sideTime('15 s'), sideTime(undefined), sideTime('Do następnego razu')], [15_000, 5000, Infinity]);
  assert.deepEqual(['button-1', 'knob-1', 'dial'].map((control) => gestureFor(control, 'otherSide')), ['press', undefined, undefined]);
  assert.deepEqual([STEP_ACTIONS.includes('otherSide'), STEP_ACTIONS.includes('pageTurn'), STEP_ACTIONS.includes('clipSave')], [false, false, true]);
});

test('an empty key keeps the place in front', () => {
  const page = keptAction({ kind: 'page', address: 'https://example.com/a', title: 'Map' });
  assert.deepEqual(page, { type: 'web', param: 'https://example.com/a', name: 'Map', running: true });
  assert.deepEqual(keptAction({ kind: 'folder', path: 'D:\\Photos\\2026' }), { type: 'folder', param: 'D:\\Photos\\2026', name: '2026' });
  assert.equal(keptAction({ kind: 'folder', path: 'D:\\' }).name, 'D:');
  const profile = { ...base(), bindings: { 'button-1': { press: { type: 'copy' } } }, looks: { 'button-2': { label: 'Two' } } };
  const keys = ['button-1', 'button-2', 'button-3'];
  assert.deepEqual(withKeeping(profile, keys).bindings, { ...profile.bindings, 'button-3': { hold: { type: 'keepPlace' } } });
  assert.equal(keepOn(profile, ROOT_PAGE, 'button-1', page), null);
  assert.equal(keepOn(profile, ROOT_PAGE, 'button-2', page), null);
  assert.deepEqual(keepOn(profile, ROOT_PAGE, 'button-3', page).bindings['button-3'], { press: page });
  const onPage = keepOn(profile, 'b', 'button-3', page);
  assert.deepEqual([onPage.bindings, onPage.pages[2].bindings['button-3']], [profile.bindings, { press: page }]);
  assert.ok(isEmptyControl({ ...profile, looks: { 'button-3:back': { label: 'Old' } } }, 'button-3'));
});

test('a clip has the settings of its program', () => {
  assert.deepEqual(clipParts('Medal\nCtrl + F9\nD:\\Clips'), { recorder: 'Medal', keys: 'Ctrl + F9', folder: 'D:\\Clips', opens: false });
  assert.deepEqual(clipParts('?'), { recorder: 'NVIDIA', keys: '', folder: '', opens: false });
  assert.equal(clipParam({ recorder: 'Medal', keys: '', folder: '' }), 'Medal');
  assert.equal(clipParam({ recorder: 'Medal', keys: '', folder: 'D:\\Clips' }), 'Medal\n\nD:\\Clips');
});
