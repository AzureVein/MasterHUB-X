import type { Profile } from './types.ts';

const PROGRAM_LIMIT = 32;

/** File names in lower case, as the watcher of the active program sends them. */
export function readPrograms(raw: unknown): string[] {
  const names = (Array.isArray(raw) ? raw : []).filter((item): item is string => typeof item === 'string').map((item) => item.toLowerCase());
  return [...new Set(names)].filter((name) => /^[^\\/:*?"<>|]+\.exe$/.test(name)).slice(0, PROGRAM_LIMIT);
}

/** A program can choose only one profile, so it is taken away from the others. */
export const assignPrograms = (profiles: Profile[], id: string, programs: string[]): Profile[] => profiles.map((profile) => {
  if (profile.id === id) return { ...profile, programs: readPrograms(programs) };
  const kept = profile.programs.filter((name) => !programs.includes(name));
  return kept.length === profile.programs.length ? profile : { ...profile, programs: kept };
});

/** `chosen` was activated by a program, and `before` was active until then. */
export interface AutoProfile { chosen: string; before: string }

/** What to do when another program is in front. A profile that the user has chosen stays until a program with its own profile comes. */
export function followProgram(profiles: Profile[], activeId: string, auto: AutoProfile | null, program: string): { activeId: string; auto: AutoProfile | null } {
  const current = auto?.chosen === activeId ? auto : null;
  const owner = profiles.find((profile) => profile.programs.includes(program));
  if (owner) return owner.id === activeId ? { activeId, auto: current } : { activeId: owner.id, auto: { chosen: owner.id, before: current?.before ?? activeId } };
  return { activeId: current && profiles.some(({ id }) => id === current.before) ? current.before : activeId, auto: null };
}
