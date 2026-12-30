import type { CloudService } from './lib.ts';
import type { Macro, Profile, Rule, Theme } from './types.ts';

/**
 * Decides what goes to and comes from the cloud account of the user. Every computer works with its own data and only compares it with the files there.
 * The idea of files that are common to several computers comes from HubDeck (https://github.com/Przemotar/hubdeck, MIT license, see THIRD_PARTY_NOTICES.md).
 */

/** The service that the user has chosen on this computer, and how everything was when this computer and the cloud were last the same. */
export interface SharedSetup { cloud: CloudService | ''; /** `p:`, `m:` or `t:` with an id, or `settings` and `rules`, and the mark of its content. */ seen: Record<string, string>; /** Profiles that the user has deleted here. */ removed: string[] }

/** What one file holds, already read by this version. */
export interface Bundle { profile: Profile; macros: Macro[]; themes: Theme[] }
export interface Mine { profiles: Profile[]; macros: Macro[]; themes: Theme[] }

/** The same content gives the same text, whatever the order of its fields. */
const inOrder = (value: unknown): unknown => Array.isArray(value) ? value.map(inOrder) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, inOrder(item)])) : value;
export function markOf(value: unknown): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of JSON.stringify(inOrder(value))) {
    const code = char.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(16).padStart(8, '0')}${(a >>> 0).toString(16).padStart(8, '0')}`;
}
/** Which profile is the usual one is a matter of each computer. */
export const markOfBundle = ({ profile: { isDefault: _, turns: __, skin: ___, ...profile }, macros, themes }: Bundle) => markOf([profile, ...[macros, themes].map((items) => [...items].sort((a, b) => a.id < b.id ? -1 : 1))]);

export interface Plan {
  /** Profiles whose files are written. */
  write: string[];
  /** Profiles that come from the cloud. */
  take: string[];
  /** Changed in both places. The one from here stays under another name. */
  both: string[];
  /** Deleted on another computer. */
  drop: string[];
  /** Deleted here, so the file goes and the others are told. */
  tell: string[];
  /** The mark of a deletion that is no longer true. */
  revive: string[];
}

interface Sides { here: Record<string, string>; there: Record<string, string>; /** Ids of files that cannot be read now. They wait. */ unread: string[]; gone: string[] }

export function planShared({ here, there, unread, gone }: Sides, { seen, removed }: Pick<SharedSetup, 'seen' | 'removed'>): Plan {
  const plan: Plan = { write: [], take: [], both: [], drop: [], tell: [], revive: [] };
  for (const id of new Set([...Object.keys(here), ...Object.keys(there)])) {
    if (unread.includes(id)) continue;
    const [mine, theirs, before] = [here[id], there[id], seen[`p:${id}`]];
    const isGone = gone.includes(id);
    if (mine && theirs) {
      if (mine === theirs) continue;
      if (theirs === before) plan.write.push(id);
      else if (mine === before) plan.take.push(id);
      else plan.both.push(id);
    } else if (mine) {
      // A missing file alone deletes nothing: the user may have emptied the account.
      if (isGone && mine === before) plan.drop.push(id);
      else { plan.write.push(id); if (isGone) plan.revive.push(id); }
    } else if (removed.includes(id) && theirs === before) plan.tell.push(id);
    else plan.take.push(id);
  }
  return plan;
}

export interface Merged extends Mine { /** The profiles that are left, by the ids that they had. */ renamed: Record<string, string> }

/**
 * Puts the profiles from the cloud among those of this computer. What was changed here as well gets another id and stays,
 * and the profiles of this computer still lead to it.
 */
export function mergeShared(mine: Mine, plan: Pick<Plan, 'take' | 'both' | 'drop'>, bundles: Record<string, Bundle>, seen: SharedSetup['seen'], { copyName, newId }: { copyName: (name: string) => string; newId: () => string }): Merged {
  const coming = [...plan.take, ...plan.both].flatMap((id) => bundles[id] ?? []);
  const renamed: Record<string, string> = {};
  const join = <T extends { id: string; name: string }>(kind: 'm' | 't', own: T[], added: T[]): { items: T[]; moved: Map<string, string> } => {
    const moved = new Map<string, string>();
    const items = [...own];
    for (const item of added) {
      const index = items.findIndex(({ id }) => id === item.id);
      if (index < 0) { items.push(item); continue; }
      const [old, before] = [own.find(({ id }) => id === item.id), seen[`${kind}:${item.id}`]];
      if (old && !moved.has(item.id) && markOf(old) !== markOf(item) && markOf(old) !== before) {
        const copy = { ...old, id: newId(), name: copyName(old.name) };
        moved.set(item.id, copy.id);
        items.push(copy);
      }
      items[index] = item;
    }
    return { items, moved };
  };
  const macros = join('m', mine.macros, coming.flatMap((bundle) => bundle.macros));
  const themes = join('t', mine.themes, coming.flatMap((bundle) => bundle.themes));
  const theme = <T extends string | undefined>(id: T): T => (id && themes.moved.get(id) as T) || id;
  const follow = (profile: Profile): Profile => {
    if (!macros.moved.size && !themes.moved.size) return profile;
    let text = JSON.stringify(profile);
    for (const [from, to] of macros.moved) text = text.replaceAll(`"param":${JSON.stringify(from)}`, () => `"param":${JSON.stringify(to)}`);
    const next = JSON.parse(text) as Profile;
    return { ...next, theme: theme(next.theme), ...(next.homeTheme ? { homeTheme: theme(next.homeTheme) } : {}), pages: next.pages.map((page) => page.theme ? { ...page, theme: theme(page.theme) } : page) };
  };
  const profiles = mine.profiles.flatMap((profile): Profile[] => {
    const { id } = profile;
    if (plan.drop.includes(id)) return [];
    const theirs = plan.take.includes(id) || plan.both.includes(id) ? bundles[id]?.profile : undefined;
    if (!theirs) return [follow(profile)];
    const next = { ...theirs, isDefault: profile.isDefault };
    if (!plan.both.includes(id)) return [next];
    // The program follows only one of them.
    renamed[id] = newId();
    return [next, { ...follow(profile), id: renamed[id], name: copyName(profile.name), programs: [], programPages: {}, isDefault: undefined }];
  });
  const added = plan.take.filter((id) => !mine.profiles.some((profile) => profile.id === id)).flatMap((id) => bundles[id]?.profile ?? []).map((profile) => ({ ...profile, isDefault: undefined }));
  return { profiles: [...profiles, ...added], macros: macros.items, themes: themes.items, renamed };
}

/** Settings and rules lie in one file, and each of them is compared on its own. */
export type Side = 'same' | 'write' | 'take' | 'both';
export function planPart(mine: string, theirs: string | undefined, before: string | undefined): Side {
  if (theirs === undefined || theirs === before) return mine === theirs ? 'same' : 'write';
  return mine === theirs ? 'same' : mine === before ? 'take' : 'both';
}

/** Those from the cloud, and those that only this computer has. A rule that was changed in both places is taken from the cloud. */
export const joinRules = (mine: Rule[], theirs: Rule[]): Rule[] => [...theirs, ...mine.filter(({ id }) => !theirs.some((rule) => rule.id === id))];

/** How things are when both sides are the same. */
export function seenNow(bundles: Bundle[]): SharedSetup['seen'] {
  return Object.fromEntries(bundles.flatMap((bundle) => [[`p:${bundle.profile.id}`, markOfBundle(bundle)], ...bundle.macros.map((item) => [`m:${item.id}`, markOf(item)]), ...bundle.themes.map((item) => [`t:${item.id}`, markOf(item)])]));
}
