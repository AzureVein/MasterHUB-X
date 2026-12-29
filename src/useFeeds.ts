import { useCallback, useEffect, useRef, useState } from 'react';
import { COMMAND, dueSources, mergeSources, type Feeds, type Source } from './feeds';
import { errorText } from './i18n';
import { inDesktopApp, readCommand, readFeed } from './lib';

export interface FeedReader {
  feeds: Feeds;
  /** Why the last try did not work. */
  problems: Record<string, string>;
  /** Reads these addresses again at once. */
  refresh: (addresses: string[]) => void;
}

/** Reads only what is on a screen now. `now` moves with the clock of the screens. */
export function useFeeds(sources: Source[], now: number): FeedReader {
  const [feeds, setFeeds] = useState<Feeds>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const tried = useRef<Record<string, number>>({});
  const busy = useRef(new Set<string>());
  const wanted = JSON.stringify(mergeSources(sources));
  const load = useCallback((address: string) => {
    if (busy.current.has(address)) return;
    busy.current.add(address);
    tried.current[address] = Date.now();
    (address.startsWith(COMMAND) ? readCommand(address.slice(COMMAND.length)) : readFeed(address)).then((text) => {
      setFeeds((all) => ({ ...all, [address]: { at: Date.now(), text } }));
      setProblems(({ [address]: _, ...rest }) => rest);
    }, (error) => setProblems((all) => ({ ...all, [address]: errorText(error) }))).finally(() => busy.current.delete(address));
  }, []);
  const minute = Math.floor(now / 10_000);
  useEffect(() => {
    if (!inDesktopApp()) return;
    dueSources(JSON.parse(wanted) as Source[], feeds, tried.current, Date.now()).forEach(load);
    // A new answer does not need another look at the clock.
  }, [wanted, minute, load]);
  return { feeds, problems, refresh: useCallback((addresses: string[]) => addresses.forEach(load), [load]) };
}
