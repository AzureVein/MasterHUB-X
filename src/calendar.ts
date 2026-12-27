import { plainAddress, type Source } from './feeds.ts';
import { locale, t } from './i18n.ts';
import type { Widget } from './widgets.ts';

/** One meeting, already in the time of this computer. */
export interface Meeting { title: string; start: number; end: number; allDay: boolean; link?: string }

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Meetings further away do not matter for a small screen. */
const AHEAD = 8 * DAY;
const EVERY = 10;
/** Old meetings are still true for a while, for example without the internet. */
const TOO_OLD = DAY;
/** From here on the screen warns. */
const SOON = 5 * MINUTE;
/** A meeting that starts this soon comes before the one that goes on. */
const NEXT_FIRST = 10 * MINUTE;
/** A broken rule must not stop the application. */
const MOST_STEPS = 20_000;

export const calendarSources = (param = ''): Source[] => param.split('\n').map(plainAddress).filter((address) => /^https?:\/\/./i.test(address)).map((address) => ({ address, every: EVERY }));

/** Outlook names the zones as Windows does. */
const WINDOWS_ZONES: Record<string, string> = {
  'UTC': 'UTC', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw', 'Romance Standard Time': 'Europe/Paris', 'E. Europe Standard Time': 'Europe/Chisinau', 'FLE Standard Time': 'Europe/Kiev', 'GTB Standard Time': 'Europe/Bucharest',
  'Turkey Standard Time': 'Europe/Istanbul', 'Russian Standard Time': 'Europe/Moscow', 'Israel Standard Time': 'Asia/Jerusalem', 'Egypt Standard Time': 'Africa/Cairo', 'South Africa Standard Time': 'Africa/Johannesburg',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Pacific Standard Time': 'America/Los_Angeles',
  'Atlantic Standard Time': 'America/Halifax', 'E. South America Standard Time': 'America/Sao_Paulo', 'Argentina Standard Time': 'America/Buenos_Aires', 'Alaskan Standard Time': 'America/Anchorage', 'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'India Standard Time': 'Asia/Kolkata', 'SE Asia Standard Time': 'Asia/Bangkok', 'Singapore Standard Time': 'Asia/Singapore', 'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Eastern Standard Time': 'Australia/Sydney', 'New Zealand Standard Time': 'Pacific/Auckland',
};

const formats = new Map<string, Intl.DateTimeFormat | null>();
function formatOf(zone: string): Intl.DateTimeFormat | null {
  if (!formats.has(zone)) {
    let format: Intl.DateTimeFormat | null = null;
    try { format = new Intl.DateTimeFormat('en-US', { timeZone: WINDOWS_ZONES[zone] ?? zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch { /* an unknown zone */ }
    formats.set(zone, format);
  }
  return formats.get(zone)!;
}

/** What the clock on the wall shows is kept as if it were UTC, so that repeating does not depend on the summer time. */
function wallTime(time: number, format: Intl.DateTimeFormat): number {
  const parts = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}
/** The moment when the clock on the wall in this zone shows the given time. Without a known zone it is the time of this computer. */
export function momentOf(wall: number, zone?: string): number {
  if (zone === 'Z') return wall;
  const format = zone ? formatOf(zone) : null;
  if (!format) {
    const date = new Date(wall);
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()).getTime();
  }
  let moment = wall;
  // The second round is for the days when the clocks change.
  for (let round = 0; round < 2; round += 1) moment += wall - wallTime(moment, format);
  return moment;
}

interface Stamp { wall: number; zone?: string; allDay: boolean }
function readStamp(value: string, parameters: string): Stamp | undefined {
  const [, year, month, day, hour, minute, second, utc] = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim()) ?? [];
  if (!year) return undefined;
  const wall = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour ?? 0), Number(minute ?? 0), Number(second ?? 0));
  const zone = utc ? 'Z' : /(?:^|;)TZID="?([^";]+)"?/i.exec(parameters)?.[1];
  return { wall, ...(zone ? { zone } : {}), allDay: hour === undefined };
}

