import type { DeviceStatus, ModuleId } from './types.ts';
import { controlOf, KINDS, kindOfModule, MOST_MODULES, moduleName, numberOfModule, partOf } from './units.ts';

/** A base that the application has seen. The first one is the main one: it also has the modules that stand on no base. */
export interface HubSetup {
  /** Tells the base apart. Empty until the first base is known. */
  unit: string;
  name?: string;
  /** Without it the base shows the profile of the first one. */
  profileId?: string;
  /** The modules by their kinds. The place on the list is the number of a module, so a module keeps it when another one is away. */
  members: Partial<Record<ModuleId, string[]>>;
}

/** A base with what stands on it now. */
export interface Hub {
  unit: string;
  name?: string;
  /** `base` or `base.2` in the hardware process. */
  base?: string;
  /** By the number of the module on this base: its number among all modules of its kind. Null while it is away. */
  seats: Record<ModuleId, (number | null)[]>;
}

export const NO_HUB: HubSetup = { unit: '', members: {} };
export const MOST_HUBS = 8;

const isUnit = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
const record = (value: unknown): Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function readHubs(raw: unknown): HubSetup[] {
  const seen = new Set<string>();
  const hubs = (Array.isArray(raw) ? raw : []).slice(0, MOST_HUBS).flatMap((item): HubSetup[] => {
    const { unit, name, profileId, members } = record(item);
    if ((unit !== '' && !isUnit(unit)) || seen.has(unit)) return [];
    seen.add(unit);
    const kept = KINDS.flatMap((kind): [ModuleId, string[]][] => { const own = record(members)[kind]; const units = Array.isArray(own) ? [...new Set(own.filter(isUnit))].slice(0, MOST_MODULES) : []; return units.length ? [[kind, units]] : []; });
    return [{ unit, ...(typeof name === 'string' && name.trim() ? { name: name.trim().slice(0, 40) } : {}), ...(typeof profileId === 'string' ? { profileId } : {}), members: Object.fromEntries(kept) }];
  });
  return hubs.length ? hubs : [NO_HUB];
}

/** Puts new bases and modules on the list. The same list comes back when there is nothing new. A new module takes the number of one that is away, so that it works like the replaced one. */
export function rememberUnits(hubs: HubSetup[], devices: DeviceStatus[]): HubSetup[] {
  const next = hubs.map((hub) => ({ ...hub, members: { ...hub.members } }));
  const present = new Set(devices.filter(({ connected }) => connected).flatMap(({ unit }) => unit ?? []));
  const connected = devices.filter((device): device is DeviceStatus & { unit: string } => device.connected && Boolean(device.unit));
  for (const { id, unit } of connected) {
    if (!id.startsWith('base') || next.some((hub) => hub.unit === unit)) continue;
    if (next[0].unit === '') next[0].unit = unit;
    // Alone and new, so this is the first base after an exchange. Otherwise its profile would be lost.
    else if (next.length < MOST_HUBS) next.push({ unit, members: {} });
  }
  for (const { id, unit, hub } of connected) {
    const kind = kindOfModule(id);
    if (!KINDS.includes(kind)) continue;
    const home = next.find((item) => item.unit !== '' && item.unit === hub) ?? next[0];
    // Without its base it is not known whether the module has been moved.
    if (!hub && next.some(({ members }) => members[kind]?.includes(unit))) continue;
    for (const other of next) if (other !== home && other.members[kind]?.includes(unit)) other.members[kind] = other.members[kind]!.filter((item) => item !== unit);
    const own = home.members[kind] ?? [];
    if (own.includes(unit)) continue;
    const free = own.findIndex((item) => !present.has(item));
    home.members[kind] = free < 0 ? [...own, unit].slice(-MOST_MODULES) : own.map((item, index) => index === free ? unit : item);
  }
  return JSON.stringify(next) === JSON.stringify(hubs) ? hubs : next;
}

/** What the window and the modules work with. Bases that are away are left out, but the first one is always there. */
export function hubsNow(setups: HubSetup[], devices: DeviceStatus[]): Hub[] {
  const known = new Map(devices.flatMap(({ id, unit, connected }) => unit && connected ? [[unit, id] as const] : []));
  const taken = new Set<string>();
  return setups.flatMap(({ unit, name, members }, index): Hub[] => {
    const base = known.get(unit);
    if (index > 0 && !base) return [];
    const seats = Object.fromEntries(KINDS.map((kind) => {
      const found = (members[kind] ?? []).map((own) => { const id = known.get(own); if (id) taken.add(id); return id ? numberOfModule(id) : null; });
      while (found.length > 1 && found.at(-1) === null) found.pop();
      return [kind, found.length ? found : [null]];
    })) as Hub['seats'];
    return [{ unit, ...(name ? { name } : {}), ...(base ? { base } : {}), seats }];
  }).map((hub, index) => index ? hub : { ...hub, seats: withFree(hub.seats, taken) });
}

/** A module that has not been seen yet still has its place in the window. It takes a number that nothing else has. */
function withFree(seats: Hub['seats'], taken: Set<string>): Hub['seats'] {
  return Object.fromEntries(KINDS.map((kind) => {
    const [first, ...rest] = seats[kind];
    if (first !== null || rest.some((seat) => seat !== null)) return [kind, seats[kind]];
    return [kind, taken.has(kind) ? seats[kind] : [0]];
  })) as Hub['seats'];
}

/** The control of a base under the name that the hardware uses. Undefined while its module is away. */
export function globalOf(hub: Hub, control: string): string | undefined {
  const part = partOf(control);
  const seat = part && hub.seats[part.kind][part.module];
  return part && seat != null ? controlOf({ ...part, module: seat }) : undefined;
}

export function localOf(hubs: Hub[], control: string): { hub: number; control: string } | undefined {
  const part = partOf(control);
  if (!part) return undefined;
  for (const [hub, { seats }] of hubs.entries()) {
    const module = seats[part.kind].indexOf(part.module);
    if (module >= 0) return { hub, control: controlOf({ ...part, module }) };
  }
  return undefined;
}

/** Things by the names of controls, only those of this base and under its own names. */
export const pickLocal = <T>(hubs: Hub[], hub: number, items: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(items).flatMap(([control, item]) => { const own = localOf(hubs, control); return own?.hub === hub ? [[own.control, item]] : []; }));
export const toGlobal = <T>(hub: Hub, items: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(items).flatMap(([control, item]) => { const name = globalOf(hub, control); return name ? [[name, item]] : []; }));

/** Names of the modules in the window, as `keys` and `keys.2`. */
export const modulesOf = ({ seats }: Hub, kind: ModuleId): string[] => seats[kind].map((_, module) => moduleName(kind, module));

/** The modules of this base as if it were the only one. */
export function devicesOf(hub: Hub, devices: DeviceStatus[]): DeviceStatus[] {
  const kinds = KINDS.flatMap((kind) => hub.seats[kind].map((seat, module): DeviceStatus | undefined => {
    const own = seat === null ? undefined : devices.find(({ id }) => id === moduleName(kind, seat));
    const usual = own ?? devices.find(({ id }) => id === kind);
    return usual && { ...usual, id: moduleName(kind, module), ...(own ? {} : { connected: false, state: 'offline', place: null, unit: null, detail: 'Odłączony' }) };
  }));
  const base = devices.find(({ id }) => id === (hub.base ?? 'base'));
  return [...(base ? [{ ...base, id: 'base', ...(hub.base ? {} : { connected: false, state: 'offline' as const }) }] : []), ...kinds.flatMap((device) => device ?? [])];
}
