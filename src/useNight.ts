import { useEffect, useState } from 'react';
import { isNight, type Night } from './night';

/** Often enough for a plan in minutes. A computer that wakes up catches up as well. */
const CHECK = 15_000;

export function useNight(night: Night): boolean {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!night.auto) return;
    const interval = window.setInterval(() => setNow(Date.now()), CHECK);
    return () => window.clearInterval(interval);
  }, [night]);
  return isNight(night, Math.max(now, Date.now()));
}
