import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PARENT_PAGE, backKey, findPlace, macroPage, movedTarget, openedElsewhere, pageRoute, placeTarget, newFolder, newPage, pagePath, pruneFolders, removePage, storePage, targetPage, topPages, viewPage } from '../src/keyPages.ts';
import { newProfile } from '../src/storage.ts';

const play = { press: { type: 'play' } };
const next = { press: { type: 'next' } };
const profile = () => ({ ...newProfile('a', 'A'), bindings: { 'button-1': play, dial: { turn: { type: 'volume' } } }, pages: [{ ...newPage('p', 'P'), looks: { 'button-1': { label: 'Wróć' } } }] });

test('a page replaces only the keys', () => {
  const view = viewPage(profile(), 'p');
  assert.deepEqual(view.bindings, { dial: { turn: { type: 'volume' } }, 'button-1': { press: { type: 'page', param: 'root' } } });
  assert.deepEqual(view.looks, { 'button-1': { label: 'Wróć' } });
  const own = profile();
  assert.deepEqual(viewPage(own, 'missing'), own);
});

test('editing a page keeps the root page, and the dial is shared', () => {
  const view = viewPage(profile(), 'p');
  const changed = { ...view, bindings: { ...view.bindings, 'button-2': next, dial: { turn: { type: 'zoom' } } } };
  const stored = storePage(profile(), 'p', changed);
  assert.deepEqual(stored.bindings, { 'button-1': play, dial: { turn: { type: 'zoom' } } });
  assert.deepEqual(stored.pages[0].bindings['button-2'], next);
  assert.deepEqual(viewPage(stored, 'p').bindings, changed.bindings);
});

test('removing a page removes the actions that open it', () => {
  const start = profile();
  start.bindings['button-3'] = { press: { type: 'page', param: 'p' }, hold: { type: 'play' } };
  const rest = removePage(start, 'p');
  assert.deepEqual(rest.pages, []);
  assert.deepEqual(rest.bindings['button-3'], { hold: { type: 'play' } });
  assert.deepEqual(rest.bindings['button-1'], play);
});

test('next and previous wrap around', () => {
  const two = { ...profile(), pages: [newPage('p', 'P'), newPage('q', 'Q')] };
  assert.equal(targetPage(two, 'root', 'next'), 'p');
  assert.equal(targetPage(two, 'q', 'next'), 'root');
  assert.equal(targetPage(two, 'root', 'previous'), 'q');
  assert.equal(targetPage(two, 'p', 'q'), 'q');
  assert.equal(targetPage(two, 'p', 'removed'), null);
});

const opens = (id) => ({ press: { type: 'keyFolder', param: id } });
/** Root > A > B, and one ordinary page. */
const nested = () => ({
  ...newProfile('a', 'A'), bindings: { 'button-2': opens('a') },
  pages: [{ ...newFolder('a', 'A', 'root'), bindings: { 'button-3': opens('b') } }, { ...newFolder('b', 'B', 'a'), bindings: { 'button-4': play } }, newPage('p', 'P')],
});

test('a folder leads one level up', () => {
  assert.deepEqual(pagePath(nested(), 'b'), ['root', 'a', 'b']);
  assert.equal(targetPage(nested(), 'b', PARENT_PAGE), 'a');
  assert.equal(targetPage(nested(), 'a', PARENT_PAGE), 'root');
  assert.equal(targetPage(nested(), 'root', PARENT_PAGE), 'root');
  assert.equal(targetPage(nested(), 'root', 'b'), 'b');
});

test('next and previous skip folders', () => {
  assert.deepEqual(topPages(nested()).map((page) => page.id), ['p']);
  assert.equal(targetPage(nested(), 'root', 'next'), 'p');
  assert.equal(targetPage(nested(), 'b', 'next'), 'p');
});

test('the upper left key of a folder always leads back', () => {
  assert.equal(backKey(nested(), 'root'), null);
  assert.equal(backKey(nested(), 'p'), null);
  assert.equal(backKey(nested(), 'b'), 'button-1');
  assert.equal(backKey({ ...nested(), orientation: 'portrait' }, 'b'), 'button-5');
  assert.deepEqual([0, 90, 180, 270].map((keys) => backKey({ ...nested(), turns: { keys } }, 'b')), ['button-1', 'button-11', 'button-15', 'button-5']);
  const view = viewPage(nested(), 'b');
  assert.deepEqual(view.bindings['button-1'], { press: { type: 'page', param: PARENT_PAGE } });
  const stored = storePage(nested(), 'b', { ...view, bindings: { ...view.bindings, 'button-1': play, 'button-5': next } });
  assert.deepEqual(stored.pages[1].bindings, { 'button-4': play, 'button-5': next });
});

test('turning the modules keeps what the way back covers', () => {
  const start = nested();
  start.pages[1].bindings['button-5'] = next;
  const turned = { ...start, orientation: 'portrait' };
  const view = viewPage(turned, 'b');
  assert.equal(view.bindings['button-5'].press.param, PARENT_PAGE);
  assert.deepEqual(storePage(turned, 'b', view).pages[1].bindings['button-5'], next);
});

test('a folder that nothing opens is removed with everything inside', () => {
  assert.equal(pruneFolders(nested()).pages.length, 3);
  assert.deepEqual(pruneFolders({ ...nested(), bindings: {} }).pages.map((page) => page.id), ['p']);
  const rest = removePage(nested(), 'a');
  assert.deepEqual(rest.pages.map((page) => page.id), ['p']);
  assert.deepEqual(rest.bindings['button-2'], {});
});

const opening = (param) => ({ id: 'm', name: 'M', steps: [{ action: { type: 'keys', param: 'Ctrl + S' } }, { action: { type: 'page', param } }], onError: 'stop', repeat: 'ignore', times: 1 });

test('a macro opens a chosen page or folder of any profile', () => {
  const profiles = [newProfile('x', 'X'), nested()];
  const { id } = nested();
  assert.equal(findPlace(profiles, placeTarget(id, 'b'))?.pageId, 'b');
  assert.equal(findPlace(profiles, placeTarget('x', 'root'))?.profile.name, 'X');
  for (const wrong of ['next', 'b', placeTarget('x', 'b'), placeTarget('gone', 'b')]) assert.equal(findPlace(profiles, wrong), null);
  assert.equal(pageRoute(nested(), 'b').split(' › ').length, 3);
  assert.equal(movedTarget(placeTarget('x', 'b'), new Map([['x', 'y']])), placeTarget('y', 'b'));
  assert.equal(movedTarget('next', new Map([['x', 'y']])), 'next');
});

test('a folder stays when only a macro or a rule opens it', () => {
  const profile = { ...nested(), bindings: {} };
  const macro = opening(placeTarget(profile.id, 'a'));
  assert.deepEqual(openedElsewhere(profile.id, [macro]), ['a']);
  assert.deepEqual(openedElsewhere('other', [macro]), []);
  assert.deepEqual(openedElsewhere(profile.id, [], [{ id: 'r', enabled: true, when: {}, action: { type: 'page', param: placeTarget(profile.id, 'b') } }]), ['b']);
  // With everything inside it.
  assert.equal(pruneFolders(profile, ['a']).pages.length, 3);
  assert.equal(macroPage(profile, macro), 'a');
  assert.equal(macroPage(profile, opening('next')), null);
  assert.equal(macroPage(profile, opening(placeTarget(profile.id, 'gone'))), null);
});
