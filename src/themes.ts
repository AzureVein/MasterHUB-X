import { isDial } from './units.ts';
import { changeLook } from './looks.ts';
import { ROOT_PAGE } from './keyPages.ts';
import { NIGHT_TRAIL } from './nightTrail.ts';
import { DEFAULT_LIGHT } from './moduleLights.ts';
import { EFFECT, LIGHT_IDS } from './light.ts';
import { freeName } from './names.ts';
import { t } from './i18n.ts';
import { isMenuSlot, lookKey } from './dialMenu.ts';
import { SCENES, SCENE_GROUPS, SCENE_IDS, newScene } from './scenes.ts';
import { SEASON_SCENES, SEASON_TITLES, type Season } from './seasons.ts';
import type { Backdrop, Gesture, KeyLook, KeyPage, KeyStyle, Light, Profile, Scene, SceneId, Skin, Theme, ThemePart } from './types.ts';

/**
 * A theme is the look of all screens and lights at once. It lies under what the user has changed on a single key.
 * A part that is turned off comes from the general theme of the profile, so a page may change its background alone.
 */
export const THEME_PARTS: ThemePart[] = ['background', 'keys', 'dial', 'lights'];
export const ALL_PARTS: Theme['parts'] = { background: true, keys: true, dial: true, lights: true };
export const NO_BACKDROP: Backdrop = { kind: 'none', color: '#2a2150', color2: '#0d0b18', angle: 135, shade: 35 };
export const BASIC = 'basic';

const allLights = (light: Partial<Light>): Record<string, Light> => Object.fromEntries(LIGHT_IDS.map((id) => [id, { ...DEFAULT_LIGHT, ...light }]));
const ready = (id: string, name: string, keys: KeyStyle, background: Partial<Backdrop>, light?: Partial<Light>): Theme =>
  ({ id, name, parts: ALL_PARTS, background: { ...NO_BACKDROP, ...background }, keys, dial: { same: true, background: NO_BACKDROP }, lights: light ? allLights(light) : {} });
const flow = (color: string, color2: string): Partial<Light> => ({ effect: EFFECT.gradient, color, color2 });
const two = (color: string, color2: string): Partial<Backdrop> => ({ kind: 'gradient', color, color2 });