function readDuration(value: string): number {
  const [, minus, weeks, days, hours, minutes, seconds] = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim()) ?? [];
  const all = Number(weeks ?? 0) * 7 * DAY + Number(days ?? 0) * DAY + Number(hours ?? 0) * 3_600_000 + Number(minutes ?? 0) * MINUTE + Number(seconds ?? 0) * 1000;
  return minus === '-' ? 0 : all;
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const monthLength = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const numbers = (text?: string) => text ? text.split(',').map(Number).filter(Number.isInteger) : [];

/** Times on the wall when a repeating event starts, from `from` to `to`. */
export function occurrences(start: number, rule: string, from: number, to: number): number[] {
  const parts = Object.fromEntries(rule.toUpperCase().split(';').map((part) => part.split('=') as [string, string]));
  const every = Math.max(1, Number(parts.INTERVAL) || 1);
  const count = Number(parts.COUNT) || Infinity;
  const until = parts.UNTIL ? readStamp(parts.UNTIL, '') : undefined;
  // The end may be only a day, and then the whole day belongs to it. Zones may move the hour a little.
  const last = until ? until.wall + (until.allDay ? DAY - 1 : until.zone ? DAY / 2 : 0) : Infinity;
  const days = (parts.BYDAY?.split(',') ?? []).map((text) => { const [, place, day] = /^([+-]?\d+)?([A-Z]{2})$/.exec(text.trim()) ?? []; return { place: Number(place ?? 0), day: WEEKDAYS.indexOf(day) }; }).filter(({ day }) => day >= 0);
  const [monthDays, months, places] = [numbers(parts.BYMONTHDAY), numbers(parts.BYMONTH), numbers(parts.BYSETPOS)];
  const first = new Date(start);
  const clock = start % DAY;
  const midnight = start - clock;
  const [year, month, date] = [first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate()];

  const inMonth = (year: number, month: number): number[] => {
    const length = monthLength(year, month);
    const all = Array.from({ length }, (_, index) => Date.UTC(year, month, index + 1));
    if (!days.length) return (monthDays.length ? monthDays.map((day) => day < 0 ? length + day + 1 : day) : [date]).filter((day) => day >= 1 && day <= length).map((day) => all[day - 1]);
    return days.flatMap(({ place, day }) => {
      const same = all.filter((time) => new Date(time).getUTCDay() === day);
      return place ? same.slice(place > 0 ? place - 1 : place, place > 0 ? place : place + 1 || undefined) : same;
    }).filter((time) => !monthDays.length || monthDays.includes(new Date(time).getUTCDate()));
  };
  /** Midnights of one period of the rule. */
  const period = (step: number): [begins: number, days: number[]] | undefined => {
    switch (parts.FREQ) {
      case 'DAILY': { const time = midnight + step * every * DAY; return [time, days.length && !days.some(({ day }) => day === new Date(time).getUTCDay()) ? [] : [time]]; }
      case 'WEEKLY': {
        const begin = Math.max(0, WEEKDAYS.indexOf(parts.WKST ?? 'MO'));
        const monday = midnight - (first.getUTCDay() - begin + 7) % 7 * DAY + step * every * 7 * DAY;
        return [monday, (days.length ? days.map(({ day }) => day) : [first.getUTCDay()]).map((day) => monday + (day - begin + 7) % 7 * DAY)];
      }
      case 'MONTHLY': { const time = Date.UTC(year, month + step * every, 1); const date = new Date(time); return [time, inMonth(date.getUTCFullYear(), date.getUTCMonth())]; }
      case 'YEARLY': return [Date.UTC(year + step * every, 0, 1), (months.length ? months.map((item) => item - 1) : [month]).flatMap((item) => inMonth(year + step * every, item))];
      default: return undefined;
    }
  };
  const found: number[] = [];
  let made = 0;
  for (let step = 0; step < MOST_STEPS; step += 1) {
    const [begins, dates] = period(step) ?? [Infinity, []];
    if (begins > Math.min(to, last)) break;
    const sorted = [...new Set(dates)].filter((time) => !months.length || months.includes(new Date(time).getUTCMonth() + 1)).sort((a, b) => a - b);
    const chosen = places.length ? sorted.filter((_, index) => places.includes(index + 1) || places.includes(index - sorted.length)) : sorted;
    for (const day of chosen) {
      const time = day + clock;
      if (time < start) continue;
      made += 1;
      if (made > count || time > last) return found;
      if (time >= from && time <= to) found.push(time);
    }
  }
  return found;
}

