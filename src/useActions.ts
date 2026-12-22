import { useEffect, useRef } from 'react';
import { inDesktopApp, setActionBindings, subscribeActions } from './lib';
import { controlName } from './model';
import type { Profile } from './types';

/** Gives the action engine the active profile and handles what it reports back. */
export function useActions(profile: Profile, onSwitchProfile: (id: string) => void, onOpenPage: (target: string) => void, notify: (message: string) => void) {
  const desktop = inDesktopApp();
  const onSwitch = useRef(onSwitchProfile);
  onSwitch.current = onSwitchProfile;
  const onPage = useRef(onOpenPage);
  onPage.current = onOpenPage;

  useEffect(() => {
    if (desktop) setActionBindings(profile.bindings).catch((error) => notify(`Nie udało się włączyć akcji profilu: ${String(error)}`));
  }, [desktop, profile.bindings, notify]);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisteners: (() => void)[] = [];
    subscribeActions((id) => onSwitch.current(id), (target) => onPage.current(target), ({ control, message }) => notify(control ? `${controlName(control)}: ${message}` : message))
      .then((callbacks) => { if (disposed) callbacks.forEach((unlisten) => unlisten()); else unlisteners = callbacks; })
      .catch((error) => notify(`Nie udało się uruchomić obsługi akcji: ${String(error)}`));
    return () => { disposed = true; unlisteners.forEach((unlisten) => unlisten()); };
  }, [desktop, notify]);
}
