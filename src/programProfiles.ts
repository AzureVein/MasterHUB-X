import { t } from './i18n.ts';
import { ROOT_PAGE } from './keyPages.ts';
import { programName } from './model.ts';
import type { Profile } from './types.ts';

const PROGRAM_LIMIT = 32;

/** A rule for a window instead of a program. A file name cannot contain a colon. */
const TITLE = 'title:';
/** A rule for the time of a call in any program. It wins with the others. */
export const CALL = 'call:';
export const TITLE_LIMIT = 60;
export const titleKey = (text: string) => `${TITLE}${text.trim().replace(/\s+/g, ' ').slice(0, TITLE_LIMIT)}`;
export const titleOf = (key: string): string | null => key.startsWith(TITLE) ? key.slice(TITLE.length) : null;
export const ruleName = (key: string) => { if (key === CALL) return t('Rozmowa'); const title = titleOf(key); return title === null ? programName(key) : t('okno „{0}”', title); };
export const sameKey = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** File names in lower case, as the watcher of the active program sends them, and parts of titles. */
export function readPrograms(raw: unknown): string[] {
  const names = (Array.isArray(raw) ? raw : []).filter((item): item is string => typeof item === 'string').map((item) => { const title = titleOf(item); return title === null ? item.toLowerCase() : titleKey(title); });
  return names.filter((name, index) => (name === CALL || titleOf(name) || /^[^\\/:*?"<>|]+\.exe$/.test(name)) && names.findIndex((other) => sameKey(other, name)) === index).slice(0, PROGRAM_LIMIT);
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
  .sort((a, b) => Number(b.program === CALL) - Number(a.program === CALL) || Number(titleOf(a.program) !== null) - Number(titleOf(b.program) !== null) || a.program.localeCompare(b.program));

/** The rule for what is in front. A title says more than a program, and a longer one says more than a shorter one. */
export function matchRule(profiles: Profile[], program: string, title: string, call = false): { owner: Profile; key: string } | undefined {
  const talks = call && profiles.find(({ programs }) => programs.includes(CALL));
  if (talks) return { owner: talks, key: CALL };
  const shown = title.toLowerCase();
  const titles = profiles.flatMap((owner) => owner.programs.filter((key) => { const text = titleOf(key); return text && shown.includes(text.toLowerCase()); }).map((key) => ({ owner, key })));
  if (titles.length) return titles.reduce((best, item) => item.key.length > best.key.length ? item : best);
  const owner = profiles.find((profile) => profile.programs.includes(program));
  return owner && { owner, key: program };
}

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
export function followProgram(profiles: Profile[], place: Place, auto: AutoProfile | null, program: string, title = '', call = false): { place: Place; auto: AutoProfile | null } {
  const current = auto?.chosen === place.activeId ? auto : null;
  const before = current && profiles.some(({ id }) => id === current.before.activeId) ? current.before : place;
  const match = matchRule(profiles, program, title, call);
  if (!match) {
    const home = current && profiles.find((profile) => profile.isDefault);
    return { place: home && home.id !== before.activeId ? { activeId: home.id, page: ROOT_PAGE } : before, auto: null };
  }
  const { owner } = match;
  const page = pageOf(owner, match.key);
  // The user may have opened another page of the same profile.
  if (page === undefined && current?.page === undefined && owner.id === place.activeId) return { place, auto: current };
  if (page === undefined && owner.id === before.activeId) return { place: before, auto: null };
  const next = { activeId: owner.id, page: page ?? ROOT_PAGE };
  if (!current && next.activeId === place.activeId && next.page === place.page) return { place, auto: null };
  return { place: next, auto: { chosen: owner.id, page, before } };
}
