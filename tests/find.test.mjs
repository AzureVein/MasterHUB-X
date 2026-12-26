import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { SETTINGS, findable, plain, search } from '../src/find.ts';
import { setLanguage } from '../src/i18n.ts';
import { newProfile } from '../src/storage.ts';

const profile = {
  ...newProfile('a', 'Praca'),
  bindings: { 'button-1': { press: { type: 'keys', param: 'Ctrl + S', name: 'Zapisz', icon: 'floppy-disk' } }, 'knob-1': { turn: { type: 'appVolume', param: 'spotify.exe', name: 'Spotify' } } },
  looks: { 'button-1': { label: 'Zachowaj\nwszystko' } },
  pages: [{ id: 'two', name: 'Montaż', bindings: { 'button-3': { hold: { type: 'lock' } } }, looks: {} }],
};
const items = findable({ profiles: [profile, newProfile('b', 'Gry')], macros: [{ id: 'm', name: 'Łagodny start', steps: [] }], rules: [], names: () => undefined });
const first = (text) => search(items, text)[0];

test('things are found without accents and with other endings', () => {
  assert.equal(plain('Jasność ŁĄCZY'), 'jasnosc laczy');
  assert.deepEqual(first('lagodny').place, { page: 'automation', automation: 'macros', macroId: 'm' });
  assert.equal(first('montaz').kind, 'page');
  assert.deepEqual(first('gry').place, { page: 'studio', profileId: 'b' });
  assert.equal(first('kopia zapasowa').title, 'Profile i kopie');
  assert.deepEqual([search(items, ' '), search(items, 'xyzxyz')], [[], []]);
});

test('a control is found by its text, its action and its program', () => {
  const place = { page: 'studio', profileId: 'a', pageId: 'main', control: 'button-1', gesture: 'press' };
  const found = first('zachowaj wszystko');
  assert.deepEqual({ ...found.place, pageId: 'main' }, place);
  assert.equal(found.title, 'Zachowaj wszystko');
  // The integration has exactly this name, so it comes first.
  assert.equal(search(items, 'spotify')[1].place.control, 'knob-1');
  const locks = search(items, 'zablokuj').filter(({ kind }) => kind === 'control');
  assert.deepEqual(locks.map(({ place: { pageId, control, gesture } }) => [pageId, control, gesture]), [['two', 'button-3', 'hold']]);
});

test('actions and functions of programs lead to the library', () => {
  assert.equal(first('minutnik').place.action, 'timer');
  assert.deepEqual(first('excel wykres').place, { page: 'studio', action: 'keys', search: 'Wstaw wykres Microsoft Excel' });
});

test('no effect returns what scrolling returns', () => {
  for (const name of readdirSync('src')) if (name.endsWith('.tsx')) assert.doesNotMatch(readFileSync(`src/${name}`, 'utf8'), /useEffect\(\(\) => [^{\n]*scroll/, name);
});

test('every setting on the list exists in the window', () => {
  const code = readdirSync('src').filter((name) => name.endsWith('.tsx')).map((name) => readFileSync(`src/${name}`, 'utf8')).join('');
  for (const [text] of SETTINGS) assert.ok(code.includes(`t('${text}')`) || code.includes(`name: '${text}'`), text);
});

test('the search works in English', () => {
  setLanguage('en');
  const english = findable({ profiles: [profile], macros: [], rules: [], names: () => undefined });
  assert.equal(search(english, 'language')[0].place.page, 'settings');
  assert.equal(search(english, 'excel chart')[0].title, 'Insert chart');
  setLanguage('pl');
});
