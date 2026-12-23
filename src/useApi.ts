import { useEffect, useState } from 'react';
import { errorText } from './i18n';
import type { IntegrationState } from './integrations';
import { inDesktopApp, setApi, setApiMacros } from './lib';
import type { Settings } from './storage';
import type { Macro } from './types';

export interface ApiState { phase: IntegrationState; problem?: string }

/** Keeps the local API the same as the settings and tells it which macros exist. The profiles are known from the menu next to the clock. */
export function useApi({ enabled, port }: Settings['api'], macros: Macro[], notify: (message: string) => void): ApiState {
  const [state, setState] = useState<ApiState>({ phase: 'off' });
  const list = JSON.stringify(macros.map(({ id, name }) => ({ id, name })));
  useEffect(() => { if (inDesktopApp()) setApiMacros(JSON.parse(list)).catch((error) => notify(errorText(error))); }, [list, notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    let current = true;
    setApi(enabled, port).then(() => { if (current) setState({ phase: enabled ? 'ok' : 'off' }); }, (error) => {
      if (!current) return;
      setState({ phase: 'problem', problem: errorText(error) });
      notify(errorText(error));
    });
    return () => { current = false; };
  }, [enabled, port, notify]);
  return state;
}
