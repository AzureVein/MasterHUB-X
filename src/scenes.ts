import type { Backdrop, Scene, SceneId } from './types.ts';
import type { Wall } from './wallpaper.ts';

/** Drawn by `crates/realistic-scenes` and, from the spectrum on, by `crates/live-scenes`, with the colors that suit them. */
export const SCENES: Record<SceneId, [name: string, color: string, color2: string]> = {
  garage: ['Ciemne studio', '#ff4a26', '#4f86ff'], metro: ['Zatopiony peron', '#ffd08a', '#35d6c0'], station: ['Stacja orbitalna', '#ffb45a', '#4fa8ff'], clock: ['Mechanizm zegara', '#ffc06a', '#5a8cff'],
  hearth: ['Kominek', '#ff8a1e', '#ff3214'], hole: ['Czarna dziura', '#ff9b3a', '#8b5bff'], sakura: ['Kwitnąca wiśnia', '#ff9ecb', '#6a4a9a'], koi: ['Staw koi', '#ff6a2a', '#1f8f8a'], lamp: ['Lampa lawowa', '#ff5a24', '#7a1c78'],
  tokyo: ['Tokio nocą', '#ff3f9a', '#2fd8ff'], north: ['Zorza nad chatą', '#2bff9a', '#9b5bff'], ice: ['Zamarznięta szyba', '#ffb060', '#8fc4ff'], summer: ['Letnia noc', '#d6ff5a', '#3f6fd0'],
  storm: ['Burza', '#6f8cff', '#dfe9ff'], reef: ['Rafa', '#2fe0d0', '#1b6bff'], grove: ['Zaczarowany las', '#5affb0', '#9b6bff'], dunes: ['Wydmy', '#ffb03a', '#ff4f8a'], frost: ['Mroźny szczyt', '#cfe8ff', '#3f9bff'],
  spectrum: ['Widmo muzyki', '#8b66f6', '#3fc8ff'], time: ['Duży zegar', '#8b66f6', '#3fc8ff'], graph: ['Obciążenie komputera', '#8b66f6', '#3fc8ff'],
  drive: ['Nocna jazda', '#ff4fae', '#3fc8ff'], warp: ['Nadświetlna', '#8b66f6', '#3fc8ff'], plasma: ['Plazma', '#e0457b', '#5b4bff'],
  digits: ['Cyfrowy deszcz', '#39e06b', '#b6ffd0'], waves: ['Fala dźwięku', '#a98bff', '#3fc8ff'], sparks: ['Iskry', '#ff8a2a', '#ff3b45'],
  circuit: ['Obwody', '#3fc8ff', '#8b66f6'], deep: ['Głębia', '#3fc8ff', '#1b4fd8'], aurora: ['Zorza', '#3ef0a0', '#8a5bff'],
  snow: ['Śnieg', '#6a8cff', '#cfe0ff'], lava: ['Lawa', '#ffb030', '#e02408'], pond: ['Staw', '#58d0e8', '#2a5bd0'],
};
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
export const SCENE_GROUPS: [name: string, ids: SceneId[]][] = [
  ['Realistyczne', ['garage', 'metro', 'station', 'clock', 'hearth', 'hole', 'sakura', 'koi', 'lamp', 'tokyo', 'north', 'ice', 'summer', 'storm', 'reef', 'grove', 'dunes', 'frost']],
  ['Dane na żywo', ['spectrum', 'time', 'graph']],
  ['Rysowane', ['drive', 'warp', 'plasma', 'digits', 'waves', 'sparks', 'circuit', 'deep', 'aurora', 'snow', 'lava', 'pond']],
];
/** What the user should know before choosing it. */
export const SCENE_NOTES: Partial<Record<SceneId, string>> = {
  spectrum: 'Słupki pokazują tony tego, co grają głośniki. Program niczego nie zapisuje ani nie wysyła.',
  time: 'Cyfry leżą na wszystkich przyciskach, więc najlepiej wyglądają na stronie bez ikon albo jako wygaszacz.',
  graph: 'Kolor główny to procesor, a dodatkowy karta graficzna. Wykres obejmuje ostatnie dwie minuty.',
};
/** What a scene does not use has no setting. */
const without: Record<'amount' | 'color2' | 'speed' | 'music', SceneId[]> = { amount: ['drive', 'graph', 'clock', 'hole', 'koi', 'ice'], color2: ['hearth'], speed: ['spectrum', 'graph'], music: ['spectrum', 'koi'] };
export const uses = (id: SceneId, name: keyof typeof without) => !without[name].includes(id);

export const newScene = (id: SceneId): Scene => ({ id, color: SCENES[id][1], color2: SCENES[id][2], speed: 50, amount: 60, reacts: true, music: id === 'waves' });
/** Another scene with its own colors. What the user has set about the movement stays. */
export const changeScene = (scene: Scene, id: SceneId): Scene => ({ ...scene, id, color: SCENES[id][1], color2: SCENES[id][2] });
export const hasOwnColors = ({ id, color, color2 }: Scene) => color === SCENES[id][1] && (color2 === SCENES[id][2] || !uses(id, 'color2'));
export const isScene = (backdrop?: Backdrop): backdrop is Backdrop & { scene: Scene } => backdrop?.kind === 'scene' && backdrop.scene !== undefined;

/** What the native part needs to draw the whole picture. */
export interface SceneLook { scene: SceneId; color: string; color2: string; speed: number; amount: number; reacts: boolean; music: boolean; width: number; height: number }
export const sceneLook = ({ id, ...scene }: Scene, { width, height }: Pick<Wall, 'width' | 'height'>): SceneLook => ({ scene: id, ...scene, width, height });

/** Stands in the place of the name of a film. */
export const sceneFilm = (wall: Wall & { scene: Scene }, turn: number) => `scene/${JSON.stringify({ ...sceneLook(wall.scene, wall), x: wall.x, y: wall.y, turn })}`;
