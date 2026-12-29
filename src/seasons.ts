import type { SceneId } from './types.ts';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** Whole months of the northern half of the world. */
const MONTHS: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
export const SEASON_TITLES: Record<Season, string> = { spring: 'Na wiosnę', summer: 'Na lato', autumn: 'Na jesień', winter: 'Na zimę' };
export const SEASON_SCENES: Record<Season, SceneId[]> = {
  spring: ['sakura', 'koi'], summer: ['summer', 'reef', 'dunes', 'koi'], autumn: ['storm', 'grove', 'hearth'], winter: ['frost', 'hearth', 'ice', 'north'],
};
export const seasonOf = (date: Date): Season => MONTHS[date.getMonth()];
