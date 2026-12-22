import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dialAction, dialFunctions, menuSlots, moveSlot, nextSlot, setDialMenu } from '../src/dialMenu.ts';
import { newFolder, pruneFolders, removePage } from '../src/keyPages.ts';
import { newProfile } from '../src/storage.ts';

const volume = { type: 'volume', param: 'Cały system' };
const play = { type: 'play' };
const zoom = { type: 'zoom' };
const withDial = (dial, more = {}) => ({ ...newProfile('a', 'A'), bindings: { dial }, ...more });

test('functions are ordered by number, also above nine', () => {
  assert.deepEqual(menuSlots({ 'menu-10': play, 'menu-2': zoom, turn: volume }), ['menu-2', 'menu-10']);
  assert.equal(nextSlot({ 'menu-10': play, 'menu-2': zoom }), 'menu-11');
  assert.equal(nextSlot({}), 'menu-1');
});

test('the first list takes over what the dial did, and going back loses nothing', () => {
  const start = withDial({ turn: volume, press: play });
  const list = setDialMenu(start, true);
  assert.deepEqual(dialFunctions(list), [volume, play]);
  const back = setDialMenu(list, false);
  assert.deepEqual(dialFunctions(back), []);
  assert.deepEqual(dialAction(back, { index: 1, active: false }), volume);
  assert.deepEqual(setDialMenu(back, true), list);
});

test('the dial shows the chosen function', () => {
  const profile = withDial({ 'menu-1': volume, 'menu-2': zoom }, { dialMenu: true });
  assert.deepEqual(dialAction(profile, { index: 1, active: false }), zoom);
  assert.deepEqual(dialAction(profile, { index: 9, active: false }), zoom);
  assert.equal(dialAction(withDial({}, { dialMenu: true }), { index: 0, active: false }), undefined);
});

test('functions change places', () => {
  const dial = { 'menu-1': volume, 'menu-4': zoom, 'menu-5': play };
  const start = withDial(dial);
  const { profile: { bindings }, slot } = moveSlot(start, 'menu-4', -1);
  assert.equal(slot, 'menu-1');
  assert.deepEqual(menuSlots(bindings.dial).map((item) => bindings.dial[item]), [zoom, volume, play]);
  assert.deepEqual(moveSlot(start, 'menu-1', -1), { profile: start, slot: 'menu-1' });
});

test('a folder opened from the list of the dial is kept, and leaves the list with the folder', () => {
  const profile = withDial({ 'menu-1': { type: 'keyFolder', param: 'f' }, 'menu-2': zoom }, { dialMenu: true, pages: [newFolder('f', 'F', 'root')] });
  assert.equal(pruneFolders(profile).pages.length, 1);
  assert.deepEqual(dialFunctions(removePage(profile, 'f')), [zoom]);
});
