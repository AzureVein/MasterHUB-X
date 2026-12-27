import { currentLanguage, t } from './i18n.ts';
import type { Source } from './feeds.ts';
import type { Widget } from './widgets.ts';

/** What the user has chosen, kept in one text with a line for each part. */
export interface WeatherSettings { place: string; latitude: string; longitude: string; fahrenheit: boolean; view: WeatherView }
export type WeatherView = 'now' | 'today' | 'tomorrow' | 'rain';
export const WEATHER_VIEWS: [WeatherView, string][] = [['now', 'Teraz'], ['today', 'Dziś'], ['tomorrow', 'Jutro'], ['rain', 'Opady']];
export type WeatherIcon = 'sun' | 'moon' | 'cloudSun' | 'cloudMoon' | 'cloud' | 'fog' | 'rain' | 'showers' | 'snow' | 'storm';

export function weatherParts(param = ''): WeatherSettings {
  const [place = '', latitude = '', longitude = '', unit, view] = param.split('\n').map((line) => line.trim());
  return { place, latitude, longitude, fahrenheit: unit === 'F', view: WEATHER_VIEWS.find(([id]) => id === view)?.[0] ?? 'now' };
}
export const weatherText = ({ place, latitude, longitude, fahrenheit, view }: WeatherSettings) => [place, latitude, longitude, fahrenheit ? 'F' : 'C', view].join('\n');
/** The next one after a press. */
export const nextView = (view: WeatherView): WeatherView => WEATHER_VIEWS[(WEATHER_VIEWS.findIndex(([id]) => id === view) + 1) % WEATHER_VIEWS.length][0];

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const SEARCH = 'https://geocoding-api.open-meteo.com/v1/search';
/** The service has new numbers every 15 minutes. */
const EVERY = 20;
/** An older answer says too little about the weather now. */
const TOO_OLD = 3 * 3_600_000;
const HOUR = 3_600_000;
const RAIN_HOURS = 12;

/** The place is rounded to about a kilometer. */
const rounded = (text: string) => (Math.round(Number(text) * 100) / 100).toString();
export function weatherSource(param?: string): Source | undefined {
  const { latitude, longitude, fahrenheit } = weatherParts(param);
  if (!latitude || !longitude || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) return undefined;
  return { every: EVERY, address: `${FORECAST}?latitude=${rounded(latitude)}&longitude=${rounded(longitude)}&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&timeformat=unixtime&forecast_days=3${fahrenheit ? '&temperature_unit=fahrenheit' : ''}` };
}

export interface Place { name: string; /** Region and country, to tell apart places with one name. */ where: string; latitude: number; longitude: number }
export const searchAddress = (name: string) => `${SEARCH}?name=${encodeURIComponent(name.trim())}&count=8&format=json&language=${currentLanguage()}`;
export function readPlaces(text: string): Place[] {
  const { results } = JSON.parse(text) as { results?: Record<string, unknown>[] };
  return (Array.isArray(results) ? results : []).filter((item) => typeof item.name === 'string' && typeof item.latitude === 'number' && typeof item.longitude === 'number')
    .map(({ name, admin1, country, latitude, longitude }) => ({ name: name as string, where: [admin1, country].filter((part) => typeof part === 'string' && part).join(', '), latitude: latitude as number, longitude: longitude as number }));
}

/** Codes of the World Meteorological Organization. */
export function condition(code: number, day = true): [name: string, icon: WeatherIcon] {
  if (code === 0) return [day ? t('Słonecznie') : t('Bezchmurnie'), day ? 'sun' : 'moon'];
  if (code <= 2) return [t('Nieco chmur'), day ? 'cloudSun' : 'cloudMoon'];
  if (code === 3) return [t('Pochmurno'), 'cloud'];
  if (code <= 48) return [t('Mgła'), 'fog'];
  if (code <= 57) return [t('Mżawka'), 'rain'];
  if (code <= 67) return [t('Deszcz'), 'rain'];
  if (code <= 77 || code === 85 || code === 86) return [t('Śnieg'), 'snow'];
  if (code <= 82) return [t('Ulewa'), 'showers'];
  return [t('Burza'), 'storm'];
}

interface Forecast { current: { temperature_2m: number; apparent_temperature: number; weather_code: number; is_day: number }; hourly: { time: number[]; precipitation_probability: (number | null)[] }; daily: { time: number[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[] } }
/** The same text is read many times a minute. */
const known = new Map<string, Forecast | null>();
function readForecast(text: string): Forecast | null {
  const kept = known.get(text);
  if (kept !== undefined) return kept;
  let read: Forecast | null = null;
  try {
    const data = JSON.parse(text) as Forecast;
    if (typeof data.current?.temperature_2m === 'number' && Array.isArray(data.daily?.time) && Array.isArray(data.hourly?.time)) read = data;
  } catch { /* not a forecast */ }
  if (known.size > 20) known.clear();
  known.set(text, read);
  return read;
}

const degrees = (value: number) => String(Math.round(value)).replace(/^-0$/, '0').replace('-', '−');

/** `feed` is missing until the first answer. */
export function weatherWidget(param: string | undefined, feed: { at: number; text: string } | undefined, now: number, chosen?: WeatherView): Widget {
  const { place, view: usual } = weatherParts(param);
  const view = chosen ?? usual;
  const name = t(WEATHER_VIEWS.find(([id]) => id === view)![1]);
  const data = feed && now - feed.at < TOO_OLD ? readForecast(feed.text) : null;
  if (!data) return { label: place || t('Pogoda'), value: '–', ...(feed ? { detail: t('Brak danych') } : {}), oneLine: true };
  const { current, daily, hourly } = data;
  if (view === 'now') {
    const [detail, icon] = condition(current.weather_code, current.is_day !== 0);
    return { label: place, value: `${degrees(current.temperature_2m)}°`, detail, more: t('odczuwalna {0}°', degrees(current.apparent_temperature)), icon, oneLine: true };
  }
  if (view === 'rain') {
    const next = hourly.time.map((time, index) => ({ time: time * 1000, chance: hourly.precipitation_probability[index] ?? 0 })).filter(({ time }) => time > now - HOUR && time < now + RAIN_HOURS * HOUR);
    if (!next.length) return { label: name, value: '–', state: true, oneLine: true };
    const most = next.reduce((best, item) => item.chance > best.chance ? item : best);
    return { label: name, value: String(most.chance), unit: '%', detail: most.chance < 10 ? t('sucho') : most.time <= now ? t('teraz') : t('ok. {0}:00', new Date(most.time).getHours()), more: place, fraction: most.chance / 100, state: true, oneLine: true };
  }
  const today = Math.max(0, daily.time.filter((time) => time * 1000 <= now).length - 1);
  const day = today + (view === 'tomorrow' ? 1 : 0);
  if (daily.time[day] === undefined) return { label: name, value: '–', state: true, oneLine: true };
  const [detail, icon] = condition(daily.weather_code[day]);
  return { label: name, value: `${degrees(daily.temperature_2m_max[day])}/${degrees(daily.temperature_2m_min[day])}°`, detail, more: place, icon, state: true, oneLine: true };
}
