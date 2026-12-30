import type { ModuleId } from './types.ts';

/** How the controls of each module are called and how many there are. The next module of the same kind goes on with the numbers. */
export const PARTS: Record<ModuleId, { prefix: string; count: number }> = {
  keys: { prefix: 'button', count: 15 }, knobs: { prefix: 'knob', count: 3 }, faders: { prefix: 'fader', count: 5 }, roller: { prefix: 'roller', count: 2 }, dial: { prefix: 'dial', count: 1 },
};
export const KINDS = Object.keys(PARTS) as ModuleId[];
/** More modules of one kind have no numbers. The same as in the transport. */
export const MOST_MODULES = 8;

/** `module` and `element` count from 0. */
export interface Part { kind: ModuleId; module: number; element: number }

export const isDial = (control: string): boolean => /^dial(-\d+)?$/.test(control);

export function partOf(control: string): Part | undefined {
  if (control === 'dial') return { kind: 'dial', module: 0, element: 0 };
  const [, prefix, digits] = /^([a-z]+)-(\d+)$/.exec(control) ?? [];
  const kind = KINDS.find((id) => PARTS[id].prefix === prefix);
  const index = Number(digits) - 1;
  if (!kind || index < (kind === 'dial' ? 1 : 0) || index >= PARTS[kind].count * MOST_MODULES) return undefined;
  return { kind, module: Math.floor(index / PARTS[kind].count), element: index % PARTS[kind].count };
}

export const controlOf = ({ kind, module, element }: Part): string => kind === 'dial' && module === 0 ? 'dial' : `${PARTS[kind].prefix}-${module * PARTS[kind].count + element + 1}`;

/** `keys` for the first module of its kind, `keys.2` for the next one. */
export const moduleName = (kind: string, module: number): string => module === 0 ? kind : `${kind}.${module + 1}`;
export const kindOfModule = (name: string): ModuleId => name.split('.')[0] as ModuleId;
export const numberOfModule = (name: string): number => Number(name.split('.')[1] ?? 1) - 1;
/** The module that has this control. */
export const moduleWith = (control: string): string => { const part = partOf(control); return part ? moduleName(part.kind, part.module) : 'keys'; };
/** All controls of a module. */
export const controlsIn = (name: string): string[] => { const kind = kindOfModule(name); return Array.from({ length: PARTS[kind].count }, (_, element) => controlOf({ kind, module: numberOfModule(name), element })); };
/** The same control on the first module of its kind. Things that a theme sets are the same on all of them. */
export const onFirst = (control: string): string => { const part = partOf(control); return part ? controlOf({ ...part, module: 0 }) : control; };
