import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setDialMenu, dialSlot } from '../src/dialMenu.ts';
import { viewPage } from '../src/keyPages.ts';
import { faceOf } from '../src/looks.ts';
import { newProfile } from '../src/storage.ts';
import { fitSize, flowText, songPart, songTime, tileOf } from '../src/songTile.ts';

const STATE = { index: 0, active: false };
const names = () => undefined;
const song = { title: 'Tytuł', artist: 'Wykonawca', playing: true, time: [30, 120], cover: 1, picture: 'data:image/jpeg;base64,x' };
const withTile = (control, cols, rows, more = {}) => ({ ...newProfile('p', 'P'), looks: { [control]: { show: { type: 'song', cols, rows } } }, ...more });
const keysOf = (profile) => Array.from({ length: 15 }, (_, index) => index + 1).filter((number) => tileOf(profile, `button-${number}`));

test('a song takes the chosen number of keys and stays on the module', () => {
  assert.deepEqual(keysOf(withTile('button-1', 3, 2)), [1, 2, 3, 6, 7, 8]);
  // Near the edge it moves back.
  assert.deepEqual(keysOf(withTile('button-15', 2, 2)), [9, 10, 14, 15]);
  assert.deepEqual(keysOf(withTile('button-8', 5, 1)), [6, 7, 8, 9, 10]);
  assert.deepEqual(keysOf(withTile('button-3', 1, 1)), []);
});

test('on a module that stands on its side the tile follows what the user sees', () => {
  const profile = { ...withTile('button-5', 3, 2), orientation: 'portrait' };
  // Seen from the front, the last column of keys is the first row.
  assert.deepEqual(keysOf(profile), [4, 5, 9, 10, 14, 15]);
  assert.deepEqual([tileOf(profile, 'button-5').col, tileOf(profile, 'button-15').col, tileOf(profile, 'button-4').row], [0, 2, 1]);
  assert.deepEqual(keysOf({ ...withTile('button-1', 5, 1), orientation: 'portrait' }).length, 3);
});

test('keys under a song keep their actions and their usual look while nothing plays', () => {
  const profile = withTile('button-1', 3, 1, { bindings: { 'button-2': { press: { type: 'next' } } } });
  assert.equal(faceOf(profile, 'button-2', STATE, names, { song }).part.text.col, 0);
  assert.equal(faceOf(profile, 'button-2', STATE, names, {}).action.type, 'next');
  assert.equal(faceOf(profile, 'button-4', STATE, names, { song }).part, undefined);
  const paused = faceOf(profile, 'button-1', STATE, names, { song: { ...song, playing: false } });
  assert.deepEqual([paused.part.mark, paused.wall.shade], ['paused', 45]);
});

test('the way back from a folder is never covered', () => {
  const page = { id: 'f', name: 'F', parent: 'root', bindings: {}, looks: { 'button-1': { show: { type: 'song', cols: 5, rows: 3 } } } };
  const view = viewPage({ ...newProfile('p', 'P'), pages: [page] }, 'f');
  const back = Object.keys(view.bindings).find((control) => view.bindings[control].press?.param === 'parent');
  assert.ok(back);
  assert.equal(keysOf(view).length, back === 'button-1' ? 0 : 14);
});

test('the bar goes through the keys one after another, and only the changed ones are drawn again', () => {
  const tile = (col) => ({ anchor: 'button-1', cols: 4, rows: 1, col, row: 0, left: 0, top: 0 });
  const bars = (seconds) => [1, 2, 3].map((col) => songPart(tile(col), { ...song, time: [seconds, 208] }, true).bar);
  // Three keys with a margin at both ends are 208 pixels long.
  assert.deepEqual(bars(0), [0, 0, 0]);
  assert.deepEqual(bars(100), [68, 32, 0]);
  assert.deepEqual(bars(208), [68, 72, 68]);
  const [first, middle, last] = [1, 2, 3].map((col) => songPart(tile(col), song, true));
  assert.deepEqual([first.start, first.end, middle.start, middle.end, last.start, last.end], ['0:30', undefined, undefined, undefined, undefined, '2:00']);
  assert.equal(songPart(tile(1), { ...song, time: null }, true).bar, undefined);
  assert.deepEqual([songTime(59.9), songTime(3725)], ['0:59', '1:02:05']);
});

test('a word that fits on one screen is not cut by the frame between the keys', () => {
  const measure = (text) => text.length * 10;
  const cut = (line) => line.filter(({ text, x }) => text.length <= 6 && Math.floor(x / 72) !== Math.floor((x + measure(text) - 1) / 72));
  const [line] = flowText('Noc nad morzem', 3, 1, measure);
  assert.deepEqual([line.map(({ text }) => text), cut(line)], [['Noc', 'nad', 'morzem'], []]);
  assert.deepEqual(flowText('Pierwsza druga', 1, 3, measure).map((row) => row.map(({ text }) => text)), [['Pierw-'], ['sza'], ['druga']]);
  // A slightly too long word gets smaller letters, and a very long one keeps the size.
  assert.deepEqual(['noc', 'Midnight', 'Supercalifragilistic'].map((word) => fitSize(word, 16, (text) => text.length * 0.6)), [16, 64 / 4.8, 16]);
  const [short] = flowText('Jedno dwa trzy cztery', 1, 1, measure);
  assert.ok(short.at(-1).text.endsWith('…'));
  for (const text of ['Supercalifragilistic', 'a b c d e f g h i j k l m n o p r s t u w', 'Bardzo dlugi tytul ktory sie nie miesci', ''])
    for (const cols of [1, 2, 3, 4]) for (const lines of [1, 2, 3]) {
      const rows = flowText(text, cols, lines, measure);
      assert.ok(rows.length <= lines && rows.flat().every((piece) => piece.x >= 4 && piece.x + measure(piece.text) <= cols * 72 + 10), `${text} ${cols} ${lines}`);
    }
});

test('the dial shows the song although turning it does something else', () => {
  const profile = { ...newProfile('p', 'P'), bindings: { dial: { turn: { type: 'volume' }, press: { type: 'song' } } } };
  assert.equal(dialSlot(profile, STATE), 'press');
  assert.equal(faceOf(profile, 'dial', STATE, names, { song }).song.fraction, 0.25);
  const many = setDialMenu({ ...newProfile('p', 'P'), bindings: { dial: { turn: { type: 'volume' } } }, looks: { dial: { show: { type: 'song' } } } }, true);
  assert.deepEqual(Object.values(many.bindings.dial).map(({ type }) => type), ['volume', 'volume', 'song']);
});
