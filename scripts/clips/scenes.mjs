import { film } from './film.mjs';
import { computer } from './scenes-computer.mjs';
import { programs } from './scenes-programs.mjs';

/** Every clip by the name of its file. */
export const SCENES = { film: { shows: [], play: film }, ...computer, ...programs };
