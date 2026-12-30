import test from 'node:test';
import assert from 'node:assert/strict';
import { deskOf, newsDial, onEveryScreen, screensOf, spotOf } from '../src/deck.ts';
import { devicesOf, globalOf, hubsNow, localOf, NO_HUB, pickLocal, readHubs, rememberUnits } from '../src/hubs.ts';
import { faceOf } from '../src/looks.ts';
import { controlName } from '../src/model.ts';
import { changeSeveral } from '../src/severalKeys.ts';
import { newProfile } from '../src/storage.ts';
import { controlOf, controlsIn, moduleWith, onFirst, partOf } from '../src/units.ts';

const unit = (letter) => letter.repeat(16);
const [A, B] = [unit('a'), unit('b')];
const device = (id, own, hub, more = {}) => ({ id, label: id, productId: 1, connected: true, supported: true, state: 'ready', detail: '', unit: own, hub, ...more });
const base = (id, own) => device(id, own, null);
const two = [base('base', A), base('base.2', B), device('keys', unit('1'), A), device('dial', unit('2'), A), device('knobs', unit('3'), A), device('keys.2', unit('4'), B), device('keys.3', unit('5'), B), device('dial.2', unit('6'), B)];
const names = () => undefined;

test('the next module of a kind goes on with the numbers', () => {
  assert.deepEqual(partOf('button-16'), { kind: 'keys', module: 1, element: 0 });
  assert.deepEqual(partOf('dial-2'), { kind: 'dial', module: 1, element: 0 });
  assert.deepEqual([partOf('dial-1'), partOf('button-0'), partOf('button-121'), partOf('base')], [undefined, undefined, undefined, undefined]);
  for (const control of ['dial', 'dial-3', 'button-45', 'knob-4', 'fader-10', 'roller-3']) assert.equal(controlOf(partOf(control)), control);
  assert.deepEqual([moduleWith('knob-4'), onFirst('fader-7'), controlsIn('knobs.2'), controlsIn('dial.2')], ['knobs.2', 'fader-2', ['knob-4', 'knob-5', 'knob-6'], ['dial-2']]);
  assert.match(controlName('button-16'), /1.*2/);
});

test('a base and its modules keep their places after they are connected again', () => {
  const known = rememberUnits([NO_HUB], two);
  assert.deepEqual(known.map(({ unit }) => unit), [A, B]);
  assert.deepEqual(known[1].members.keys, [unit('4'), unit('5')]);
  assert.equal(rememberUnits(known, two), known);
  // Windows found everything in another order, and the first keys of the second base are away.
  const again = [base('base', B), base('base.2', A), device('keys', unit('5'), B), device('keys.2', unit('1'), A)];
  assert.equal(rememberUnits(known, again), known);
  const hubs = hubsNow(known, again);
  assert.deepEqual([hubs[0].base, hubs[0].seats.keys, hubs[1].seats.keys], ['base.2', [1], [null, 0]]);
  assert.deepEqual([globalOf(hubs[1], 'button-16'), globalOf(hubs[1], 'button-1'), localOf(hubs, 'button-3')], ['button-1', undefined, { hub: 1, control: 'button-18' }]);
});

test('a new module takes the place of one that is away, and a moved one goes to its new base', () => {
  const known = rememberUnits([NO_HUB], two);
  const swapped = rememberUnits(known, [...two.filter(({ id }) => id !== 'keys.2'), device('keys.2', unit('7'), B)]);
  assert.deepEqual(swapped[1].members.keys, [unit('7'), unit('5')]);
  const moved = rememberUnits(known, two.map((item) => item.id === 'keys.3' ? { ...item, hub: A } : item));
  assert.deepEqual([moved[0].members.keys, moved[1].members.keys], [[unit('1'), unit('5')], [unit('4')]]);
  // A module that says nothing about its base stays where it was.
  assert.equal(rememberUnits(known, two.map((item) => item.id === 'keys.3' ? { ...item, hub: null } : item)), known);
});

test('without hardware there is one base with one module of each kind', () => {
  const [hub, ...others] = hubsNow([NO_HUB], []);
  assert.equal(others.length, 0);
  assert.equal(globalOf(hub, 'button-7'), 'button-7');
  const profile = newProfile('a', 'A');
  assert.equal(deskOf([{ hub, view: profile, pageId: 'root', names }]), profile);
});