/** Percent of black that keeps the icons readable. Bright scenes need more. */
const SHADES: Partial<Record<SceneId, number>> = { garage: 24, metro: 14, station: 14, clock: 40, hearth: 22, hole: 34, sakura: 30, koi: 26, lamp: 26, tokyo: 30, north: 28, ice: 34, summer: 26, storm: 16, reef: 26, grove: 24, dunes: 30, frost: 34, time: 0, graph: 10 };
/** The basic theme changes nothing: the modules keep their own light. Colors of the gradients come from HubDeck (THIRD_PARTY_NOTICES.md). */
export const READY_THEMES: Theme[] = [
  ready(BASIC, 'Podstawowy', {}, {}),
  ready('night', 'Nocny szlak', { round: true, color: '#ffffff' }, { kind: 'image', image: NIGHT_TRAIL, shade: 30, placing: { ratio: 2 } }, flow('#5030ff', '#ff5a20')),
  ready('color', 'Kolorowe ikony', { filled: true }, {}, { color: '#8c40ff' }),
  ready('neon', 'Neon', { round: true, filled: true, color: '#ffffff' }, two('#6a3fd8', '#e0457b'), { color: '#ff0090' }),
  ready('forest', 'Las', { round: true, filled: true, color: '#ffffff' }, two('#0f766e', '#22c55e'), { color: '#00ff30' }),
  ready('ember', 'Żar', { round: true, filled: true, color: '#ffffff' }, two('#f59e0b', '#c2410c'), flow('#ffa000', '#ff2000')),
  ready('deep', 'Noc', { round: true, color: '#e6ebff', textColor: '#e6ebff' }, two('#1e3a8a', '#0b1020'), { color: '#2050ff' }),
  ready('gold', 'Złota ramka', { round: true, frame: '#f5c542', color: '#f5c542' }, { kind: 'color', color: '#1b1a20' }, { color: '#ffa800' }),
  ready('violet', 'Fioletowa ramka', { round: true, frame: '#7c5cff', color: '#c9b8ff' }, { kind: 'color', color: '#15121f' }, { color: '#7030ff' }),
  ...SCENE_IDS.map((id) => { const scene = newScene(id); return { ...ready(`scene-${id}`, SCENES[id][0], { round: true, color: '#ffffff', textColor: '#ffffff' }, { kind: 'scene', shade: SHADES[id] ?? 20, scene }), lights: allLights({ effect: scene.music ? EFFECT.music : EFFECT.gradient, color: scene.color, color2: scene.color2 }) }; }),
];
/** Raised when ready themes come with a new version, so that they are added once and may be removed for good. */
export const THEME_SET = 3;
const FIRST_SCENES = SCENE_GROUPS[2][1];
const THIRD_SCENES: SceneId[] = ['storm', 'reef', 'grove', 'dunes', 'frost'];
const setOfScene = (id: SceneId) => FIRST_SCENES.includes(id) ? 1 : THIRD_SCENES.includes(id) ? 3 : 2;
/** `had` is the number of the set that the user already has. */
export const addedThemes = (themes: Theme[], had = 0): Theme[] => [...themes, ...READY_THEMES.filter(({ id, background: { kind, scene } }) => kind === 'scene' && scene && had < setOfScene(scene.id) && !themes.some((theme) => theme.id === id))];
/** Themes that suit the season stand first, then the ones without a moving scene, then the scenes in their groups. */
export const themeGroups = (all: Theme[], season?: Season): [name: string, themes: Theme[]][] => {
  const now = season ? SEASON_SCENES[season].flatMap((scene) => all.find(({ id }) => id === `scene-${scene}`) ?? []) : [];
  const themes = all.filter((theme) => !now.includes(theme));
  const groupOf = ({ id }: Theme) => SCENE_GROUPS.findIndex(([, ids]) => ids.some((scene) => id === `scene-${scene}`));
  return [...(now.length ? [[SEASON_TITLES[season!], now] as [string, Theme[]]] : []), ...[-1, 0, 1, 2].map((group): [string, Theme[]] => [group < 0 ? '' : SCENE_GROUPS[group][0], themes.filter((theme) => groupOf(theme) === group)]).filter(([, list]) => list.length)];
};
/** The lights in the colors of the scene. With music they beat together with it. */
export const lightsOfScene = ({ color, color2, music }: Scene): Theme['lights'] => allLights({ ...flow(color, color2), ...(music ? { effect: EFFECT.music } : {}) });
export const readyTheme = (id: string) => READY_THEMES.find((theme) => theme.id === id);

export const themeBy = (themes: Theme[], id: string | undefined): Theme => themes.find((theme) => theme.id === id) ?? themes.find((theme) => theme.id === BASIC) ?? READY_THEMES[0];
/** The theme chosen for the page itself. */
export const ownTheme = (profile: Profile, pageId: string): string | undefined => pageId === ROOT_PAGE ? profile.homeTheme : profile.pages.find(({ id }) => id === pageId)?.theme;

/** A folder looks like the page that it lies on, and a page without a theme of its own takes the general one. */
export function themeId(profile: Profile, pageId: string): string {
  const seen = new Set<string>();
  for (let id: string | undefined = pageId; id && !seen.has(id); id = profile.pages.find((page) => page.id === id)?.parent) {
    seen.add(id);
    const own = ownTheme(profile, id);
    if (own) return own;
  }
  return profile.theme;
}

/** The theme that a part really comes from. */
export function partOwner(theme: Theme, general: Theme, part: ThemePart): Theme {
  return theme.parts[part] ? theme : general.parts[part] ? general : READY_THEMES[0];
}

/** What the screens and the lights take from a theme. The parts that it leaves alone come from the general one. */
export function skinOf(theme: Theme, general: Theme): { skin: Skin; lights: Theme['lights'] } {
  const [background, keys, dial, lights] = THEME_PARTS.map((part) => partOwner(theme, general, part));
  return { lights: lights.lights, skin: { background: background.background, keys: keys.keys, dial: dial.dial } };
}
/** Ready themes are translated until the user gives them another name. */
export const themeName = ({ id, name }: Pick<Theme, 'id' | 'name'>) => readyTheme(id)?.name === name ? t(name) : name;

