import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';

export interface SoundDevice { name: string; isDefault: boolean }
/** Devices that are connected now. */
export interface SoundDevices { output: SoundDevice[]; input: SoundDevice[] }

/** The first line of the setting. Both texts are also in crates/action-engine. */
export const DEVICE_KINDS = ['Głośniki', 'Mikrofon'];

/** The first name may be missing, which means the next device on the list. The second one takes turns with the first. */
export function deviceParts(param = ''): { kind: string; first: string; second: string } {
  const [kind, first = '', second = ''] = param.split('\n');
  return { kind: kind === DEVICE_KINDS[1] ? kind : DEVICE_KINDS[0], first, second };
}
export const deviceParam = ({ kind, first, second }: ReturnType<typeof deviceParts>) => [kind, first, first ? second : ''].join('\n');

/** Windows writes the type first and the name in brackets, sometimes with a number that may change: `Głośniki (2- USB Audio)`. */
export const plainName = (name: string) => name.replace(/(^|\()\d+\s*[-–—]\s*/g, '$1');
export const shortName = (name: string) => /\((.+)\)\s*$/.exec(plainName(name))?.[1] ?? plainName(name);

const listOf = (action: Action, devices: SoundDevices) => deviceParts(action.param).kind === DEVICE_KINDS[1] ? devices.input : devices.output;
const named = (list: SoundDevice[], name: string) => list.find((device) => plainName(device.name) === plainName(name));

/** What the key says: the device in use, when it is one of those that the key changes. */
export function deviceCaption(action: Action, devices?: SoundDevices): string {
  const { kind, first, second } = deviceParts(action.param);
  const used = devices && listOf(action, devices).find(({ isDefault }) => isDefault);
  if (used && (!first || (second && [first, second].some((name) => plainName(name) === plainName(used.name))))) return shortName(used.name);
  return first ? shortName(first) : t(kind);
}

/** A key with one device shows whether it is in use. */
export function deviceStatus(action: Action | undefined, devices?: SoundDevices): ObsStatus | undefined {
  if (action?.type !== 'soundDevice' || !devices) return undefined;
  const { first, second } = deviceParts(action.param);
  if (!first) return undefined;
  const found = [first, ...(second ? [second] : [])].map((name) => named(listOf(action, devices), name));
  if (!found.some(Boolean)) return 'missing';
  return second ? undefined : found[0]!.isDefault ? 'on' : 'off';
}