/** Only addresses of known services are opened, because anyone can send an invitation. */
const MEETING_HOSTS = ['meet.google.com', 'teams.microsoft.com', 'teams.live.com', 'zoom.us', 'webex.com', 'whereby.com', 'meet.jit.si', 'discord.gg', 'app.slack.com'];
export function meetingLink(text: string): string | undefined {
  for (const [found] of text.matchAll(/https:\/\/[^\s<>"'\\]+/gi)) {
    try {
      const url = new URL(found.replace(/[).,;]+$/, ''));
      if (!url.username && !url.port && MEETING_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return url.href;
    } catch { /* not an address */ }
  }
  return undefined;
}

const plain = (text: string) => text.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

interface Event { uid: string; title: string; start?: Stamp; end?: Stamp; length?: number; rules: string[]; more: Stamp[]; without: Stamp[]; instead?: Stamp; off: boolean; words: string }

/** Meetings that end after `now`, and start within the next days. */
export function readCalendar(text: string, now: number): Meeting[] {
  const events: Event[] = [];
  let event: Event | undefined;
  let inside = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const [, name, parameters, value] = /^([A-Z-]+)((?:;(?:"[^"]*"|[^:"])*)?):(.*)$/i.exec(line) ?? [];
    if (!name) continue;
    const upper = name.toUpperCase();
    if (upper === 'BEGIN') { if (value.trim() === 'VEVENT') event = { uid: '', title: '', rules: [], more: [], without: [], off: false, words: '' }; else if (event) inside += 1; continue; }
    if (upper === 'END') { if (value.trim() === 'VEVENT') { if (event) events.push(event); event = undefined; inside = 0; } else if (event) inside -= 1; continue; }
    // An alarm inside of an event has names of its own.
    if (!event || inside) continue;
    const stamps = () => value.split(',').flatMap((item) => readStamp(item, parameters) ?? []);
    switch (upper) {
      case 'UID': event.uid = value.trim(); break;
      case 'SUMMARY': event.title = plain(value); break;
      case 'DTSTART': event.start = stamps()[0]; break;
      case 'DTEND': event.end = stamps()[0]; break;
      case 'DURATION': event.length = readDuration(value); break;
      case 'RRULE': event.rules.push(value.trim()); break;
      case 'RDATE': event.more.push(...stamps()); break;
      case 'EXDATE': event.without.push(...stamps()); break;
      case 'RECURRENCE-ID': event.instead = stamps()[0]; break;
      case 'STATUS': event.off ||= value.trim().toUpperCase() === 'CANCELLED'; break;
      case 'LOCATION': case 'DESCRIPTION': case 'URL': case 'X-GOOGLE-CONFERENCE': case 'X-MICROSOFT-SKYPETEAMSMEETINGURL': event.words += ` ${plain(value)}`; break;
    }
  }
  const at = ({ wall, zone }: Stamp) => momentOf(wall, zone);
  // A changed meeting takes the place of the one that the rule makes.
  const changed = new Set(events.flatMap(({ uid, instead }) => instead ? [`${uid}\n${at(instead)}`] : []));
  const meetings: Meeting[] = [];
  for (const { uid, title, start, end, length, rules, more, without, instead, off, words } of events) {
    if (!start || off) continue;
    const lasts = Math.max(0, end ? start.allDay ? end.wall - start.wall : at(end) - at(start) : length ?? (start.allDay ? DAY : 0));
    const walls = instead || !rules.length ? [start.wall] : rules.flatMap((rule) => occurrences(start.wall, rule, now - lasts - 2 * DAY, now + AHEAD + DAY));
    const starts = [...walls.map((wall) => momentOf(wall, start.zone)), ...(instead ? [] : more.map(at))];
    const skipped = new Set(without.map(at));
    const link = meetingLink(words);
    for (const moment of new Set(starts)) {
      if (moment + lasts <= now && !(lasts === 0 && moment > now) || moment > now + AHEAD) continue;
      if (!instead && (skipped.has(moment) || changed.has(`${uid}\n${moment}`))) continue;
      meetings.push({ title: title || t('Bez tytułu'), start: moment, end: moment + lasts, allDay: start.allDay, ...(link ? { link } : {}) });
    }
  }
  return meetings.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Reading a long calendar takes a while, so it is done once for a text and an hour. */
