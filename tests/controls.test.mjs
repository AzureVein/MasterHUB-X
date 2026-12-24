import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSwap, clearControl, copyPage, isEmptyControl, pasteControl, pasteLook, swapControls } from '../src/controls.ts';
import { newProfile } from '../src/storage.ts';

const ids = () => { let last = 0; return () => `new-${++last}`; };
const profile = (id, extra) => ({ ...newProfile(id, id), bindings: {}, looks: {}, pages: [], ...extra });
const play = { type: 'play' };
const source = profile('a', {
  bindings: { 'button-1': { press: { type: 'keyFolder', param: 'f' }, hold: { type: 'mute' } }, 'button-2': { press: play }, 'button-3': { press: { type: 'page', param: 'p' }, double: { type: 'page', param: 'next' } }, 'button-4': { press: { type: 'timer', param: '5' } }, 'knob-1': { turn: { type: 'volume' }, press: play } },
  looks: { 'button-2': { label: 'Graj' } },
  pages: [{ id: 'f', name: 'Folder', parent: 'root', bindings: { 'button-2': { press: { type: 'keyFolder', param: 'g' } } }, looks: { 'button-2': { label: 'W środku' } } }, { id: 'g', name: 'Głębiej', parent: 'f', bindings: { 'button-3': { press: play } }, looks: {} }, { id: 'p', name: 'Strona', bindings: {}, looks: {} }],
});

test('a pasted folder is a separate copy with everything inside', () => {
  const pasted = pasteControl(source, 'button-9', { source, control: 'button-1' }, 'root', ids());
  assert.deepEqual(pasted.bindings['button-9'], { press: { type: 'keyFolder', param: 'new-1' }, hold: { type: 'mute' } });
  const added = pasted.pages.slice(source.pages.length);
  assert.deepEqual(added.map(({ id, parent }) => [id, parent]), [['new-1', 'root'], ['new-2', 'new-1']]);
  assert.equal(added[0].bindings['button-2'].press.param, 'new-2');
  assert.equal(added[0].looks['button-2'].label, 'W środku');
  assert.deepEqual(source.pages[0].bindings['button-2'].press.param, 'g');
});

test('a page that the other profile does not have is left out', () => {
  assert.deepEqual(pasteControl(profile('b'), 'button-1', { source, control: 'button-3' }, 'root', ids()).bindings['button-1'], { double: { type: 'page', param: 'next' } });
  assert.deepEqual(pasteControl(source, 'button-9', { source, control: 'button-3' }, 'root', ids()).bindings['button-9'], source.bindings['button-3']);
});

test('pasting replaces only what the source could have', () => {
  const next = pasteControl(source, 'knob-1', { source, control: 'button-2' }, 'root', ids());
  assert.deepEqual(next.bindings['knob-1'], { turn: { type: 'volume' }, press: play });
  assert.equal('knob-1' in next.looks, false);
  // Timers need a screen, and a fader cannot be pressed.
  assert.equal(pasteControl(source, 'knob-1', { source, control: 'button-4' }, 'root', ids()), null);
  assert.equal(pasteControl(source, 'fader-1', { source, control: 'button-2' }, 'root', ids()), null);
  assert.deepEqual(pasteControl(source, 'button-2', { source, control: 'button-4' }, 'root', ids()).looks, {});
});

test('a key becomes one more function of the dial', () => {
  const dial = profile('d', { dialMenu: true, bindings: { dial: { 'menu-1': { type: 'volume' } } } });
  const next = pasteControl(dial, 'dial', { source, control: 'button-2' }, 'root', ids());
  assert.deepEqual(next.bindings.dial, { 'menu-1': { type: 'volume' }, 'menu-2': play });
  assert.deepEqual(next.looks, { 'dial:menu-2': { label: 'Graj' } });
  const copy = pasteControl(profile('e'), 'dial', { source: next, control: 'dial' }, 'root', ids());
  assert.deepEqual([copy.dialMenu, copy.bindings.dial, copy.looks], [true, next.bindings.dial, next.looks]);
});

test('only the look can be pasted', () => {
  assert.deepEqual(pasteLook(source, 'button-1', { source, control: 'button-2' }).looks['button-1'], { label: 'Graj' });
  assert.deepEqual(pasteLook(source, 'button-2', { source, control: 'button-1' }).looks, {});
  assert.equal(pasteLook(source, 'knob-1', { source, control: 'button-2' }), null);
});

test('controls of one kind change places, and a cleared one is empty', () => {
  const next = swapControls(source, 'button-2', 'button-7');
  assert.equal('button-2' in next.bindings || 'button-2' in next.looks, false);
  assert.deepEqual([next.bindings['button-7'], next.looks['button-7']], [{ press: play }, { label: 'Graj' }]);
  assert.deepEqual([canSwap('button-1', 'button-2'), canSwap('button-1', 'knob-1'), canSwap('knob-1', 'knob-3'), canSwap('dial', 'dial')], [true, false, true, false]);
  assert.equal(isEmptyControl(clearControl(source, 'button-2'), 'button-2'), true);
});

test('a page can be copied to another profile', () => {
  const pages = copyPage(source, 'root', profile('b'), 'Kopia', ids());
  assert.deepEqual(pages.map(({ id, name, parent }) => [id, name, parent]), [['new-1', 'Kopia', undefined], ['new-2', 'Folder', 'new-1'], ['new-3', 'Głębiej', 'new-2']]);
  assert.deepEqual(Object.keys(pages[0].bindings), ['button-1', 'button-2', 'button-3', 'button-4']);
  assert.deepEqual(pages[0].bindings['button-3'], { double: { type: 'page', param: 'next' } });
});
