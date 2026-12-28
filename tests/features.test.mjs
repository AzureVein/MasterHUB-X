import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SCENES } from '../scripts/clips/scenes.mjs';
import { featuresPage, PAGES } from '../scripts/features.mjs';
import { ACTIONS } from '../src/model.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n');

test('every function has one clip, and a clip keeps to one group', () => {
  const shown = Object.values(SCENES).flatMap(({ shows }) => shows);
  assert.deepEqual([...shown].sort(), Object.keys(ACTIONS).sort());
  for (const [name, { shows }] of Object.entries(SCENES)) assert.ok(new Set(shows.map((type) => ACTIONS[type].integration ?? ACTIONS[type].category)).size <= 1, name);
});

test('the pages with all functions are up to date, with every recording in its place', () => {
  for (const [language, path] of Object.entries(PAGES)) assert.equal(read(path), featuresPage(language), `run: node scripts/features.mjs (${path})`);
  for (const name of Object.keys(SCENES)) assert.ok(existsSync(new URL(`docs/images/clips/${name}.webp`, root)), `run: node scripts/clips/record.mjs ${name}`);
});
