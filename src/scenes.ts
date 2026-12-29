import type { Backdrop, Scene, SceneId } from './types.ts';
import type { Wall } from './wallpaper.ts';

/** Drawn by `crates/live-scenes`, with the colors that suit them. */
export const SCENES: Record<SceneId, [name: string, color: string, color2: string]> = {
  drive: ['Nocna jazda', '#ff4fae', '#3fc8ff'], warp: ['Nadświetlna', '#8b66f6', '#3fc8ff'], plasma: ['Plazma', '#e0457b', '#5b4bff'],
  digits: ['Cyfrowy deszcz', '#39e06b', '#b6ffd0'], waves: ['Fala dźwięku', '#a98bff', '#3fc8ff'], sparks: ['Iskry', '#ff8a2a', '#ff3b45'],
  circuit: ['Obwody', '#3fc8ff', '#8b66f6'], deep: ['Głębia', '#3fc8ff', '#1b4fd8'], aurora: ['Zorza', '#3ef0a0', '#8a5bff'],
  snow: ['Śnieg', '#6a8cff', '#cfe0ff'], lava: ['Lawa', '#ffb030', '#e02408'], pond: ['Staw', '#58d0e8', '#2a5bd0'],
};
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
/** The road always looks the same, so there is nothing to have more of. */
export const hasAmount = (id: SceneId) => id !== 'drive';

export const newScene = (id: SceneId): Scene => ({ id, color: SCENES[id][1], color2: SCENES[id][2], speed: 50, amount: 60, reacts: true, music: id === 'waves' });
/** Another scene with its own colors. What the user has set about the movement stays. */
export const changeScene = (scene: Scene, id: SceneId): Scene => ({ ...scene, id, color: SCENES[id][1], color2: SCENES[id][2] });
export const hasOwnColors = ({ id, color, color2 }: Scene) => color === SCENES[id][1] && color2 === SCENES[id][2];
export const isScene = (backdrop?: Backdrop): backdrop is Backdrop & { scene: Scene } => backdrop?.kind === 'scene' && backdrop.scene !== undefined;

/** What the native part needs to draw the whole picture. */
export interface SceneLook { scene: SceneId; color: string; color2: string; speed: number; amount: number; reacts: boolean; music: boolean; width: number; height: number }
export const sceneLook = ({ id, ...scene }: Scene, { width, height }: Pick<Wall, 'width' | 'height'>): SceneLook => ({ scene: id, ...scene, width, height });

/** Stands in the place of the name of a film. */
export const sceneFilm = (wall: Wall & { scene: Scene }, turn: number) => `scene/${JSON.stringify({ ...sceneLook(wall.scene, wall), x: wall.x, y: wall.y, turn })}`;
