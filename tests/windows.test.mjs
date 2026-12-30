import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProfile } from '../src/storage.ts';
import { faceOf } from '../src/looks.ts';
import { STEP_ACTIONS, endsRounds } from '../src/macros.ts';
import { defaultCaption, isHeld, paramText, programOf } from '../src/model.ts';
import { keysInOrder, sheetPages, sheetView } from '../src/sheet.ts';
import { startTabPictures, tabPicture, tabPictureCame, tabsListed } from '../src/tabPictures.ts';
import { FULL, OTHERS, PLACES, between, partText, readPart, readSet, sameOrder, setText } from '../src/windows.ts';

const names = () => undefined;
const window = (id, program, title = '') => ({ id: String(id), program, title });

test('the keys are read from the upper left one in every position', () => {
  assert.deepEqual(keysInOrder(0).slice(0, 6), [1, 2, 3, 4, 5, 6].map((key) => `button-${key}`));
  // The same corners as the way back from a folder.
  assert.deepEqual([90, 180, 270].map((turn) => keysInOrder(turn)[0]), ['button-11', 'button-15', 'button-5']);
  assert.deepEqual(keysInOrder(90).slice(0, 4), ['button-11', 'button-6', 'button-1', 'button-12']);
  for (const turn of [0, 90, 180, 270]) assert.equal(new Set(keysInOrder(turn)).size, 15);
});

test('windows take the keys and leave the other controls', () => {
  const profile = { ...newProfile('p', 'P'), bindings: { 'button-1': { press: { type: 'play' } }, dial: { turn: { type: 'volume' } } } };
  const view = sheetView(profile, 'windows', 0, { windows: [window(5, 'obs64.exe', 'OBS'), window(6, 'notepad.exe', 'a.txt'), window(7, 'notepad.exe', 'b.txt')], clips: [], games: [] });
  assert.deepEqual(view.bindings['button-1'], { press: { type: 'page', param: 'parent' } });
  assert.deepEqual(view.bindings.dial, profile.bindings.dial);
  assert.deepEqual(['button-2', 'button-3', 'button-4'].map((key) => defaultCaption(view.bindings[key].press, names)), ['Obs64', 'a.txt', 'b.txt']);
  assert.deepEqual(view.bindings['button-3'].hold, { type: 'peekWindow', param: '#6\nnotepad.exe' });
  assert.equal(programOf(view.bindings['button-3'].press), 'notepad.exe');
  assert.equal(view.bindings['button-5'], undefined);
});

test('more than fourteen things have pages', () => {
  assert.deepEqual([0, 14, 15, 26, 27].map((count) => sheetPages(count)), [1, 1, 2, 2, 3]);
  const windows = Array.from({ length: 20 }, (_, index) => window(index, `p${index}.exe`));
  const pages = [0, 1, 2].map((page) => sheetView(newProfile('p', 'P'), 'windows', page, { windows: windows, clips: [], games: [] }));
  assert.deepEqual(pages.map((view) => Object.values(view.bindings).filter(({ hold }) => hold).length), [13, 7, 13]);
  assert.equal(pages[1].looks['button-15'].label, '2 / 2');
});

test('windows keep their keys while others open and close', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => window(id, 'x.exe'));
  assert.deepEqual(sameOrder([a, b, c], [d, c, a]).map(({ id }) => id), ['a', 'c', 'd']);
});

test('a part of the screen keeps its place', () => {
  assert.deepEqual(readPart('2\n0 100 5000 2500'), { source: '2', area: [0, 100, 5000, 2500], still: 0 });
  assert.deepEqual(readPart('obs64.exe'), { source: 'obs64.exe', area: FULL, still: 0 });
  assert.equal(partText(readPart('2\n0 100 5000 2500')), '2\n0 100 5000 2500');
  assert.deepEqual(between([0.75, 1.2], [0.25, 0.5]), [2500, 5000, 5000, 5000]);
  assert.equal(between([0.5, 0.5], [0.505, 0.9]), null);
  assert.equal(paramText({ type: 'screenPart', param: 'obs64.exe\n0 0 1 1' }, names), 'Obs64');
});

