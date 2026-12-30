import { createContext } from 'react';
import type { Action, ActionType, Macro, Profile, Rule } from './types.ts';

export type ActionUses = Partial<Record<ActionType, number>>;

/** How many times the user has chosen each action: on all pages of all profiles, in macros and in rules. */
export function countUses(profiles: Profile[], macros: Macro[], rules: Rule[]): ActionUses {
  const uses: ActionUses = {};
  const add = (action?: Action) => { for (let item = action; item; item = item.second) uses[item.type] = (uses[item.type] ?? 0) + 1; };
  for (const place of profiles.flatMap((profile) => [profile, ...profile.pages])) for (const bindings of Object.values(place.bindings)) Object.values(bindings).forEach(add);
  for (const { steps } of macros) for (const step of steps) if ('action' in step) add(step.action);
  for (const { action } of rules) add(action);
  return uses;
}
/** Whether something on the modules does this. */
export const usesAction = (profiles: Profile[], fits: (action: Action) => boolean): boolean => {
  const found = (action?: Action): boolean => action !== undefined && (fits(action) || found(action.second));
  return profiles.some((profile) => [profile, ...profile.pages].some((place) => Object.values(place.bindings).some((bindings) => Object.values(bindings).some(found))));
};
export const UsesContext = createContext<ActionUses>({});

export const ORDERS = { name: 'Alfabetycznie', use: 'Najczęściej używane' } as const;
export type ActionOrder = keyof typeof ORDERS;

/** By name, and with `uses` the most used first. */
export function sortActions(types: ActionType[], nameOf: (type: ActionType) => string, language: string, uses: ActionUses = {}): ActionType[] {
  const { compare } = new Intl.Collator(language, { numeric: true });
  return [...types].sort((a, b) => (uses[b] ?? 0) - (uses[a] ?? 0) || compare(nameOf(a), nameOf(b)));
}

const KEY = 'masterhubx.actionOrder.v1';
export const savedOrder = (): ActionOrder => { try { return localStorage.getItem(KEY) === 'use' ? 'use' : 'name'; } catch { return 'name'; } };
export function saveOrder(order: ActionOrder) { try { localStorage.setItem(KEY, order); } catch { /* only the order is lost */ } }
