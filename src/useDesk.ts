import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stateOf, type DialStates } from './deck';
import { useEach } from './useHubs';
import { errorText, t } from './i18n';
import { PARENT_PAGE } from './keyPages';
import { inOrderOfPlay } from './games';
import { inDesktopApp, listGames, listTabs, listWindows, subscribeClips, subscribePictures, subscribeSheet, subscribeTabsChanged, watchClips, watchPictures, type InstalledGame } from './lib';
import { screenContent } from './looks';
import { hasScreen } from './model';
import { sheetPages, sheetView, type OpenSheet, type SheetKind } from './sheet';
import { readLocal } from './storage';
import { startTabPictures, tabPicture, tabPictureCame, tabsListed, windowOfTab } from './tabPictures';
import type { Action, Profile } from './types';
import { callsUser, listedWindows, readPart, sameOrder, type BrowserTab, type Clip, type OpenWindow } from './windows';

/** The keys get their own functions back this long after the last page. */
const SHEET_TIME = 30_000;
const LOOK_AGAIN = 2000;
/** The live picture belongs to the open tab, so a change of it has to be noticed soon. */
const LOOK_AT_TABS = 1000;
const openTabs = () => listTabs().then((tabs) => { tabsListed(tabs); return tabs; });
/** The number of the tab, and whether its window shows it. */
const tabOf = (param = '') => { const [id, , active] = param.split('\n'); return { id, active: active === 'active' }; };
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

/** The module with keys that shows the list. */
export interface SheetSpot { hub: number; module: string }
interface Sheet extends SheetSpot { kind: SheetKind; page: number; place: string }

/** Open windows, copied things or games on all keys of the module where they were asked for. `places` are the open pages of the bases. `onPage` tells whether the change of the page belonged to the sheet. */
export function useSheet(views: Profile[], places: string[], where: (control: string | null) => SheetSpot, clips: Clip[], notify: (message: string) => void): { views: Profile[]; open?: OpenSheet & SheetSpot; onPage: (target: string, control: string | null) => boolean } {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const latest = useRef({ places, where });
  latest.current = { places, where };
  const [windows, setWindows] = useState<OpenWindow[]>([]);
  const [games, setGames] = useState<InstalledGame[]>([]);
  const [tabs, setTabs] = useState<BrowserTab[]>([]);
  const open = useRef(sheet);
  open.current = sheet;
  useSubscription(useCallback(() => subscribeSheet((kind, control) => {
    const spot = latest.current.where(control);
    const start = (kind: SheetKind) => setSheet({ kind, page: 0, ...spot, place: latest.current.places[spot.hub] });
    if (kind === 'games') {
      const show = (again: boolean) => listGames(again).then((found) => setGames(inOrderOfPlay(found)));
      // A game may have been installed since the last search, which takes a moment.
      show(false).then(() => { start(kind); return show(true); }).catch((error) => notify(errorText(error)));
      return;
    }
    if (kind === 'tabs') { startTabPictures(); openTabs().then((found) => { setTabs(found); start(kind); }, (error) => notify(errorText(error))); return; }
    if (kind !== 'windows') { if (kind) start(kind); else setSheet(null); return; }
    listed().then((found) => { setWindows(found); start(kind); }, (error) => notify(errorText(error)));
  }), [notify]), notify);
  const left = sheet !== null && places[sheet.hub] !== sheet.place;
  useEffect(() => { if (left) setSheet(null); }, [left]);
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
  const seeTabs = useCallback(() => openTabs().then((found) => setTabs((old) => { const next = sameOrder(old, found); return JSON.stringify(next) === JSON.stringify(old) ? old : next; }), () => {}), []);
  useEffect(() => {
    if (kind !== 'tabs') return;
    // The next look waits for the previous one, because many tabs take longer.
    let timeout = 0;
    let current = true;
    const again = () => { timeout = window.setTimeout(() => void seeTabs().then(() => { if (current) again(); }), LOOK_AT_TABS); };
    again();
    return () => { current = false; window.clearTimeout(timeout); };
  }, [kind, seeTabs]);
  useSubscription(useCallback(() => subscribeTabsChanged(() => {
    if (open.current?.kind !== 'tabs') return;
    // Closing one tab after another keeps the list open.
    setSheet({ ...open.current });
    void seeTabs();
  }), [seeTabs]), notify);
  const shown = useEach(views, (view, index) => sheet?.hub === index && !left ? [view, sheet, windows, clips, games, tabs] : [view], (view, index) => sheet?.hub === index && !left ? sheetView(view, sheet.kind, sheet.page, { windows, clips, games, tabs }, sheet.module) : view);
  const count = !sheet ? 0 : { windows, clips, games, tabs }[sheet.kind].length;
  const pages = sheetPages(count, sheet?.kind === 'clips' && count > 0 ? 1 : 0);
  const pagesNow = useRef(pages);
  pagesNow.current = pages;
  const onPage = useCallback((target: string, control: string | null) => {
    const spot = latest.current.where(control);
    if (!open.current || spot.hub !== open.current.hub || (control?.startsWith('button-') && spot.module !== open.current.module) || ![PARENT_PAGE, 'next', 'previous'].includes(target)) return false;
    const { page } = open.current;
    setSheet(target === PARENT_PAGE ? null : { ...open.current, page: (page + (target === 'next' ? 1 : pagesNow.current - 1)) % pagesNow.current });
    return true;
  }, []);
  const close = useCallback(() => setSheet(null), []);
  return { views: shown, ...(sheet && !left ? { open: { hub: sheet.hub, module: sheet.module, kind: sheet.kind, page: sheet.page % pages, pages, close } } : {}), onPage };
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
    for (const param of Object.keys(new_)) { changed.current[param] = Date.now(); if (/^#\d+$/.test(param)) tabPictureCame(param, new_[param]); }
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
    if (type === 'tabs' && param) { const { id, active } = tabOf(param); const cover = tabPicture(id, active); return cover ? { cover } : {}; }
    const clip = type === 'clips' && param ? clips[Number(param)] : undefined;
    if (!clip) return {};
    if (clip.picture) return { cover: clip.picture, caption: t('Obraz') };
    if (clip.kind === 'text' || clip.kind === 'link') return { caption: clip.kind === 'link' ? clip.title.replace(/^https?:\/\/(www\.)?/, '') : clip.title, bare: true, tint: clip.kind === 'link' ? LINK : PAPER };
    return { caption: clip.title || t('Obraz') };
  }, [pictures, clips, now]);
}

/** Asks only for the pictures that are on a screen now. */
export function useDeskPictures(view: Profile, states: DialStates, dark: boolean, notify: (message: string) => void) {
  const wanted = useMemo(() => {
    const actions = dark ? [] : Object.keys(view.bindings).filter(hasScreen).flatMap((control) => { const { show, action } = screenContent(view, control, stateOf(states, control)); return !show && action?.param ? [action] : []; });
    const of = (type: Action['type']) => [...new Set(actions.filter((action) => action.type === type).map(({ param }) => param!))].sort();
    const tabs = of('tabs').map(tabOf).filter(({ active }) => active).map(({ id }) => windowOfTab(id));
    return JSON.stringify([[...of('windowView'), ...tabs], of('screenPart')]);
  }, [view, states, dark]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const [windows, parts] = JSON.parse(wanted) as [string[], string[]];
    watchPictures(windows, parts).catch((error) => notify(errorText(error)));
  }, [wanted, notify]);
}
