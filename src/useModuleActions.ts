import { useEffect, useRef } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, subscribeModuleActions } from './lib';
import { LIGHT_SWITCH, changeLevels, changeLights, type LevelChange } from './moduleLights';
import type { Settings } from './storage';
import type { Profile } from './types';

/** `lights` are those of the open page. Actions that change the brightness and the lights of the modules. */
export function useModuleActions(lights: Profile['lights'], changeSettings: (change: (settings: Settings) => Settings) => void, onLights: (change: (lights: Profile['lights']) => Profile['lights']) => void, notify: (message: string) => void) {
  const change = useRef<{ level: (change: LevelChange) => void; light: (change: string) => void }>(null!);
  change.current = {
    level: (wanted) => changeSettings((settings) => ({ ...settings, modules: changeLevels(settings.modules, wanted) })),
    light: (wanted) => {
      if (wanted === LIGHT_SWITCH && !Object.keys(lights).length) { notify(t('Najpierw wybierz efekt w motywie, w części Światło.')); return; }
      changeSettings((settings) => ({ ...settings, modules: { ...settings.modules, lightsOn: wanted === LIGHT_SWITCH ? !settings.modules.lightsOn : true } }));
      if (wanted !== LIGHT_SWITCH) onLights((now) => changeLights(now, wanted));
    },
  };
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeModuleActions((wanted) => change.current.level(wanted), (wanted) => change.current.light(wanted));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten.forEach((end) => end())); };
  }, [notify]);
}
