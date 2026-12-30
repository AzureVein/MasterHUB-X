import assert from 'node:assert/strict';
import test from 'node:test';
import { fillText, liveNames } from '../src/liveText.ts';
import { soundParts, soundText } from '../src/soundFile.ts';
import { commandSource, numberOf, readNumber, valueLevel, valueParts, valueText, valueWidget } from '../src/webValue.ts';
import { gaugeSet, twoClocks } from '../src/widgets.ts';
import { callsUser, listedWindows, partText, readPart } from '../src/windows.ts';
import { turnInputs, turnInputText } from '../src/monitorInput.ts';
import { paramText } from '../src/model.ts';
import { allowCommand, changeLocal, readLocal } from '../src/storage.ts';

const store = new Map();
globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
const names = { profile: () => undefined, page: () => undefined, macro: () => undefined };
const values = { now: Date.UTC(2027, 2, 16, 12), half: false, song: { title: 'Midnight', artist: 'Night Train' }, readings: { cpu: { value: 34 } } };

test('a text gets its values, and an unknown name stays as it is', () => {
  assert.equal(fillText('CPU {cpu}\n{song} – {artist}', values), 'CPU 34%\nMidnight – Night Train');
  assert.equal(fillText('{app} {gpu} {nothing} {}', values), '– – {nothing} {}');
  assert.match(fillText('{time}', values), /^\d{1,2}:\d{2}$/);
  assert.deepEqual(liveNames(['{cpu} {cpu}', undefined, '{song} {other}']), ['cpu', 'song']);
});

test('the value from an address keeps its old settings and gets new ones', () => {
  assert.equal(valueText(valueParts('https://example.com\na.b\n$\n5')), 'https://example.com\na.b\n$\n5');
  const settings = { ...valueParts('https://example.com\nload\n%\n0.5'), warn: '70', alert: '90', most: '200', page: 'https://example.com/panel' };
  assert.deepEqual(valueParts(valueText(settings)), settings);
  assert.deepEqual([numberOf('1 234,5'), numberOf('12%'), numberOf('none'), numberOf('')], [1234.5, 12, undefined, undefined]);
  assert.deepEqual([readNumber('{"load":"80"}', 'load'), readNumber('{"load":80}', 'other'), readNumber('text', '')], [80, undefined, undefined]);
  assert.deepEqual([60, 70, 90].map((value) => valueLevel(value, settings)), [0, 1, 2]);
  assert.deepEqual([60, 20, 5].map((value) => valueLevel(value, { warn: '20', alert: '5', below: true })), [0, 1, 2]);
  assert.equal(valueLevel(0, { warn: '', alert: '', below: true }), 0);
  const widget = (load) => valueWidget(valueText(settings), { at: 1000, text: `{"load":${load}}` }, 1000);
  assert.deepEqual([widget(100).fraction, widget(75).warn, widget(95).alert, widget(300).fraction, widget(10).warn], [0.5, true, true, 1, undefined]);
});

test('a command runs only after consent on this computer', () => {
  const param = 'Get-Date\n\n\n1';
  assert.equal(commandSource(param, []), undefined);
  assert.equal(commandSource('Get-Date -Format o', ['Get-Date']), undefined);
  assert.deepEqual(commandSource(param, ['Get-Date']), { address: 'command:Get-Date', every: 1 });
  assert.deepEqual(readLocal(), { shared: { cloud: '', seen: {}, removed: [] }, commands: [], windows: { only: false, programs: [] } });
  allowCommand('Get-Date');
  allowCommand('Get-Date');
  assert.deepEqual(readLocal().commands, ['Get-Date']);
  changeLocal({ windows: { only: true, programs: ['chat.exe'] } });
  assert.deepEqual(readLocal(), { shared: { cloud: '', seen: {}, removed: [] }, commands: ['Get-Date'], windows: { only: true, programs: ['chat.exe'] } });
});

test('a sound has a volume, a way of playing again and a device', () => {
  assert.equal(soundText(soundParts('D:\\a.mp3')), 'D:\\a.mp3');
  const param = soundText({ file: 'D:\\a.mp3', volume: 0, again: 'Gra od początku', device: 'Speakers\tid' });
  assert.deepEqual(soundParts(param), { file: 'D:\\a.mp3', volume: 0, again: 'Gra od początku', device: 'Speakers\tid' });
  assert.equal(soundParts('D:\\a.mp3\n400\nother').volume, 100);
  assert.equal(paramText({ type: 'sound', param }, names), 'a');
});

test('two places are on one clock, and gauges and inputs keep their order', () => {
  const { rows } = twoClocks(Date.UTC(2027, 2, 16, 20), undefined, false, 'Europe/London', 'Asia/Tokyo');
  assert.deepEqual(rows.map(([, time]) => time), ['20:00', '05:00']);
  assert.match(rows[1][0], /\+1$/);
  assert.deepEqual([gaugeSet('ram cpu ram nothing'), gaugeSet('')], [['ram', 'cpu'], ['cpu', 'gpu', 'ram']]);
  assert.deepEqual(turnInputs('2\n17\n15'), { monitor: 2, inputs: ['17', '15'] });
  assert.equal(turnInputText(turnInputs('2\n17\n15')), '2\n17\n15');
});

test('a picture that stands still calls the user', () => {
  assert.equal(partText(readPart('1\n0 0 5000 5000\n15')), '1\n0 0 5000 5000\n15');
  assert.equal(readPart('1\n0 0 5000 5000\n17').still, 0);
  assert.deepEqual([callsUser(15, 0, 14_000), callsUser(15, 0, 15_100), callsUser(15, 0, 15_600), callsUser(15, 0, 60_000), callsUser(0, 0, 60_000), callsUser(15, undefined, 60_000)], [false, true, false, true, false, false]);
});

test('the list of programs hides windows or leaves only the chosen ones', () => {
  const windows = [{ program: 'Chat.exe' }, { program: 'notes.exe' }];
  const left = (only, programs) => listedWindows(windows, { only, programs }).map(({ program }) => program);
  assert.deepEqual([left(false, []), left(false, ['chat.exe']), left(true, ['chat.exe']), left(true, [])], [['Chat.exe', 'notes.exe'], ['notes.exe'], ['Chat.exe'], ['Chat.exe', 'notes.exe']]);
});
