import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { homeGroups, homeNote, homeProblem, homeStatus, homeWidget, stateText, usedEntities } from '../src/home.ts';
import { setLanguage } from '../src/i18n.ts';
import { faceOf } from '../src/looks.ts';
import { defaultCaption, paramText } from '../src/model.ts';
import { DEFAULT_HOME, exportProfiles, loadSettings, newProfile } from '../src/storage.ts';

const stored = {};
globalThis.localStorage = { getItem: (key) => stored[key] ?? null, setItem: (key, value) => { stored[key] = value; } };
setLanguage('pl');
after(() => setLanguage('pl'));

const home = {
  phase: 'connected',
  devices: {
    'light.desk': { state: 'on', name: 'Biurko', level: 40 }, 'cover.salon': { state: 'closed', name: 'Roleta', level: 0 }, 'sensor.temp': { state: '21.46', name: 'Salon', unit: '°C' }, 'sensor.battery': { state: '80', name: 'Bateria', unit: '%' },
    'binary_sensor.door': { state: 'on', name: 'Drzwi', class: 'door' }, 'switch.dead': { state: 'unavailable', name: 'Gniazdko' }, 'media_player.tv': { state: 'paused', name: 'TV' }, 'scene.film': { state: '2026-01-01T10:00:00', name: 'Film' },
  },
  entities: [{ id: 'light.desk', name: 'Biurko' }, { id: 'sensor.temp', name: 'Salon' }, { id: 'vacuum.robot', name: 'Robot' }, { id: 'scene.film', name: 'Film' }],
};
const at = (type, param, more = {}) => ({ type, param, ...more });
const names = () => undefined;

test('a key follows the state of its device', () => {
  const status = (type, param) => homeStatus(at(type, param), home);
  assert.deepEqual(['light.desk', 'light.desk\nWyłącz', 'cover.salon', 'media_player.tv', 'switch.dead', 'light.gone'].map((id) => status('haSwitch', id)), ['on', 'on', 'off', 'on', 'missing', 'missing']);
  assert.equal(status('haRun', 'scene.film'), 'off');
  assert.deepEqual(['binary_sensor.door', 'sensor.temp'].map((id) => status('haShow', id)), ['on', undefined]);
  assert.equal(homeStatus(at('haSwitch', 'light.desk'), { ...home, phase: 'waiting' }), 'missing');
  assert.equal(homeStatus({ type: 'play' }, home), undefined);
});

test('measurements are large and other states are words under the name', () => {
  assert.deepEqual(homeWidget(at('haShow', 'sensor.temp'), home), { label: 'Salon', value: '21,5', unit: '°C' });
  assert.equal(homeWidget(at('haShow', 'sensor.battery', { name: 'Telefon' }), home).fraction, 0.8);
  assert.equal(homeWidget(at('haLevel', 'light.desk'), home).value, '40');
  assert.equal(homeWidget(at('haSwitch', 'light.desk'), home), undefined);
  assert.equal(homeNote(at('haShow', 'binary_sensor.door'), home), 'Otwarte');
  assert.equal(homeNote(at('haShow', 'sensor.temp'), home), undefined);
  assert.deepEqual([{ state: 'off', class: 'motion' }, { state: 'off' }, { state: 'very_odd' }].map(stateText), ['Brak ruchu', 'Wyłączone', 'very odd']);
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: at('haShow', 'binary_sensor.door', { name: 'Drzwi' }) }, dial: { press: at('haShow', 'binary_sensor.door', { name: 'Drzwi' }) } } };
  const state = { index: 0, active: false };
  assert.equal(faceOf(profile, 'button-1', state, names, { note: 'Otwarte' }).title, 'Drzwi\nOtwarte');
  assert.equal(faceOf(profile, 'dial', state, names, { note: 'Otwarte' }).subtitle, 'Otwarte');
});

test('names are shown instead of ids', () => {
  assert.equal(paramText(at('haSwitch', 'light.desk\nWłącz', { name: 'Biurko' }), names), 'Biurko');
  assert.equal(paramText(at('haSwitch', 'light.nad_biurkiem'), names), 'nad biurkiem');
  assert.equal(defaultCaption(at('haRun', 'scene.film'), names), 'film');
  assert.equal(defaultCaption(at('haSwitch', ''), names), 'Urządzenie');
  assert.equal(paramText(at('haService', 'light.turn_on\n{}'), names), 'light.turn_on');
});

test('the list has only what the action can use', () => {
  const ids = (type, search = '') => homeGroups(home.entities, type, search).flatMap(({ items }) => items.map(({ id }) => id));
  assert.deepEqual(ids('haSwitch'), ['light.desk']);
  assert.deepEqual(ids('haRun'), ['scene.film']);
  assert.deepEqual(ids('haShow').sort(), home.entities.map(({ id }) => id).sort());
  assert.deepEqual(ids('haShow', 'SAL'), ['sensor.temp']);
});

test('every used device is followed, also on other pages, in macros and in rules', () => {
  const profile = { ...newProfile('a', 'A'), bindings: { 'button-1': { press: at('haSwitch', 'light.b\nWłącz', { second: at('haRun', 'scene.a') }) } }, pages: [{ ...newProfile('p', 'P'), bindings: { 'button-2': { hold: at('haShow', 'sensor.c') } } }] };
  const macros = [{ id: 'm', name: 'm', steps: [{ wait: 5 }, { action: at('haLevel', 'fan.d'), level: 5 }, { action: at('haService', 'light.turn_on') }, { action: at('haSwitch', 'typing') }] }];
  assert.deepEqual(usedEntities([profile], macros, [{ id: 'r', enabled: true, action: at('haSwitch', 'light.e') }]), ['fan.d', 'light.b', 'light.e', 'scene.a', 'sensor.c']);
});

test('what is wrong is said, and the address stays out of exported profiles', () => {
  const problem = (param, phase = 'connected') => homeProblem(at('haSwitch', param), { ...home, phase });
  assert.equal(problem('light.desk'), null);
  assert.equal(problem(''), null, 'empty settings are reported by the engine');
  assert.match(problem('light.desk', 'off'), /Włącz połączenie/);
  assert.match(problem('light.desk', 'wrongToken'), /nie przyjął/);
  assert.match(problem('switch.dead'), /niedostępne/);
  assert.match(problem('light.gone'), /light\.gone/);
  assert.deepEqual(loadSettings().home, DEFAULT_HOME);
  stored['masterhubx.settings.v1'] = JSON.stringify({ home: { enabled: true, address: 'http://10.0.0.7:8123' }, spotify: { clientId: 'abc' } });
  const settings = loadSettings();
  assert.deepEqual([settings.home, settings.spotify], [{ enabled: true, address: 'http://10.0.0.7:8123' }, { clientId: 'abc' }]);
  assert.ok(!exportProfiles([newProfile('a', 'A')], [], []).includes('10.0.0.7'));
});