const known = new Map<string, { hour: number; meetings: Meeting[] }>();
function meetingsOf(text: string, now: number): Meeting[] {
  const hour = Math.floor(now / 3_600_000);
  const kept = known.get(text);
  if (kept?.hour === hour) return kept.meetings;
  const meetings = readCalendar(text, hour * 3_600_000);
  if (known.size > 8) known.clear();
  known.set(text, { hour, meetings });
  return meetings;
}

/** The one that matters now: the one that goes on, or the next one. */
export function currentMeeting(meetings: Meeting[], now: number): Meeting | undefined {
  const left = meetings.filter(({ start, end }) => end > now || start > now);
  const timed = left.filter(({ allDay }) => !allDay);
  const next = timed.find(({ start }) => start > now);
  const running = timed.filter(({ start }) => start <= now).pop();
  if (running && !(next && next.start - now <= NEXT_FIRST)) return running;
  return next ?? left.find(({ allDay, start }) => allDay && start <= now) ?? left[0];
}

export type CalendarFeed = { at: number; text: string } | undefined;
export function calendarMeeting(feeds: CalendarFeed[], now: number): Meeting | undefined {
  return currentMeeting(feeds.flatMap((feed) => feed && now - feed.at < TOO_OLD ? meetingsOf(feed.text, now) : []).sort((a, b) => a.start - b.start), now);
}

const isCalendar = (feed: CalendarFeed) => feed !== undefined && /^\s*BEGIN:VCALENDAR/i.test(feed.text);
const hourOf = (time: number, half: boolean) => new Date(time).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: half });

/** `feeds` has something missing until the first answer of each calendar. */
export function calendarWidget(feeds: CalendarFeed[], now: number, half = false): Widget {
  const name = t('Kalendarz');
  if (!feeds.some(isCalendar)) return { label: name, value: '–', ...(feeds.some(Boolean) ? { detail: t('Zły adres') } : {}), oneLine: true };
  if (feeds.every((feed) => !feed || now - feed.at >= TOO_OLD)) return { label: name, value: '–', detail: t('Brak danych'), oneLine: true };
  const meeting = calendarMeeting(feeds, now);
  if (!meeting) return { label: name, value: t('Wolne'), detail: t('ten tydzień'), oneLine: true };
  const { title, start, end, allDay } = meeting;
  const today = new Date(now).toDateString();
  const day = new Date(start).toDateString() === today ? '' : new Date(start).toDateString() === new Date(now + DAY).toDateString() ? t('jutro') : new Date(start).toLocaleDateString(locale(), { weekday: 'long' });
  const shown = { label: title, state: true, oneLine: true } as const;
  if (allDay) return { ...shown, value: start <= now ? t('Dziś') : new Date(start).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }), detail: t('cały dzień') };
  if (start <= now) {
    const left = Math.ceil((end - now) / MINUTE);
    return { ...shown, value: left < 60 ? `${left}` : hourOf(end, half), detail: left < 60 ? t('min do końca') : t('trwa do'), fraction: (now - start) / Math.max(1, end - start) };
  }
  const left = Math.ceil((start - now) / MINUTE);
  if (left < 60) return { ...shown, value: String(left), detail: t('min do startu'), more: hourOf(start, half), fraction: left / 60, alert: start - now <= SOON };
  return { ...shown, value: hourOf(start, half), detail: day || t('za {0} h', Math.round(left / 60)) };
}