/** The profile as it looks while the page is open. `tried` is a theme that the user only looks at. */
export function withTheme(view: Profile, pageId: string, themes: Theme[], tried?: string): Profile {
  const general = themeBy(themes, view.theme);
  const theme = themeBy(themes, tried ?? themeId(view, pageId));
  return { ...view, ...skinOf(theme, general) };
}
/** Takes away what is worked out anew every time. */
export function withoutTheme({ skin: _, ...profile }: Profile): Profile { return { ...profile, lights: {} }; }

/** Every page below the given ones is listed right after them. */
export function pageTree(profile: Profile): { id: string; page?: KeyPage; depth: number }[] {
  const below = (parent: string, depth: number): { id: string; page: KeyPage; depth: number }[] => profile.pages.filter((page) => page.parent === parent).flatMap((page) => [{ id: page.id, page, depth }, ...below(page.id, depth + 1)]);
  return [{ id: ROOT_PAGE, depth: 0 }, ...below(ROOT_PAGE, 1), ...profile.pages.filter((page) => page.parent === undefined).flatMap((page) => [{ id: page.id, page, depth: 0 }, ...below(page.id, 1)])];
}

/** Without a theme the page looks like the one above it, or like the general theme. */
export function setPageTheme(profile: Profile, pageId: string, theme: string | undefined): Profile {
  if (pageId === ROOT_PAGE) return { ...profile, homeTheme: theme };
  return { ...profile, pages: profile.pages.map((page) => page.id === pageId ? { ...page, theme } : page) };
}
export function setGeneralTheme(profile: Profile, theme: string, everywhere: boolean): Profile {
  return everywhere ? { ...profile, theme, homeTheme: undefined, pages: profile.pages.map((page) => ({ ...page, theme: undefined })) } : { ...profile, theme };
}

export const themesOf = (profile: Profile): string[] => [...new Set([profile.theme, profile.homeTheme, ...profile.pages.map(({ theme }) => theme)])].filter((id) => id !== undefined);

/** Pages that lose their theme look like the general one. A general theme cannot be removed. */
export function dropTheme(profile: Profile, id: string): Profile {
  if (!themesOf(profile).includes(id)) return profile;
  return { ...profile, theme: profile.theme === id ? BASIC : profile.theme, homeTheme: profile.homeTheme === id ? undefined : profile.homeTheme, pages: profile.pages.map((page) => page.theme === id ? { ...page, theme: undefined } : page) };
}

const inOrder = (value: unknown): unknown => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, inOrder(item)])) : value;
const contentOf = ({ id: _, name: __, ...rest }: Theme) => JSON.stringify(inOrder(rest));
export const sameTheme = (a: Theme, b: Theme) => contentOf(a) === contentOf(b);

/** What a single key may have instead of the theme. */
const STYLE = ['color', 'textColor', 'gaugeColor', 'filled', 'font', 'textSize', 'mainSize', 'frame', 'round', 'fill', 'fill2', 'angle'] as const satisfies (keyof KeyLook)[];
export type StyleName = typeof STYLE[number];
/** Settings of one key that lie over its theme, with its picture. */
export const changedStyle = (look: KeyLook = {}): (StyleName | 'image')[] => [...STYLE.filter((name) => look[name] !== undefined), ...(look.image ? ['image'] as const : [])];
/** The text, its place and what the screen shows stay. */
export const backToTheme = (look: KeyLook): KeyLook => changeLook(look, { ...Object.fromEntries(STYLE.map((name) => [name, undefined])), image: undefined, animation: undefined, placing: undefined, smooth: undefined });
const isKey = (id: string) => id.startsWith('button-');
export const handMade = (looks: Record<string, KeyLook>) => Object.entries(looks).filter(([id, look]) => isKey(id) && changedStyle(look).length).length;
export const allBackToTheme = (looks: Record<string, KeyLook>) => Object.fromEntries(Object.entries(looks).map(([id, look]) => [id, isKey(id) ? backToTheme(look) : look]));

