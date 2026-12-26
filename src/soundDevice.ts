import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';

export interface SoundDevice { /** Given by Windows. */ id: string; name: string; isDefault: boolean }
/** Devices that are connected now. */
export interface SoundDevices { output: SoundDevice[]; input: SoundDevice[] }

/** The first line of the setting. Both texts are also in crates/action-engine. */
export const DEVICE_KINDS = ['Głośniki', 'Mikrofon'];

/** Between a name and the id of the device. It is there only when several devices have the same name. The same is in `devices.rs`. */
const ID_MARK = '\t';

/** The first name may be missing, which means the next device on the list. The second one takes turns with the first. */
export function deviceParts(param = ''): { kind: string; first: string; second: string } {
  const [kind, first = '', second = ''] = param.split('\n');
  return { kind: kind === DEVICE_KINDS[1] ? kind : DEVICE_KINDS[0], first, second };
}
export const deviceParam = ({ kind, first, second }: ReturnType<typeof deviceParts>) => [kind, first, first ? second : ''].join('\n');

/** Windows writes the type first and the name in brackets, sometimes with a number that may change: `Głośniki (2- USB Audio)`. */
export const plainName = (name: string) => name.split(ID_MARK)[0].replace(/(^|\()\d+\s*[-–—]\s*/g, '$1');
export const shortName = (name: string) => /\((.+)\)\s*$/.exec(plainName(name))?.[1] ?? plainName(name);

const listOf = (action: Action, devices: SoundDevices) => deviceParts(action.param).kind === DEVICE_KINDS[1] ? devices.input : devices.output;
/** The device that a setting means. Settings from before 0.30.1 have only a name. */
export function deviceOf(list: SoundDevice[], wanted: string): SoundDevice | undefined {
  const [name, id] = wanted.split(ID_MARK);
  if (id) return list.find((device) => device.id === id);
  return list.find((device) => device.name === name) ?? list.find((device) => plainName(device.name) === plainName(name));
}

/** Devices to choose from. Those with the same name get numbers, and the one in use is marked, because nothing else tells them apart. */
export function deviceChoices(list: SoundDevice[]): { device: SoundDevice; value: string; label: string }[] {
  const same = (device: SoundDevice) => list.filter(({ name }) => plainName(name) === plainName(device.name));
  return list.map((device) => {
    const name = plainName(device.name);
    if (same(device).length === 1) return { device, value: device.name, label: name };
    const label = `${name} · ${same(device).indexOf(device) + 1}`;
    return { device, value: `${device.name}${ID_MARK}${device.id}`, label: device.isDefault ? t('{0} (teraz używane)', label) : label };
  });
}

/** What the key says: the device in use, when it is one of those that the key changes. */
export function deviceCaption(action: Action, devices?: SoundDevices): string {
  const { kind, first, second } = deviceParts(action.param);
  const used = devices && listOf(action, devices).find(({ isDefault }) => isDefault);
  if (used && (!first || (second && [first, second].some((wanted) => deviceOf(listOf(action, devices), wanted) === used)))) return shortName(used.name);
  return first ? shortName(first) : t(kind);
}

/** A key with one device shows whether it is in use. */
export function deviceStatus(action: Action | undefined, devices?: SoundDevices): ObsStatus | undefined {
  if (action?.type !== 'soundDevice' || !devices) return undefined;
  const { first, second } = deviceParts(action.param);
  if (!first) return undefined;
  const found = [first, ...(second ? [second] : [])].map((wanted) => deviceOf(listOf(action, devices), wanted));
  if (!found.some(Boolean)) return 'missing';
  return second ? undefined : found[0]!.isDefault ? 'on' : 'off';
}
