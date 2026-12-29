import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DialState } from './dialMenu';
import { errorText, t } from './i18n';
import { PARENT_PAGE } from './keyPages';
import { inOrderOfPlay } from './games';
import { inDesktopApp, listGames, listWindows, subscribeClips, subscribePictures, subscribeSheet, watchClips, watchPictures, type InstalledGame } from './lib';
import { screenContent } from './looks';
import { hasScreen } from './model';
import { sheetView, type SheetKind } from './sheet';
import { readLocal } from './storage';
import type { Action, Profile } from './types';
import { callsUser, listedWindows, readPart, sameOrder, type Clip, type OpenWindow } from './windows';

/** The keys get their own functions back this long after the last page. */
const SHEET_TIME = 30_000;
const LOOK_AGAIN = 2000;
const listed = () => listWindows().then((windows) => listedWindows(windows, readLocal().windows));

const useSubscription = (subscribe: () => Promise<() => void>, notify: (message: string) => void) => useEffect(() => {
  if (!inDesktopApp()) return;
  const stop = subscribe();
  stop.catch((error) => notify(errorText(error)));
  return () => { void stop.then((unlisten) => unlisten(), () => {}); };
}, [subscribe, notify]);

/** The last copied things. Without an action for them nothing is kept. */
export function useClips(on: boolean, notify: (message: string) => void): Clip[] {
  const [clips, setClips] = useState<Clip[]>([]);
  useSubscription(useCallback(() => subscribeClips(setClips), []), notify);
  useEffect(() => { if (inDesktopApp()) watchClips(on).catch((error) => notify(errorText(error))); }, [on, notify]);
  return clips;
}

/** Open windows, copied things or games on all keys. `onPage` tells whether the change of the page belonged to the sheet. */
export function useSheet(view: Profile, place: string, clips: Clip[], notify: (message: string) => void): { view: Profile; onPage: (target: string) => boolean } {
  const [sheet, setSheet] = useState<{ kind: SheetKind; page: number } | null>(null);
  const [windows, setWindows] = useState<OpenWindow[]>([]);
  const [games, setGames] = useState<InstalledGame[]>([]);
  const open = useRef(sheet);
  open.current = sheet;
  useSubscription(useCallback(() => subscribeSheet((kind) => {
    if (kind === 'games') {
      const show = (again: boolean) => listGames(again).then((found) => setGames(inOrderOfPlay(found)));
      // A game may have been installed since the last search, which takes a moment.
      show(false).then(() => { setSheet({ kind, page: 0 }); return show(true); }).catch((error) => notify(errorText(error)));
      return;
    }
    if (kind !== 'windows') { setSheet(kind && { kind, page: 0 }); return; }
    listed().then((found) => { setWindows(found); setSheet({ kind, page: 0 }); }, (error) => notify(errorText(error)));
  }), [notify]), notify);
  useEffect(() => setSheet(null), [place]);
  useEffect(() => {
    if (!sheet) return;
    const timeout = window.setTimeout(() => setSheet(null), SHEET_TIME);
    return () => window.clearTimeout(timeout);
  }, [sheet]);
  const kind = sheet?.kind;
  useEffect(() => {
    if (kind !== 'windows') return;
    const interval = window.setInterval(() => void listed().then((found) => setWindows((old) => { const next = sameOrder(old, found); return JSON.stringify(next) === JSON.stringify(old) ? old : next; }), () => {}), LOOK_AGAIN);
    return () => window.clearInterval(interval);
  }, [kind]);
  const shown = useMemo(() => sheet ? sheetView(view, sheet.kind, sheet.page, { windows, clips, games }) : view, [view, sheet, windows, clips, games]);
  const onPage = useCallback((target: string) => {
    if (!open.current || (target !== PARENT_PAGE && target !== 'next')) return false;
    setSheet(target === 'next' ? { ...open.current, page: open.current.page + 1 } : null);
    return true;
  }, []);
  return { view: shown, onPage };
}

export interface DeskLook { cover?: string; caption?: string; bare?: true; tint?: string; calls?: string }
const CALLS = '#ffb84d';
const PAPER = '#232031';
const LINK = '#1c2b45';

/** Live pictures of windows and copied things, as a screen shows them. */
export function useDeskLook(clips: Clip[], notify: (message: string) => void): (action?: Action) => DeskLook {
  const [pictures, setPictures] = useState<Record<string, string>>({});
  /** When each picture has changed. */
  const changed = useRef<Record<string, number>>({});
  const [now, setNow] = useState(0);
  useSubscription(useCallback(() => subscribePictures((new_) => {
    for (const param of Object.keys(new_)) changed.current[param] = Date.now();
    setPictures((old) => ({ ...old, ...new_ }));
  }), []), notify);
  const waits = Object.keys(pictures).some((param) => pictures[param] && readPart(param).still > 0);
  useEffect(() => {
    if (!waits) return;
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [waits]);
  return useCallback((action?: Action): DeskLook => {
    const { type, param = '' } = action ?? {};
    if (type === 'windowView' || type === 'screenPart') return pictures[param] ? { cover: pictures[param], ...(type === 'screenPart' && callsUser(readPart(param).still, changed.current[param], Math.max(now, changed.current[param] ?? 0)) ? { calls: CALLS } : {}) } : {};
    const clip = type === 'clips' && param ? clips[Number(param)] : undefined;
    if (!clip) return {};
    if (clip.picture) return { cover: clip.picture, caption: t('Obraz') };
    if (clip.kind === 'text' || clip.kind === 'link') return { caption: clip.kind === 'link' ? clip.title.replace(/^https?:\/\/(www\.)?/, '') : clip.title, bare: true, tint: clip.kind === 'link' ? LINK : PAPER };
    return { caption: clip.title || t('Obraz') };
  }, [pictures, clips, now]);
}

/** Asks only for the pictures that are on a screen now. */
export function useDeskPictures(view: Profile, state: DialState, dark: boolean, notify: (message: string) => void) {
  const wanted = useMemo(() => {
    const actions = dark ? [] : Object.keys(view.bindings).filter(hasScreen).flatMap((control) => { const { show, action } = screenContent(view, control, state); return !show && action?.param ? [action] : []; });
    const of = (type: Action['type']) => [...new Set(actions.filter((action) => action.type === type).map(({ param }) => param!))].sort();
    return JSON.stringify([of('windowView'), of('screenPart')]);
  }, [view, state, dark]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const [windows, parts] = JSON.parse(wanted) as [string[], string[]];
    watchPictures(windows, parts).catch((error) => notify(errorText(error)));
  }, [wanted, notify]);
}
