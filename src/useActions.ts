import { useEffect, useRef } from 'react';
import { dialFunctions, type DialState } from './dialMenu';
import { inDesktopApp, setActionBindings, subscribeActions } from './lib';
import { controlName } from './model';
import type { Settings } from './storage';
import type { Macro, Profile } from './types';
import { errorText, localize, t } from './i18n';

/** Gives the action engine the active profile and handles what it reports back. */
export function useActions(profile: Profile, macros: Macro[], { holdTime, doubleTime }: Settings, onSwitchProfile: (id: string) => void, onOpenPage: (target: string) => void, onDial: (state: DialState) => void, onMacros: (running: string[]) => void, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const onSwitch = useRef(onSwitchProfile);
  onSwitch.current = onSwitchProfile;
  const onPage = useRef(onOpenPage);
  onPage.current = onOpenPage;

  useEffect(() => {
    if (!desktop) return;
    const { dial: _, ...others } = profile.bindings;
    const setup = { bindings: profile.dialMenu ? others : profile.bindings, dialMenu: dialFunctions(profile), timing: { holdMs: holdTime, doubleMs: doubleTime }, macros: Object.fromEntries(macros.map((item) => [item.id, item])) };
    setActionBindings(setup).catch((error) => notify(t('Nie udało się włączyć akcji profilu: {0}', errorText(error))));
  }, [desktop, profile.bindings, profile.dialMenu, macros, holdTime, doubleTime, notify]);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisteners: (() => void)[] = [];
    subscribeActions((id) => onSwitch.current(id), (target) => onPage.current(target), onDial, onMacros, ({ control, message }) => notify(control ? `${controlName(control)}: ${localize(message)}` : localize(message)))
      .then((callbacks) => { if (disposed) callbacks.forEach((unlisten) => unlisten()); else unlisteners = callbacks; })
      .catch((error) => notify(t('Nie udało się uruchomić obsługi akcji: {0}', errorText(error))));
    return () => { disposed = true; unlisteners.forEach((unlisten) => unlisten()); };
  }, [desktop, onDial, onMacros, notify]);
}
