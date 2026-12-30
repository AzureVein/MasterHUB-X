import assert from 'node:assert/strict';
import test from 'node:test';
import { loopOf, movingWebp, readFilm } from '../src/avatar.ts';

const frame = (value) => new Uint8Array(28 * 4).fill(value);

test('a film is read only when all of its pictures have come', () => {
  const bytes = new Uint8Array(16 + 2 * 4);
  new Uint32Array(bytes.buffer, 0, 4).set([1, 66, 2, 1]);
  bytes.set([1, 2, 3, 0, 4, 5, 6, 0], 16);
  const film = readFilm(bytes.buffer);
  assert.deepEqual([film.size, film.gap, film.pencil, film.frames.map((one) => [...one])], [1, 66, true, [[1, 2, 3, 0], [4, 5, 6, 0]]]);
  assert.throws(() => readFilm(bytes.buffer.slice(0, 19)));
});

test('a movement is cut where it comes back', () => {
  const wave = [0, 20, 40, 60, 40, 20, 0, 20, 40, 60, 40, 21, 3];
  assert.deepEqual(loopOf(wave.map(frame), 3), [0, 6]);
  assert.deepEqual(loopOf([frame(1)], 3), [0, 1]);
});

test('pictures become one file that moves without an end', () => {
  const picture = Uint8Array.from([...'RIFF'].map((l) => l.charCodeAt(0)).concat([16, 0, 0, 0], [...'WEBPVP8 '].map((l) => l.charCodeAt(0)), [3, 0, 0, 0, 7, 8, 9, 0]));
  const file = movingWebp([picture, picture], 240, 66);
  const text = String.fromCharCode(...file);
  assert.equal(new DataView(file.buffer).getUint32(4, true), file.length - 8);
  assert.deepEqual([text.slice(8, 16), text.split('ANMF').length, text.split('VP8 ').length, file[20]], ['WEBPVP8X', 3, 3, 2]);
  assert.throws(() => movingWebp([picture.slice(0, 12)], 240, 66));
});
