import { ROOT_PAGE } from './keyPages.ts';
import type { Profile } from './types.ts';

const PROGRAM_LIMIT = 32;

/** File names in lower case, as the watcher of the active program sends them. */
export function readPrograms(raw: unknown): string[] {
  const names = (Array.isArray(raw) ? raw : []).filter((item): item is string => typeof item === 'string').map((item) => item.toLowerCase());
  return [...new Set(names)].filter((name) => /^[^\\/:*?"<>|]+\.exe$/.test(name)).slice(0, PROGRAM_LIMIT);
}

const hasPage = (profile: Profile, page: string) => page === ROOT_PAGE || profile.pages.some(({ id }) => id === page);

export function readProgramPages(raw: unknown, profile: Profile): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).filter(([program, page]) => profile.programs.includes(program) && typeof page === 'string' && hasPage(profile, page)));
}

/** What happens when the program comes to the front. Without a page only the profile matters. */
export interface ProgramRule { program: string; profileId: string; page?: string }

function pageOf(profile: Profile, program: string): string | undefined {
  const page = profile.programPages[program];
  return page !== undefined && hasPage(profile, page) ? page : undefined;
}

/** By name, so that a changed rule stays in its place. */
export const listRules = (profiles: Profile[]): ProgramRule[] => profiles
  .flatMap((profile) => profile.programs.map((program) => ({ program, profileId: profile.id, page: pageOf(profile, program) })))
  .sort((a, b) => a.program.localeCompare(b.program));

export const removeRule = (profiles: Profile[], program: string): Profile[] => profiles.map((profile) => {
  if (!profile.programs.includes(program)) return profile;
  const { [program]: _, ...programPages } = profile.programPages;
  return { ...profile, programs: profile.programs.filter((name) => name !== program), programPages };
});

/** A program has one rule, so the previous one is replaced. */
export const setRule = (profiles: Profile[], { program, profileId, page }: ProgramRule): Profile[] => removeRule(profiles, program).map((profile) => profile.id !== profileId ? profile
  : { ...profile, programs: readPrograms([...profile.programs, program]), programPages: page === undefined ? profile.programPages : { ...profile.programPages, [program]: page } });

export interface Place { activeId: string; page: string }
/** `chosen` was activated by a program, on `page` if the rule has one. `before` was open until then. */
export interface AutoProfile { chosen: string; page?: string; before: Place }

/** What to do when another program is in front. A profile that the user has chosen stays until a program with its own rule comes. */
export function followProgram(profiles: Profile[], place: Place, auto: AutoProfile | null, program: string): { place: Place; auto: AutoProfile | null } {
  const current = auto?.chosen === place.activeId ? auto : null;
  const before = current && profiles.some(({ id }) => id === current.before.activeId) ? current.before : place;
  const owner = profiles.find((profile) => profile.programs.includes(program));
  if (!owner) return { place: before, auto: null };
  const page = pageOf(owner, program);
  // The user may have opened another page of the same profile.
  if (page === undefined && current?.page === undefined && owner.id === place.activeId) return { place, auto: current };
  if (page === undefined && owner.id === before.activeId) return { place: before, auto: null };
  const next = { activeId: owner.id, page: page ?? ROOT_PAGE };
  if (!current && next.activeId === place.activeId && next.page === place.page) return { place, auto: null };
  return { place: next, auto: { chosen: owner.id, page, before } };
}
