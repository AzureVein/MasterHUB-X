import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, test } from 'node:test';
import { EN } from '../src/en.ts';
import { SETTINGS } from '../src/find.ts';
import { READY_THEMES } from '../src/themes.ts';
import { localize, setLanguage, t } from '../src/i18n.ts';
import { ACTIONS, CATEGORIES, KEY_COLORS, controlName, defaultCaption, paramText } from '../src/model.ts';
import { loadSettings } from '../src/storage.ts';
import { shortcutText } from '../src/shortcut.ts';
import { CLOCK_STYLES, METRICS, gauge } from '../src/widgets.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
/** The same in both languages, and names of fonts. */
const SAME = ['System', 'Program', 'Folder', 'Play', 'Neon', 'REC', 'LIVE', 'CPU', 'GPU', 'VRAM', 'RAM', 'Gradient', 'Studio', 'Calibri', 'Consolas', 'Georgia', 'Impact', 'Verdana'];
const missing = (texts) => [...new Set(texts)].filter((text) => !Object.hasOwn(EN, text) && !SAME.includes(text));

const literals = (code) => [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(([, text]) => text.replaceAll('\\\\', '\\'));
const sources = readdirSync(new URL('src/', root)).filter((name) => /\.tsx?$/.test(name) && !['en.ts', 'iconSearch.ts'].includes(name))
  .map((name) => [name, read(`src/${name}`).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')]);
after(() => setLanguage('pl'));

test('every text of the window has an English version', () => {
  const inCode = sources.flatMap(([, code]) => [...code.matchAll(/\bt\('((?:[^'\\\n]|\\.)*)'/g)].map(([, text]) => text.replaceAll('\\\\', '\\')));
  assert.ok(inCode.length > 150);
  const polish = sources.flatMap(([, code]) => literals(code).filter((text) => POLISH.test(text)));
  const tables = ['LightFields.tsx', 'ThemeEditor.tsx', 'LookPage.tsx', 'Appearance.tsx', 'App.tsx', 'pages.tsx'].flatMap((name) => [...sources.find(([file]) => file === name)[1].matchAll(/, '([A-Z][a-ząćęłńóśźż ]+)'/g)].map(([, text]) => text));
  const actions = Object.values(ACTIONS).flatMap(({ name, short, category, param }) => [name, short, category, param?.label, param?.placeholder, ...param?.options ?? []]).filter(Boolean);
  const data = [...actions, ...CATEGORIES, ...KEY_COLORS.map(([, name]) => name), ...Object.values(METRICS).flat(), ...CLOCK_STYLES, ...READY_THEMES.map(({ name }) => name), ...SETTINGS.map(([name]) => name)];
  // Names of the settings that lie over a theme.
  const changes = literals(sources.find(([file]) => file === 'Appearance.tsx')[1].match(/^ +color: 'kolor ikony'.*$/m)[0]).filter(Boolean);
  assert.deepEqual(missing([...inCode, ...polish, ...tables, ...data, ...changes]), []);
});

test('no Polish text goes around the translation', () => {
  for (const [name, code] of sources) assert.doesNotMatch(code.replace(/'(?:[^'\\\n]|\\.)*'|ENGLISH_KEYS.*/g, ''), POLISH, name);
});

test('every message of the native part has an English version', () => {
  const files = ['src-tauri/src', ...readdirSync(new URL('crates/', root)).map((name) => `crates/${name}/src`)]
    .flatMap((folder) => readdirSync(new URL(`${folder}/`, root)).filter((name) => name.endsWith('.rs')).map((name) => `${folder}/${name}`));
  const texts = files.flatMap((file) => [...read(file).split('#[cfg(test)]')[0].replace(/^\s*\/\/.*$/gm, '').matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map(([, text]) => text))
    .filter((text) => POLISH.test(text) || /^(Wybierz|Nieznan|Nie |Wpisz|Ustaw|Brak)/.test(text))
    .map((text) => { let index = 0; return text.replace(/\{[^}]*\}/g, () => `{${index++}}`); })
    // Written by older versions into profiles, and key names that the parser compares.
    .filter((text) => !['Cały system', 'Aktywny program', 'GÓRA', 'DÓŁ'].includes(text));
  assert.ok(texts.length > 40);
  assert.deepEqual(missing(texts), []);
});

test('translations keep the values and are not in Polish', () => {
  const values = (text) => (text.match(/\{\d\}/g) ?? []).sort().join();
  for (const [polish, english] of Object.entries(EN)) {
    assert.equal(values(english), values(polish), polish);
    assert.doesNotMatch(english, POLISH);
    assert.ok(english.trim(), polish);
  }
});

test('texts and finished messages follow the language', () => {
  setLanguage('en');
  assert.equal(t('Pokrętło {0}', 2), 'Knob 2');
  assert.equal(localize('Wybierz program.'), 'Choose a program.');
  assert.equal(localize('Nie ma takiego pliku: C:\\a (b).txt'), 'There is no such file: C:\\a (b).txt');
  assert.equal(localize('Nie udało się odczytać pliku: plik jest za duży'), 'Could not read the file: the file is too large');
  assert.equal(localize('15 IPS Buttons: nie udało się wysłać wyglądu do modułu.'), '15 IPS Buttons: could not send the appearance to the module.');
  assert.equal(localize('Something else'), 'Something else');
  setLanguage('pl');
  assert.equal(t('Pokrętło {0}', 2), 'Pokrętło 2');
  assert.equal(localize('Wybierz program.'), 'Wybierz program.');
});

test('screens and names follow the language, stored values do not', () => {
  setLanguage('en');
  const volume = { type: 'volume', param: 'Cały system' };
  assert.equal(paramText(volume, () => undefined), 'Whole system');
  assert.equal(volume.param, 'Cały system');
  assert.equal(controlName('roller-1'), 'Left roller');
  assert.equal(defaultCaption({ type: 'next' }, () => undefined), 'Next');
  assert.equal(gauge('ram', { value: 8.5 * 1024 ** 3, of: 16 * 1024 ** 3 }).detail, '8.5 of 16 GB');
  assert.equal(shortcutText({ code: 'ArrowUp', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }), 'Ctrl + Up');
});

test('the first start uses the language of Windows, later the chosen one', () => {
  let stored = null;
  globalThis.localStorage = { getItem: () => stored, setItem() {} };
  const start = (language) => { Object.defineProperty(globalThis, 'navigator', { value: { language }, configurable: true }); return loadSettings().language; };
  assert.equal(start('pl-PL'), 'pl');
  assert.equal(start('en-US'), 'en');
  assert.equal(start('de-DE'), 'en');
  stored = '{"language":"en"}';
  assert.equal(start('pl-PL'), 'en');
});