test('what is stored about the bases is checked', () => {
  assert.deepEqual(readHubs(undefined), [NO_HUB]);
  assert.deepEqual(readHubs([{ unit: A, name: ' Biurko ', members: { keys: [unit('1'), unit('1'), 7], other: [A] } }, { unit: A }, { unit: 'x' }]), [{ unit: A, name: 'Biurko', members: { keys: [unit('1')] } }]);
});

test('every base works with its own profile and page', () => {
  const hubs = hubsNow(rememberUnits([NO_HUB], two), two);
  const first = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: { type: 'play' } }, 'knob-1': { turn: { type: 'volume' } } } };
  const second = { ...newProfile('b', 'B'), dialMenu: true, bindings: { 'button-1': { press: { type: 'mute' } }, 'button-16': { press: { type: 'copy' } }, dial: { 'menu-1': { type: 'volume' } }, 'knob-1': { turn: { type: 'scroll' } } }, looks: { 'button-16': { label: 'X' }, 'dial:menu-1': { label: 'Y' } } };
  const decks = [{ hub: hubs[0], view: first, pageId: 'root', names }, { hub: hubs[1], view: second, pageId: 'p', names }];
  const desk = deskOf(decks);
  assert.deepEqual([desk.bindings['button-1'].press.type, desk.bindings['button-16'].press.type, desk.bindings['button-31'].press.type, desk.bindings['knob-1'].turn.type], ['play', 'mute', 'copy', 'volume']);
  assert.deepEqual([desk.dialMenu, desk.dialMenus, desk.looks['button-31'], desk.looks['dial-2:menu-1']], [false, ['dial-2'], { label: 'X' }, { label: 'Y' }]);
  const { view, ...spot } = spotOf(decks, 'button-31');
  assert.deepEqual([spot, view.id], [{ deck: 1, pageId: 'p', control: 'button-16' }, 'b']);
  assert.deepEqual(pickLocal(hubs, 1, { 'button-31': 1, 'button-2': 2, 'dial-2': 3 }), { 'button-16': 1, dial: 3 });
  assert.equal(screensOf(hubs[1]).length, 31);
  assert.deepEqual([newsDial(hubs, 1).name, newsDial(hubs, 0).name], ['dial-2', 'dial']);
  assert.deepEqual(devicesOf(hubs[1], two).filter(({ connected }) => connected).map(({ id }) => id), ['base', 'keys', 'keys.2', 'dial']);
});

test('a module turned in its own way has its pictures upright', () => {
  const [hub] = hubsNow([{ unit: A, members: { keys: [unit('1'), unit('4')] } }], [base('base', A), device('keys', unit('1'), A), device('keys.2', unit('4'), A)]);
  const view = { ...newProfile('a', 'A'), turns: { keys: 0, 'keys.2': 90 } };
  const turns = onEveryScreen(hub, view, (profile) => ({ dial: profile.turns.dial, ...Object.fromEntries(controlsIn('keys').map((id) => [id, profile.turns.keys])) }));
  assert.deepEqual([turns['button-1'], turns['button-16'], turns['button-30']], [0, 90, 90]);
  assert.equal(faceOf(view, 'button-16', { index: 0, active: false }, names).turn, 90);
});

test('several keys get the same change and keep what is their own', () => {
  const before = { ...newProfile('a', 'A'), looks: { 'button-1': { label: 'Raz', color: '#111111', frame: 'none' }, 'button-2': { label: 'Dwa', color: '#222222' }, 'button-3': { label: 'Trzy' } } };
  const after = { ...before, looks: { ...before.looks, 'button-1': { label: 'Raz', color: '#ff0000' } } };
  const { looks } = changeSeveral(before, after, 'button-1', ['button-2', 'button-16']);
  assert.deepEqual([looks['button-2'], looks['button-3'], looks['button-16']], [{ label: 'Dwa', color: '#ff0000' }, { label: 'Trzy' }, { color: '#ff0000' }]);
  assert.equal(changeSeveral(before, before, 'button-1', ['button-2']), before);
});
