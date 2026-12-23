import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutOnBase } from '../src/baseLayout.ts';
import { alignToBase, turnOf } from '../src/orientation.ts';

const place = (column, row, width, height, turn = 0) => ({ column, row, width, height, turn });

test('modules stand on the cells of the base', () => {
  const layout = layoutOnBase([{ id: 'knobs', place: place(1, 3, 2, 2) }, { id: 'faders', place: place(3, 3, 4, 2) }], 0);
  assert.deepEqual([layout.columns, layout.rows, layout.base], [6, 4, { x: 0, y: 0, width: 6, height: 4 }]);
  assert.deepEqual(layout.modules[1], { id: 'faders', x: 2, y: 2, width: 4, height: 2, turn: 0 });
});

test('a module over the edge moves the base', () => {
  const layout = layoutOnBase([{ id: 'keys', place: place(3, 0, 4, 3) }], 0);
  assert.deepEqual([layout.rows, layout.base.y, layout.modules[0].y], [5, 1, 0]);
});

test('an upright base turns everything counterclockwise', () => {
  const layout = layoutOnBase([{ id: 'keys', place: place(3, 0, 4, 3) }, { id: 'roller', place: place(1, 1, 1, 4, 90) }], 270);
  assert.deepEqual([layout.columns, layout.rows], [5, 6]);
  assert.deepEqual(layout.base, { x: 1, y: 0, width: 4, height: 6 });
  assert.deepEqual(layout.modules[0], { id: 'keys', x: 0, y: 0, width: 3, height: 4, turn: 270 });
  // Attached sideways, so that it stands straight on an upright base.
  assert.equal(layout.modules[1].turn, 0);
});

test('the other positions of the base', () => {
  const at = (turn) => layoutOnBase([{ id: 'dial', place: place(1, 1, 2, 2) }, { id: 'keys', place: place(3, 0, 4, 3) }], turn);
  assert.deepEqual(at(90).modules.map(({ x, y, width, height }) => [x, y, width, height]), [[2, 0, 2, 2], [2, 2, 3, 4]]);
  assert.deepEqual(at(90).base, { x: 0, y: 0, width: 4, height: 6 });
  assert.deepEqual(at(180).modules.map(({ x, y, width, height }) => [x, y, width, height]), [[4, 2, 2, 2], [0, 2, 4, 3]]);
  assert.equal(at(180).modules[0].turn, 180);
});

test('each module is turned on its own', () => {
  const devices = [{ id: 'keys', place: place(5, 1, 3, 4, 90) }, { id: 'dial', place: place(1, 1, 2, 2) }, { id: 'roller', place: null }];
  const turns = (orientation, upright) => { const shown = alignToBase({ orientation }, devices, upright); return ['keys', 'dial', 'roller'].map((id) => turnOf(shown, id)); };
  assert.deepEqual(turns('auto', false), [90, 0, 0]);
  assert.deepEqual(turns('auto', null), [90, 0, 0]);
  assert.deepEqual(turns('auto', true), [0, 270, 270]);
  // The base cannot tell these positions, so the choice of the user wins.
  assert.deepEqual(turns('landscape', true), [90, 0, 0]);
  assert.deepEqual(turns('portraitRight', true), [180, 90, 90]);
  assert.deepEqual(turns('flipped', false), [270, 180, 180]);
});
