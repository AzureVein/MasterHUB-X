import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faBolt } from '@fortawesome/free-solid-svg-icons/faBolt';
import { faCloud } from '@fortawesome/free-solid-svg-icons/faCloud';
import { faCloudMoon } from '@fortawesome/free-solid-svg-icons/faCloudMoon';
import { faCloudRain } from '@fortawesome/free-solid-svg-icons/faCloudRain';
import { faCloudShowersHeavy } from '@fortawesome/free-solid-svg-icons/faCloudShowersHeavy';
import { faCloudSun } from '@fortawesome/free-solid-svg-icons/faCloudSun';
import { faMoon } from '@fortawesome/free-solid-svg-icons/faMoon';
import { faSmog } from '@fortawesome/free-solid-svg-icons/faSmog';
import { faSnowflake } from '@fortawesome/free-solid-svg-icons/faSnowflake';
import { faSun } from '@fortawesome/free-solid-svg-icons/faSun';
import type { WeatherIcon } from './weather.ts';

const shape = ({ icon: [width, height, , , path] }: IconDefinition, color: string) => ({ width, height, path: Array.isArray(path) ? path.join(' ') : path, color });
const [GOLD, SILVER, GREY, BLUE, ICE] = ['#ffc94d', '#c9d2ff', '#b7bdcc', '#6bb8ff', '#bfe6ff'];

export const WEATHER_ICONS: Record<WeatherIcon, ReturnType<typeof shape>> = {
  sun: shape(faSun, GOLD), moon: shape(faMoon, SILVER), cloudSun: shape(faCloudSun, GOLD), cloudMoon: shape(faCloudMoon, SILVER), cloud: shape(faCloud, GREY),
  fog: shape(faSmog, GREY), rain: shape(faCloudRain, BLUE), showers: shape(faCloudShowersHeavy, BLUE), snow: shape(faSnowflake, ICE), storm: shape(faBolt, GOLD),
};
