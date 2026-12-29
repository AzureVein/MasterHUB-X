/** What another press does while the sound still plays. The same texts are in crates/action-engine. */
export const SOUND_AGAIN = ['Zatrzymuje dźwięk', 'Gra od początku', 'Gra razem z poprzednim'];

/** Kept in lines, so a setting from before 0.35 is only the file. */
export interface SoundSettings { file: string; volume: number; again: string; /** As in `soundDevice.ts`. Empty means the one that Windows uses. */ device: string }
export function soundParts(param = ''): SoundSettings {
  const [file = '', volume = '', again = '', device = ''] = param.split('\n');
  const level = Number(volume);
  return { file, volume: volume.trim() && level >= 0 && level <= 100 ? Math.round(level) : 100, again: SOUND_AGAIN.includes(again) ? again : SOUND_AGAIN[0], device };
}
export function soundText({ file, volume, again, device }: SoundSettings): string {
  return volume === 100 && again === SOUND_AGAIN[0] && !device ? file : [file, volume, again, device].join('\n');
}
