import type { Bindings, KeyLook, Profile } from './types.ts';

/** How long the other side of a key stays. The first one is the usual choice. */
export const SIDE_TIMES = ['5 s', '15 s', 'Do następnego razu'];
/** Where the look of the other side is kept, next to the looks of the functions of a dial. */
export const backLook = (control: string) => `${control}:back`;

/** The function that turns the key over. */
export const sideAction = (bindings: Bindings = {}) => [bindings.press, bindings.double, bindings.hold].find((action) => action?.type === 'otherSide');
/** Milliseconds. Without a number the side stays until the next time. */
export const sideTime = (param?: string): number => param === SIDE_TIMES[2] ? Infinity : (parseInt(param ?? '', 10) || 5) * 1000;

const withLook = (looks: Profile['looks'], key: string, look?: KeyLook) => {
  const { [key]: _, ...rest } = looks;
  return look && Object.keys(look).length ? { ...rest, [key]: look } : rest;
};

/** The page with the other side of these keys up, so that everything that draws a key draws that side. */
export function turnedOver(view: Profile, controls: string[]): Profile {
  const turned = controls.filter((control) => sideAction(view.bindings[control]));
  return turned.length ? { ...view, looks: turned.reduce((looks, control) => withLook(looks, control, looks[backLook(control)]), view.looks) } : view;
}

/** Puts a change made on the other side of a key where that side is kept. */
export const changeBack = (current: Profile, control: string, change: (profile: Profile) => Profile): Profile => {
  const changed = change(turnedOver(current, [control]));
  return { ...changed, looks: withLook(withLook(changed.looks, backLook(control), changed.looks[control]), control, current.looks[control]) };
};
