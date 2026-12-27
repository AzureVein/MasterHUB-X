import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarMeeting, calendarSources, calendarWidget, currentMeeting, meetingLink, momentOf, occurrences, readCalendar } from '../src/calendar.ts';
import { dueSources, mergeSources } from '../src/feeds.ts';
import { nextView, readPlaces, weatherParts, weatherSource, weatherText, weatherWidget } from '../src/weather.ts';
import { readValue, valueName, valueParts, valueSource, valueText, valueWidget } from '../src/webValue.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const utc = (...parts) => Date.UTC(parts[0], parts[1] - 1, ...parts.slice(2));
const day = (time) => new Date(time).toISOString().slice(0, 10);
const calendar = (...events) => ['BEGIN:VCALENDAR', ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');

test('an address is read again after its pause, and sooner after an error', () => {
  const sources = [{ address: 'a', every: 20 }];
  assert.deepEqual(dueSources(sources, {}, {}, 0), ['a']);
  const [good, bad] = [{ a: { at: 1000, text: '' } }, {}];
  assert.deepEqual([19, 21].map((minutes) => dueSources(sources, good, { a: 900 }, minutes * MINUTE).length), [0, 1]);
  assert.deepEqual([1, 3].map((minutes) => dueSources(sources, bad, { a: 900 }, minutes * MINUTE).length), [0, 1]);
  assert.deepEqual(mergeSources([{ address: 'b', every: 5 }, { address: 'a', every: 9 }, { address: 'b', every: 1 }]), [{ address: 'a', every: 9 }, { address: 'b', every: 1 }]);
});

const param = 'Oslo\n59.91273\n10.74609\nC\nnow';
const now = utc(2026, 1, 10, 12, 30);
const at = (time) => time / 1000;
const forecast = JSON.stringify({
  current: { temperature_2m: -0.4, apparent_temperature: -5.6, weather_code: 71, is_day: 1 },
  hourly: { time: [11, 12, 13, 20].map((hour) => at(utc(2026, 1, 10, hour))), precipitation_probability: [90, 20, null, 65] },
  daily: { time: [10, 11, 12].map((date) => at(utc(2026, 1, date))), weather_code: [3, 0, 61], temperature_2m_max: [1.6, 3, 4], temperature_2m_min: [-7.2, -1, 0] },
});

test('the weather has four views', () => {
  assert.match(weatherSource(param).address, /latitude=59\.91&longitude=10\.75&/);
  assert.equal(weatherSource('Oslo'), undefined);
  assert.equal(weatherText(weatherParts(param)), param);
  const shown = (view, time = now) => { const { label, value, detail, icon } = weatherWidget(param, { at: now, text: forecast }, time, view); return [label, value, detail, icon]; };
  assert.deepEqual(shown('now'), ['Oslo', '0°', 'Śnieg', 'snow']);
  assert.deepEqual(shown('today'), ['Dziś', '2/−7°', 'Pochmurno', 'cloud']);
  assert.deepEqual(shown('tomorrow'), ['Jutro', '3/−1°', 'Słonecznie', 'sun']);
  assert.deepEqual(shown('rain').slice(0, 2), ['Opady', '65']);
  assert.equal(shown('now', now + 4 * HOUR)[1], '–');
  assert.deepEqual([weatherWidget(param, undefined, now).value, weatherWidget(param, { at: now, text: '<html>' }, now).detail], ['–', 'Brak danych']);
  assert.deepEqual(['now', 'today', 'tomorrow', 'rain'].map(nextView), ['today', 'tomorrow', 'rain', 'now']);
});

test('places of one name are told apart', () => {
  assert.deepEqual(readPlaces(JSON.stringify({ results: [{ name: 'Oslo', admin1: 'Oslo County', country: 'Norway', latitude: 59.9, longitude: 10.7 }, { name: 'Oslo' }] })), [{ name: 'Oslo', where: 'Oslo County, Norway', latitude: 59.9, longitude: 10.7 }]);
  assert.deepEqual(readPlaces('{}'), []);
});

test('times of other zones are read, also by their Windows names and when the clocks change', () => {
  assert.equal(momentOf(utc(2026, 7, 1, 9), 'America/New_York'), utc(2026, 7, 1, 13));
  assert.equal(momentOf(utc(2026, 1, 1, 9), 'Eastern Standard Time'), utc(2026, 1, 1, 14));
  assert.equal(momentOf(utc(2026, 3, 29, 3, 30), 'Europe/Warsaw'), utc(2026, 3, 29, 1, 30));
  assert.equal(momentOf(utc(2026, 10, 25, 12), 'Europe/Warsaw'), utc(2026, 10, 25, 11));
});

test('repeating meetings follow their rule', () => {
  const start = utc(2026, 1, 5, 9);
  const all = (rule, days = 60) => occurrences(start, rule, 0, start + days * DAY).map(day).map((text) => text.slice(5));
  assert.deepEqual(all('FREQ=DAILY;COUNT=3'), ['01-05', '01-06', '01-07']);
  assert.deepEqual(all('FREQ=DAILY;BYDAY=MO,FR', 8), ['01-05', '01-09', '01-12']);
  assert.deepEqual(all('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20260121T235959Z'), ['01-05', '01-07', '01-19', '01-21']);
  assert.deepEqual(all('FREQ=WEEKLY;UNTIL=20260119'), ['01-05', '01-12', '01-19']);
  assert.deepEqual(all('FREQ=MONTHLY;BYDAY=2TU'), ['01-13', '02-10']);
  assert.deepEqual(all('FREQ=MONTHLY;BYDAY=-1FR'), ['01-30', '02-27']);
  assert.deepEqual(all('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 90), ['01-30', '02-27', '03-31']);
  assert.deepEqual(all('FREQ=MONTHLY;BYMONTHDAY=31,-1', 90), ['01-31', '02-28', '03-31']);
  assert.deepEqual(all('FREQ=YEARLY', 800), ['01-05', '01-05', '01-05']);
  assert.deepEqual(all('FREQ=SECONDLY'), []);
  assert.equal(occurrences(utc(2010, 1, 1, 9), 'FREQ=DAILY', utc(2026, 1, 1), utc(2026, 1, 3)).length, 2);
});

const text = calendar(
  ['UID:a', 'SUMMARY:Stand\\, up', 'DTSTART;TZID=Europe/Warsaw:20260105T100000', 'DTEND;TZID=Europe/Warsaw:20260105T103000', 'RRULE:FREQ=DAILY', 'EXDATE;TZID=Europe/Warsaw:20260111T100000', 'DESCRIPTION:Join https://evil.example/zoom.us or https://us02web.zoom.us/j/1',
    ' 23?pwd=x.', 'BEGIN:VALARM', 'DESCRIPTION:Reminder', 'END:VALARM'],
  ['UID:a', 'SUMMARY:Later', 'RECURRENCE-ID;TZID=Europe/Warsaw:20260110T100000', 'DTSTART;TZID=Europe/Warsaw:20260110T150000', 'DURATION:PT1H'],
  ['UID:b', 'SUMMARY:Off', 'STATUS:CANCELLED', 'DTSTART:20260110T130000Z', 'DTEND:20260110T140000Z'],
  ['UID:c', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260110', 'DTEND;VALUE=DATE:20260111'],
);

test('a calendar gives its meetings with changes and without cancelled ones', () => {
  const meetings = readCalendar(text, now).filter(({ allDay }) => !allDay);
  assert.deepEqual(meetings.slice(0, 2).map(({ title, start, end }) => [title, new Date(start).toISOString(), end - start]), [['Later', '2026-01-10T14:00:00.000Z', HOUR], ['Stand, up', '2026-01-12T09:00:00.000Z', HOUR / 2]]);
  assert.equal(meetings[1].link, 'https://us02web.zoom.us/j/123?pwd=x');
  assert.equal(readCalendar('<html>', now).length, 0);
});

test('only links to known services count', () => {
  assert.equal(meetingLink('see <https://teams.microsoft.com/l/x>, bye'), 'https://teams.microsoft.com/l/x');
  for (const wrong of ['http://meet.google.com/a', 'https://zoom.us.example.com/j/1', 'https://notzoom.us/j', 'https://user@zoom.us/j', 'https://zoom.us:8443/j', '']) assert.equal(meetingLink(wrong), undefined, wrong);
});

test('the screen shows the meeting that matters', () => {
  const meeting = (title, from, to) => ({ title, start: now + from * MINUTE, end: now + to * MINUTE, allDay: false });
  assert.equal(currentMeeting([meeting('now', -20, 40), meeting('next', 30, 60)], now).title, 'now');
  assert.equal(currentMeeting([meeting('now', -20, 40), meeting('next', 8, 60)], now).title, 'next');
  assert.equal(currentMeeting([meeting('past', -60, -5)], now), undefined);
  const start = utc(2026, 1, 10, 14);
  const feed = [{ at: start, text }];
  const shown = (time) => { const { label, value, detail, alert } = calendarWidget(feed, time); return [label, value, detail, Boolean(alert)]; };
  assert.deepEqual(shown(start - 30 * MINUTE), ['Later', '30', 'min do startu', false]);
  assert.deepEqual(shown(start - 3 * MINUTE), ['Later', '3', 'min do startu', true]);
  assert.deepEqual(shown(start + 20 * MINUTE), ['Later', '40', 'min do końca', false]);
  assert.equal(calendarMeeting(feed, start - 3 * MINUTE).title, 'Later');
  assert.deepEqual([calendarWidget([undefined], now).value, calendarWidget([{ at: now, text: 'no' }], now).detail, calendarWidget([{ at: now, text: calendar() }], now).value], ['–', 'Zły adres', 'Wolne']);
  assert.deepEqual(calendarSources('webcal://a.example/x\n\nftp://b').map(({ address }) => address), ['https://a.example/x']);
});

test('a value is found inside of an answer', () => {
  const answer = JSON.stringify({ main: { temp: 21.456, ok: true }, items: [{ name: 'first' }, { price: '104250.51000' }] });
  assert.deepEqual(['main.temp', 'main.ok', 'items[0].name', 'items.-1.price', 'items', 'main.none', 'main.constructor'].map((path) => readValue(answer, path)), ['21,5', 'Tak', 'first', (104250.5).toLocaleString('pl-PL'), undefined, undefined, undefined]);
  assert.deepEqual([readValue(' 7.125\n', ''), readValue('ready  now', ''), readValue('x'.repeat(50), ''), readValue('plain', 'a')], ['7,13', 'ready now', undefined, undefined]);
  const settings = 'https://www.example.com/x\nmain.temp\n°C\n15';
  assert.deepEqual([valueText(valueParts(settings)), valueSource(settings).every, valueName(settings), valueName('https://www.example.com/x'), valueSource('ftp://x')], [settings, 15, 'temp', 'example.com', undefined]);
  assert.deepEqual([valueWidget(settings, { at: now, text: answer }, now).value, valueWidget(settings, { at: now - 2 * HOUR, text: answer }, now).detail], ['21,5', 'Brak danych']);
});
