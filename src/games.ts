import { currentLanguage } from './i18n.ts';
import type { InstalledGame } from './lib.ts';
import type { ProgramSet } from './programSets.ts';
import SETS from './gameSets.json' with { type: 'json' };

/**
 * Keys of popular games as they are set at first. They come from HubDeck, see THIRD_PARTY_NOTICES.md.
 * The first set fits every game.
 */
export const GAME_SETS: ProgramSet[] = SETS;
const [ANY_GAME, ...KNOWN] = GAME_SETS;
export const KNOWN_GAMES = KNOWN;

/** The keys that this game is known for, or the usual ones. */
export function setOfGame({ name, program }: Pick<InstalledGame, 'name' | 'program'>): ProgramSet {
  const known = KNOWN.find(({ exes }) => program && exes.includes(program));
  return known ?? { ...ANY_GAME, pl: name, en: name, exes: program ? [program] : [] };
}

/** The last played one is the first. The others follow by name. */
export const inOrderOfPlay = (games: InstalledGame[]) => [...games].sort((a, b) => b.played - a.played || a.name.localeCompare(b.name, currentLanguage()));
