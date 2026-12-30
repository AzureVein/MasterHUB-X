/** Programs that keep the last moments of a game, with the shortcut that each of them has at first. The same names are in crates/action-engine. */
export const RECORDERS: [name: string, keys: string][] = [['NVIDIA', 'Alt + F10'], ['Medal', 'F8'], ['Game Bar', 'Win + Alt + G'], ['Inny program', '']];

export interface ClipParts { recorder: string; /** Empty for the usual ones. */ keys: string; folder: string; /** Only opens the folder. */ opens: boolean }
export function clipParts(param = ''): ClipParts {
  const [recorder = '', keys = '', folder = '', what = ''] = param.split('\n');
  return { recorder: RECORDERS.some(([name]) => name === recorder) ? recorder : RECORDERS[0][0], keys: keys.trim(), folder: folder.trim(), opens: what.trim() === 'folder' };
}
export const clipParam = ({ recorder, keys, folder, opens }: ClipParts) => [recorder, keys, folder, opens ? 'folder' : ''].join('\n').trimEnd();

/** What a key says while its clip is being saved, and for a moment after that. */
export type ClipState = 'saving' | 'saved' | 'failed';
export const CLIP_CAPTIONS: Partial<Record<ClipState, string>> = { saving: 'Zapisuję…', saved: 'Zapisany' };