/** What a theme takes over from the look of one screen. */
const THEME_STYLE = ['color', 'textColor', 'filled', 'font', 'textSize', 'mainSize', 'frame', 'round'] as const satisfies (keyof KeyStyle)[];
const pickStyle = (look: KeyLook): KeyStyle => Object.fromEntries(THEME_STYLE.flatMap((name) => look[name] === undefined || look[name] === false || look[name] === 'none' ? [] : [[name, look[name]]]));
export function backdropOf({ fill, fill2, angle, image, placing, animation, smooth }: KeyLook): Backdrop {
  if (image) return { ...NO_BACKDROP, kind: 'image', shade: 0, image, ...(placing ? { placing } : {}), ...(animation ? { animation } : {}), ...(smooth ? { smooth } : {}) };
  if (!fill || fill === 'none') return NO_BACKDROP;
  return { ...NO_BACKDROP, kind: fill2 ? 'gradient' : 'color', color: fill, ...(fill2 ? { color2: fill2, angle: angle ?? NO_BACKDROP.angle } : {}) };
}
export const newTheme = (id: string, name: string, part: Partial<Theme> = {}): Theme => ({ id, name, parts: ALL_PARTS, background: NO_BACKDROP, keys: {}, dial: { same: true, background: NO_BACKDROP }, lights: {}, ...part });
/** The background and the style of one key for all of them. Its own picture stays its own. */
export const themeFrom = (id: string, name: string, look: KeyLook, now: Theme): Theme => ({ ...now, id, name, parts: ALL_PARTS, background: backdropOf({ ...look, image: undefined }), keys: pickStyle(look) });

const without = (look: KeyLook, names: readonly (keyof KeyLook)[]) => changeLook(look, Object.fromEntries(names.map((name) => [name, undefined])));
const styleText = (look: KeyLook = {}) => JSON.stringify(STYLE.map((name) => look[name] ?? null));
const PLAIN = styleText();
const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);

/** The style that all keys of a page share. The way out of a folder never had one. */
function sharedStyle({ looks }: Pick<KeyPage, 'looks'>, folder: boolean): KeyLook | undefined {
  const texts = KEYS.map((id) => styleText(looks[id]));
  const styled = KEYS.filter((_, index) => texts[index] !== PLAIN);
  if (styled.length < (folder ? 14 : 15) || new Set(styled.map((id) => styleText(looks[id]))).size > 1) return undefined;
  return looks[styled[0]];
}

