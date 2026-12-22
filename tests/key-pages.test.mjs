import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newPage, removePage, storePage, targetPage, viewPage } from '../src/keyPages.ts';
import { newProfile } from '../src/storage.ts';

const play = { press: { type: 'play' } };
const next = { press: { type: 'next' } };
const profile = () => ({ ...newProfile('a', 'A'), bindings: { 'button-1': play, dial: { turn: { type: 'volume' } } }, pages: [{ ...newPage('p', 'P'), looks: { 'button-1': { label: 'Wróć' } } }] });

test('a page replaces only the keys', () => {
  const view = viewPage(profile(), 'p');
  assert.deepEqual(view.bindings, { dial: { turn: { type: 'volume' } }, 'button-1': { press: { type: 'page', param: 'root' } } });
  assert.deepEqual(view.looks, { 'button-1': { label: 'Wróć' } });
  assert.deepEqual(viewPage(profile(), 'missing'), profile());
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
