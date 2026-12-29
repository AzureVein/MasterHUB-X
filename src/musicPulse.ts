import { useEffect } from 'react';
import { getMusicPulse, inDesktopApp } from './lib';

const PAUSE = 50;
/** One for all previews. */
const pulse = { current: 0 };
let users = 0;

async function follow() {
  while (users) {
    // Without the native part there is nothing to hear.
    pulse.current = inDesktopApp() && !document.hidden ? await getMusicPulse().catch(() => 0) : 0;
    await new Promise((resolve) => setTimeout(resolve, PAUSE));
  }
}

/** How strongly the music beats now, from 0 to 1, for as long as the light follows it. */
export function usePulse(on: boolean): typeof pulse | undefined {
  useEffect(() => {
    if (!on) return;
    users += 1;
    if (users === 1) void follow();
    return () => { users -= 1; };
  }, [on]);
  return on ? pulse : undefined;
}
