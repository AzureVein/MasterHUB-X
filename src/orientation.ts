import type { ModuleId, Orientation, Profile } from './types.ts';

/** Clockwise, in degrees. On its left side the base is turned counterclockwise, as its marks show. */
const TURNS: Record<Orientation, number> = { landscape: 0, portrait: 270, portraitRight: 90, flipped: 180, auto: 0 };

export const isOrientation = (value: unknown): value is Orientation => typeof value === 'string' && Object.hasOwn(TURNS, value);
export const baseTurn = (profile: Pick<Profile, 'orientation'>): number => TURNS[profile.orientation];

/** How far the module is turned from its usual position, as the user sees it. */
export const turnOf = (profile: Pick<Profile, 'orientation' | 'turns'>, id: ModuleId): number => profile.turns?.[id] ?? baseTurn(profile);

/** The profile as it looks on the real base. The base reports only its left side (`upright`), so a position chosen by hand always wins. */
export function alignToBase(profile: Profile, devices: { id: string; place?: { turn: number } | null }[], upright: boolean | null): Profile {
  const orientation = profile.orientation === 'auto' ? upright ? 'portrait' : 'landscape' : profile.orientation;
  const turns = Object.fromEntries(devices.flatMap(({ id, place }) => place ? [[id, (place.turn + TURNS[orientation]) % 360]] : []));
  return { ...profile, orientation, turns };
}
