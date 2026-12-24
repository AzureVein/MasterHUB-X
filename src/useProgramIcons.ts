import { useCallback, useEffect, useState } from 'react';
import { inDesktopApp } from './lib';
import { iconSource, programOf } from './model';
import { isLoaded, loadIcon, readyIcon } from './programIcons';
import type { Action, Profile } from './types';

/** The user may still be typing the path or the address. */
const DELAY = 400;
const SITE_DELAY = 1200;
/** After the start of Windows the network may not work yet. */
const RETRY = 60_000;
const TRIES = 10;

/** Pictures of the programs and websites on the open page. They appear once they are read. */
export function useProgramIcons(view: Profile, siteIcons: boolean): (action?: Action) => string | undefined {
  const [loaded, setLoaded] = useState(0);
  const sourceOf = siteIcons ? iconSource : programOf;
  const sources = [...new Set(Object.values(view.bindings).flatMap((own) => Object.values(own)).flatMap((action) => sourceOf(action) ?? []))].sort().join('\n');
  useEffect(() => {
    if (!sources || !inDesktopApp()) return;
    let current = true;
    const timers: number[] = [];
    const load = (source: string, delay: number, tries: number) => {
      timers.push(window.setTimeout(() => void loadIcon(source).then(() => {
        if (!current) return;
        setLoaded((count) => count + 1);
        if (!isLoaded(source) && tries > 1) load(source, RETRY, tries - 1);
      }), delay));
    };
    for (const source of sources.split('\n')) if (!isLoaded(source)) load(source, /^https?:/.test(source) ? SITE_DELAY : DELAY, TRIES);
    return () => { current = false; timers.forEach((timer) => window.clearTimeout(timer)); };
  }, [sources]);
  return useCallback((action?: Action) => { const source = sourceOf(action); return source ? readyIcon(source) ?? undefined : undefined; }, [loaded, sourceOf]);
}