test('a set of windows says which programs it has', () => {
  const param = `${OTHERS[1]}\nC:\\x\\obs64.exe\t1\t0 0 5000 10000\t\nnotepad.exe\t2\t0 0 1 1\tmax`;
  assert.equal(setText(readSet(param)), param);
  assert.equal(readSet('').others, OTHERS[0]);
  assert.equal(paramText({ type: 'windowSet', param }, names), 'Obs64, Notepad');
});

test('a picture of a window has its name, and a part has none', () => {
  const face = (type, param, look = {}) => faceOf({ ...newProfile('p', 'P'), bindings: { 'button-1': { press: { type, param } } }, looks: { 'button-1': look } }, 'button-1', { index: 0, active: false }, names, { cover: 'data:x' });
  assert.deepEqual([face('windowView', 'obs64.exe').image, face('windowView', 'obs64.exe').title], ['data:x', 'Obs64']);
  assert.deepEqual([face('screenPart', '1\n0 0 1 1').title, face('screenPart', '1\n0 0 1 1', { label: 'FPS' }).title], [undefined, 'FPS']);
});

test('every place has its own caption on a key', () => {
  const captions = PLACES.map((param) => defaultCaption({ type: 'placeWindow', param }, names));
  assert.equal(new Set(captions).size, PLACES.length);
  assert.ok(captions.every((caption) => caption.length <= 11));
});

test('what needs the keys or the dial is not a step of a macro', () => {
  assert.deepEqual(['shutdown', 'placeWindow', 'windowSet', 'windowView', 'windows', 'peekWindow', 'screenPart', 'clips', 'crank'].map((type) => STEP_ACTIONS.includes(type)), [true, true, true, true, false, false, false, false, false]);
  assert.ok(endsRounds([{ action: { type: 'shutdown' } }]) && isHeld({ type: 'peekWindow', param: 'a.exe' }));
});

test('the last key of the copied things clears them, beside the way to the next page', () => {
  const clips = (count) => Array.from({ length: count }, (_, index) => ({ kind: 'text', title: String(index), picture: null }));
  const view = (count, page = 0) => sheetView(newProfile('p', 'P'), 'clips', page, { windows: [], clips: clips(count), games: [] });
  const press = (count, key, page) => view(count, page).bindings[`button-${key}`]?.press;
  assert.deepEqual([sheetPages(13, 1), sheetPages(14, 1), sheetPages(24, 1)], [1, 2, 2]);
  assert.deepEqual([press(13, 15).param, press(13, 14).param], ['clear', '12']);
  assert.deepEqual([press(24, 15).param, press(24, 14).param, press(24, 13, 1).param], ['clear', 'next', '23']);
  assert.equal(defaultCaption(press(1, 15), names), 'Wyczyść');
  assert.equal(press(0, 15), undefined);
});

test('a tab is opened by a press and closed by a hold', () => {
  const tabs = [{ id: '#5:1.2', program: 'msedge.exe', title: 'Map', active: true }, { id: '#5:1.3', program: 'msedge.exe', title: '', active: false }];
  const view = sheetView(newProfile('p', 'P'), 'tabs', 0, { windows: [], clips: [], games: [], tabs });
  const { press, hold } = view.bindings['button-2'];
  assert.deepEqual([press.param, hold.param, defaultCaption(press, names), programOf(press)], ['#5:1.2\nmsedge.exe\nactive', '#5:1.2\nclose', 'Map', 'msedge.exe']);
  assert.equal(view.bindings['button-3'].press.name, 'Msedge');
  assert.ok(view.looks['button-2'].frame && !view.looks['button-3']);
});

test('a picture stays only with the tab that it surely shows', () => {
  const list = (active, ids = ['#5:1', '#5:2']) => tabsListed(ids.map((id) => ({ id, active: id === active })));
  startTabPictures();
  list('#5:1'); tabPictureCame('#5', 'first'); list('#5:1');
  assert.deepEqual([tabPicture('#5:1'), tabPicture('#5:2')], ['first', undefined]);
  // The other tab is already on the screen, and the list has not noticed it yet.
  tabPictureCame('#5', 'second'); list('#5:2');
  assert.deepEqual([tabPicture('#5:1'), tabPicture('#5:2'), tabPicture('#5:2', true)], ['first', undefined, 'second']);
  list('#5:2');
  assert.equal(tabPicture('#5:2'), 'second');
  list('#5:2', ['#5:2']);
  assert.equal(tabPicture('#5:1'), undefined);
});