/** Profiles from before 0.30 had one light, pictures for pages and a style in every key. All of it becomes themes, and nothing changes on the modules. */
export function adoptLooks(profiles: Profile[], themes: Theme[]): { profiles: Profile[]; themes: Theme[] } {
  if (profiles.every(({ theme }) => theme)) return { profiles, themes };
  const all = [...themes];
  const add = (wanted: Theme): string => {
    const same = all.find((theme) => sameTheme(theme, wanted));
    if (same) return same.id;
    const theme = { ...wanted, id: `own-${all.length}-${wanted.id}`, name: freeName(wanted.name, all.map(({ name }) => name)) };
    all.push(theme);
    return theme.id;
  };
  const adopted = profiles.map((profile): Profile => {
    if (profile.theme) return profile;
    const { wallpaper, ...source } = profile;
    const pages = [{ id: ROOT_PAGE, folder: false, looks: profile.looks, wallpaper }, ...profile.pages.map((page) => ({ id: page.id, folder: page.parent !== undefined, looks: page.looks, wallpaper: page.wallpaper ?? (wallpaper?.everywhere ? wallpaper : undefined) }))];
    const shared = pages.map((page) => sharedStyle(page, page.folder));
    const common = shared[0] && shared.every((style) => style && styleText(style) === styleText(shared[0])) ? shared[0] : undefined;
    const pictureOf = ({ image, shade, placing, animation }: NonNullable<Profile['wallpaper']>): Backdrop => ({ ...NO_BACKDROP, kind: 'image', image, shade, ...(placing ? { placing } : {}), ...(animation ? { animation } : {}) });
    const everywhere = wallpaper?.everywhere ? pictureOf(wallpaper) : undefined;
    // A picture used to cover the backgrounds of the keys only, never the dial.
    const background = everywhere ?? (common ? backdropOf(common) : NO_BACKDROP);
    const plainDial = { same: false, background: NO_BACKDROP };
    const styled = Boolean(everywhere || common);
    const theme = styled || Object.keys(profile.lights).length ? add(newTheme(profile.id, profile.name, { background, keys: common ? pickStyle(common) : {}, dial: styled ? plainDial : { same: true, background: NO_BACKDROP }, lights: profile.lights })) : BASIC;
    const themesOfPages = new Map(pages.map((page, index): [string, string | undefined] => {
      const style = common ? undefined : shared[index];
      const picture = page.wallpaper && !everywhere ? pictureOf(page.wallpaper) : page.wallpaper && page.wallpaper !== wallpaper ? pictureOf(page.wallpaper) : undefined;
      if (!style && !picture) return [page.id, undefined];
      const name = `${profile.name}: ${page.id === ROOT_PAGE ? 'X' : profile.pages.find(({ id }) => id === page.id)?.name || 'Folder'}`;
      return [page.id, add(newTheme(`${profile.id}-${page.id}`, name.replace(/: X$/, ''), {
        parts: { background: true, keys: Boolean(style), dial: false, lights: false }, background: picture ?? (everywhere ?? backdropOf(style!)), keys: style ? pickStyle(style) : {}, dial: plainDial,
      }))];
    }));
    const clean = (id: string, looks: Record<string, KeyLook>) => {
      const page = pages.find((item) => item.id === id)!;
      const lifted = common ?? shared[pages.indexOf(page)];
      return Object.fromEntries(Object.entries(looks).map(([control, look]) => {
        if (!isKey(control)) return [control, look];
        if (lifted) return [control, without(look, STYLE.filter((name) => name !== 'gaugeColor'))];
        // The picture used to cover these.
        return [control, page.wallpaper ? without(look, ['fill', 'fill2']) : look];
      }).filter(([control, look]) => !isKey(control as string) || Object.keys(look).length));
    };
    /** A folder used to look like the general one, whatever its page had. */
    const inherits = (page: KeyPage) => page.parent !== undefined && !themesOfPages.get(page.id) && themeId({ ...source, theme, homeTheme: themesOfPages.get(ROOT_PAGE), pages: source.pages.map((item) => ({ ...item, theme: themesOfPages.get(item.id) })) }, page.id) !== theme;
    return {
      ...source, lights: {}, theme, homeTheme: themesOfPages.get(ROOT_PAGE), looks: clean(ROOT_PAGE, profile.looks),
      pages: profile.pages.map(({ wallpaper: _, ...page }) => {
        const own = themesOfPages.get(page.id) ?? (inherits(page) ? theme : undefined);
        return { ...page, looks: clean(page.id, page.looks), ...(own ? { theme: own } : {}) };
      }),
    };
  });
  return { profiles: adopted.map(({ homeTheme, ...profile }) => ({ ...profile, ...(homeTheme ? { homeTheme } : {}) })), themes: all };
}

/** Looks of the dial, one for each of its functions. */
export const dialLooks = (profile: Profile): string[] => [...new Set(['dial', ...Object.keys(profile.bindings).filter(isDial)])].flatMap((dial) => [dial, ...Object.keys(profile.bindings[dial] ?? {}).filter(isMenuSlot).map((slot) => lookKey(dial, slot as Gesture))]);

/** Themes from a file get ids of their own, unless the same one is already here. Tells which id each of them has now. */
export function mergeThemes(added: Theme[], existing: Theme[], stamp: number): { ids: Map<string, string>; themes: Theme[] } {
  const ids = new Map<string, string>();
  const themes: Theme[] = [];
  for (const theme of added) {
    const same = [...existing, ...themes].find((item) => sameTheme(item, theme));
    if (same) { ids.set(theme.id, same.id); continue; }
    const fresh = { ...theme, id: `theme-${stamp}-${themes.length}`, name: freeName(theme.name, [...existing, ...themes].map(({ name }) => name)) };
    ids.set(theme.id, fresh.id);
    themes.push(fresh);
  }
  return { ids, themes };
}
