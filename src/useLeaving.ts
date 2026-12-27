import { useCallback, useEffect, useState } from 'react';
import { errorText, t } from './i18n';
import { inDesktopApp, stayOn, subscribeLeaving, type GuestInput, type LeaveWay } from './lib';
import type { PlaylistPicker } from './usePlaylists';

const TIME = 10_000;
const TITLES: Record<LeaveWay, string> = { turnOff: 'Wyłączam komputer', restart: 'Uruchamiam ponownie', signOut: 'Wylogowuję' };

export interface Leaving { way: LeaveWay; /** Seconds. */ left: number }

/** The countdown before the computer turns off. Any press of the dial stops it. */
export function useLeaving(turn: number, notify: (message: string) => void): { leaving: Leaving | null; title: string; picker: PlaylistPicker; stay: () => void } {
  const [ends, setEnds] = useState<{ way: LeaveWay; at: number } | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeLeaving((state) => { setNow(Date.now()); setEnds(state && { way: state.way, at: Date.now() + state.leftMs }); });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  useEffect(() => {
    if (!ends) return;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [ends]);
  const stay = useCallback(() => { stayOn().catch((error) => notify(errorText(error))); }, [notify]);
  const receive = useCallback((input: GuestInput) => { if (input.type === 'down') stay(); }, [stay]);
  const left = ends ? Math.max(0, Math.ceil((ends.at - now) / 1000)) : 0;
  const title = ends ? t(TITLES[ends.way]) : '';
  return {
    leaving: ends && { way: ends.way, left }, title, stay,
    picker: ends ? { open: true, receive, face: { screen: 'dial', turn, color: '#ffffff', moment: { kind: 'question', style: 'ring', title, detail: t('naciśnij, aby anulować'), countdown: { came: ends.at - TIME, stays: TIME }, color: '#ff6b74', count: 0, at: 0 } } } : { open: false, receive },
  };
}
