import type { Action, Bindings, Profile } from './types.ts';

interface Switched { control: string; action: Action }

const same = (a?: Action, b?: Action): boolean => a?.type === b?.type && (a?.param ?? '') === (b?.param ?? '') && (!a?.second && !b?.second || same(a?.second, b?.second));

/** The page as the next press of each control sees it, so that the screens show what is going to happen. */
export function withSwitched(view: Profile, switched: Switched[]): Profile {
  if (!switched.length) return view;
  const bindings = Object.fromEntries(Object.entries(view.bindings).map(([control, own]) => [control, Object.fromEntries(Object.entries(own).map(([gesture, action]) =>
    [gesture, action!.second && switched.some((item) => item.control === control && same(item.action, action)) ? action!.second : action])) as Bindings]));
  return { ...view, bindings };
}
