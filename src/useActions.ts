import { useEffect, useRef, useState } from 'react';
import { isDial, type DialStates } from './deck';
import { dialFunctions, hasMenu } from './dialMenu';
import { inDesktopApp, setActionBindings, subscribeActions, type Switched } from './lib';
import type { Settings } from './storage';
import type { Macro, Profile } from './types';
import { errorText, localize, t } from './i18n';

/** How long the screen shows that its action has failed. */
const FAILURE_TIME = 5000;
const NONE: ReadonlySet<string> = new Set();

/** Gives the action engine the active profile and handles what it reports back. Returns what the screens show about it: controls whose action has just failed, and actions whose next press does the second thing. */
export function useActions(profile: Profile, knobModules: number, nameOf: (control: string) => string, macros: Macro[], { holdTime, doubleTime, volumePopup, help: { freeKnob: freeKnobs, lend: lending } }: Settings, onSwitchProfile: (id: string, control: string | null) => void, onOpenPage: (target: string, control: string | null) => void, onDial: (states: DialStates) => void, onMacros: (running: string[]) => void, notify: (message: string) => void): { failed: ReadonlySet<string>; switched: Switched[] } {
  const [failed, setFailed] = useState(NONE);
  const [switched, setSwitched] = useState<Switched[]>([]);
  // Another page has other actions on the same keys.
  useEffect(() => setFailed(NONE), [profile.bindings]);
  useEffect(() => {
    if (!failed.size) return;
    const timer = window.setTimeout(() => setFailed(NONE), FAILURE_TIME);
    return () => window.clearTimeout(timer);
  }, [failed]);
  const desktop = inDesktopApp();
  const onSwitch = useRef(onSwitchProfile);
  onSwitch.current = onSwitchProfile;
  const onPage = useRef(onOpenPage);
  onPage.current = onOpenPage;
  const lookup = useRef(nameOf);
  lookup.current = nameOf;

  useEffect(() => {
    if (!desktop) return;
    const dials = Object.keys(profile.bindings).filter((control) => isDial(control) && hasMenu(profile, control));
    const setup = { bindings: Object.fromEntries(Object.entries(profile.bindings).filter(([control]) => !dials.includes(control))), dialMenus: Object.fromEntries(dials.map((dial) => [dial, dialFunctions(profile, dial)])), knobModules, timing: { holdMs: holdTime, doubleMs: doubleTime }, macros: Object.fromEntries(macros.map((item) => [item.id, item])), volumePopup, freeKnobs, lending };
    setActionBindings(setup).catch((error) => notify(t('Nie udało się włączyć akcji profilu: {0}', errorText(error))));
  }, [desktop, profile.bindings, profile.dialMenu, profile.dialMenus, knobModules, macros, holdTime, doubleTime, volumePopup, freeKnobs, lending, notify]);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisteners: (() => void)[] = [];
    subscribeActions((id, control) => onSwitch.current(id, control), (target, control) => onPage.current(target, control), onDial, onMacros, setSwitched, ({ control, message }) => { if (control) setFailed((current) => new Set(current).add(control)); notify(control ? `${lookup.current(control)}: ${localize(message)}` : localize(message)); })
      .then((callbacks) => { if (disposed) callbacks.forEach((unlisten) => unlisten()); else unlisteners = callbacks; })
      .catch((error) => notify(t('Nie udało się uruchomić obsługi akcji: {0}', errorText(error))));
    return () => { disposed = true; unlisteners.forEach((unlisten) => unlisten()); };
  }, [desktop, onDial, onMacros, notify]);
  return { failed, switched };
}
