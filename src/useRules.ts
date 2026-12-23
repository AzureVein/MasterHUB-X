import { useEffect, useRef, useState } from 'react';
import { errorText, localize, t } from './i18n';
import { inDesktopApp, setRules, subscribeRules } from './lib';
import type { NameLookup } from './model';
import { activeRules, whenText } from './rules';
import type { Rule } from './types';
import type { Metric, Readings } from './widgets';

/** Asks this many times before saying that the computer does not provide a value. */
const PATIENCE = 4;

export interface RuleRun { at: number; problem?: string }
export interface RuleLive {
  /** The last start of each rule since the application was opened. */
  runs: Record<string, RuleRun>;
  /** Present values of the readings that rules wait for. */
  readings: Readings;
  isMissing: (metric: Metric) => boolean;
}

/** Gives the rules to the native part, which watches the computer, and follows what they do. */
export function useRules(rules: Rule[], names: NameLookup, notify: (message: string) => void): RuleLive {
  const desktop = inDesktopApp();
  const [runs, setRuns] = useState<Record<string, RuleRun>>({});
  const [readings, setReadings] = useState<Readings>({});
  const [misses, setMisses] = useState<Partial<Record<Metric, number>>>({});
  const known = useRef(rules);
  known.current = rules;

  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeRules((id) => setRuns((all) => ({ ...all, [id]: { at: Date.now() } })), (id, message) => {
      const problem = localize(message);
      setRuns((all) => ({ ...all, [id]: { at: Date.now(), problem } }));
      const rule = known.current.find((item) => item.id === id);
      if (rule) notify(t('Reguła „{0}”: {1}', whenText(rule.when), problem));
    }, (next) => {
      setReadings(next);
      setMisses((old) => Object.fromEntries(Object.entries(next).map(([metric, reading]) => [metric, reading ? 0 : (old[metric as Metric] ?? 0) + 1])));
    });
    stop.catch((error) => notify(t('Nie udało się włączyć reguł: {0}', errorText(error))));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [desktop, notify]);

  // A change of the name of a profile is not a change of the rules.
  const active = JSON.stringify(activeRules(rules, names));
  useEffect(() => {
    if (desktop) setRules(JSON.parse(active)).catch((error) => notify(t('Nie udało się włączyć reguł: {0}', errorText(error))));
  }, [desktop, active, notify]);

  return { runs, readings, isMissing: (metric) => (misses[metric] ?? 0) >= PATIENCE };
}
