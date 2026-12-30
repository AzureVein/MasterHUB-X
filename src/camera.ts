import { locale } from './i18n.ts';

/** What can be changed in a camera. The names are the same in crates/action-engine, and so is the order of a kept setting. */
export const CAMERA_PARTS = [['zoom', 'Zoom'], ['brightness', 'Jasność'], ['focus', 'Ostrość'], ['warmth', 'Ciepło']] as const;
export type CameraPart = (typeof CAMERA_PARTS)[number][0];
export const CAMERA_PICTURE = 'Podgląd na Dialu';
export const AUTOMATIC = 'auto';

/** `value` is null when the camera takes care of it by itself, and `has` is false when it cannot be set. */
export interface CameraValue { part: CameraPart; value: number | null; has: boolean }
/** Where a control is after a turn. */
export interface CameraLevel { control: string | null; part: CameraPart; value: number; lowest: number; percent: number }

export interface CameraTurn { part: string; /** Empty for the first one. */ camera: string; picture: boolean }
export function cameraTurn(param = ''): CameraTurn {
  const [part, camera = '', picture] = param.split('\n');
  return { part: CAMERA_PARTS.find(([, name]) => name === part)?.[1] ?? CAMERA_PARTS[0][1], camera, picture: picture === CAMERA_PICTURE };
}
export const cameraTurnParam = ({ part, camera, picture }: CameraTurn) => [part, camera, picture ? CAMERA_PICTURE : ''].join('\n').replace(/\n+$/, '');

/** Empty texts leave the part as it is. */
export function cameraSet(param = ''): { camera: string; values: string[] } {
  const [camera = '', ...values] = param.split('\n');
  return { camera, values: CAMERA_PARTS.map((_, index) => values[index]?.trim() ?? '') };
}
export const cameraSetParam = (camera: string, values: string[]) => values.some(Boolean) ? [camera, ...values].join('\n') : camera;
export const keptValues = (now: CameraValue[]) => CAMERA_PARTS.map(([id]) => { const found = now.find(({ part }) => part === id); return !found?.has ? '' : found.value === null ? AUTOMATIC : String(found.value); });

/** As people know it: how many times closer, or the color of the light. */
export function cameraText({ part, value, lowest, percent }: Omit<CameraLevel, 'control'>): string {
  if (part === 'zoom' && lowest > 0) return `${(value / lowest).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
  return part === 'warmth' && lowest >= 1000 ? `${value} K` : `${percent}%`;
}
