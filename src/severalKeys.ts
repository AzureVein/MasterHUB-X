import { changeLook } from './looks.ts';
import type { KeyLook, Profile } from './types.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a change of one look has done to it. An undefined value was taken away. */
function changedParts(before: KeyLook = {}, after: KeyLook = {}): Partial<KeyLook> {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof KeyLook)[];
  return Object.fromEntries(names.filter((name) => !same(before[name], after[name])).map((name) => [name, after[name]]));
}

/** Gives the other keys the same change of the look as `key` has got. What they do stays. */
export function changeSeveral(before: Profile, after: Profile, key: string, others: string[]): Profile {
  const change = changedParts(before.looks[key], after.looks[key]);
  if (!Object.keys(change).length) return after;
  const looks = { ...after.looks };
  for (const other of others) {
    if (other === key) continue;
    const look = changeLook(looks[other], structuredClone(change));
    if (Object.keys(look).length) looks[other] = look; else delete looks[other];
  }
  return { ...after, looks };
}
