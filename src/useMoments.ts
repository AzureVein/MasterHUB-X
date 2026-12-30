import { useEffect, useRef, useState } from 'react';
import { PROVIDER_NAMES } from './assistants';
import { stateText, toolText, type ClaudeState } from './claude';
import { songCover } from './faces';
import { errorText, t } from './i18n';
import { inDesktopApp, isClaudeSessionSeen, openDownload, readProgramLevel, setDialGuest, showClaudeSession, subscribeMoments, takeScreenshot, tryAction, type GuestInput } from './lib';
import { programName } from './model';
import { BRIEF, MEANT_BEFORE, MOMENT_KINDS, NO_MOMENTS, PUT_AWAY, expire, happen, keep, momentFace, nextEnd, nextMoment, prolong, shownMoment, takesDial, type Help, type Moment, type MomentKind, type Moments } from './moments';
import { onTryMoment } from './momentTrial';
import type { MomentStyle } from './momentStyles';
import type { Face } from './ScreenFace';
import type { Displays } from './useDisplays';
import type { PlaylistPicker } from './usePlaylists';
import { duration } from './widgets';

/** The volume of a call stays on the dial this long after the last turn. */
const LEVEL_TIME = 2500;
/** The action thread needs a moment before the new level can be read. */
const LEVEL_DELAY = 80;
/** The song that already plays when the application starts is not news. */
const START = 3000;

/** For a while replaces the screen of the dial with what has just happened. Returns that screen. */
export function useMoments(help: Help, style: MomentStyle, { song, computer, rung, stopTimer, addMinute, dialShowsSong, dialHasPicture }: Displays, claude: ClaudeState, dial: string, turn: number, picker: PlaylistPicker, notify: (message: string) => void): Face | undefined {
  const desktop = inDesktopApp();
  const [moments, setMoments] = useState<Moments>(NO_MOMENTS);
  const [now, setNow] = useState(Date.now);
  const [callLevel, setCallLevel] = useState<{ level: number; at: number } | null>(null);
  const add = (moment: Omit<Moment, 'came'>) => { const came = Date.now(); setNow(came); setMoments((old) => happen(old, { ...moment, came })); };
  const end = (kind: MomentKind, id?: string) => setMoments((old) => keep(old, (item) => item.kind !== kind || (id !== undefined && item.id !== id)));
  const wants = useRef(help);
  wants.current = help;

  const off = MOMENT_KINDS.filter((kind) => !help[kind]).join();
  useEffect(() => { const kinds = off.split(','); setMoments((old) => keep(old, ({ kind }) => !kinds.includes(kind))); }, [off]);

  const call = help.call ? computer?.call ?? undefined : undefined;
  const callStart = useRef(0);
  const hasPicture = useRef(dialHasPicture);
  hasPicture.current = dialHasPicture;
  useEffect(() => {
    if (!call) return;
    callStart.current = Date.now();
    add({ kind: 'call', id: call, title: programName(call), detail: '', ...(hasPicture.current ? { until: Date.now() + BRIEF } : {}) });
    return () => end('call');
  }, [call]);

  const told = useRef(new Set<string>());
  const rings = help.timer ? rung.map(({ id }) => id).join('\n') : '';
  useEffect(() => {
    const ids = rings ? rings.split('\n') : [];
    const fresh = ids.filter((id) => !told.current.has(id));
    setMoments((old) => {
      const left = keep(old, ({ kind, id }) => kind !== 'timer' || ids.includes(id));
      return fresh.reduce((next, id) => happen(next, { kind: 'timer', id, title: rung.find((item) => item.id === id)?.name ?? t('Koniec czasu'), detail: t('obrót: +1 min'), came: Date.now() }), left);
    });
    told.current = new Set(ids);
  }, [rings]);

  // What has already waited when the application starts, or what the user looks at, is not news.
  const waiting = claude.sessions.filter(({ state }) => state === 'asks' || state === 'done');
  const toldOf = useRef<Record<string, string>>({});
  const opened = useRef(Date.now());
  const news = JSON.stringify(waiting.map(({ id, state, since }) => [id, `${state}${since}`]));
  useEffect(() => {
    const now_ = Object.fromEntries(JSON.parse(news) as [string, string][]);
    const fresh = waiting.filter(({ id, since }) => since > opened.current && toldOf.current[id] !== now_[id]);
    toldOf.current = now_;
    setMoments((old) => keep(old, ({ kind, id }) => kind !== 'claude' || id in now_));
    if (!help.claude) return;
    for (const session of fresh) {
      if (claude.question?.session === session.id) continue;
      void isClaudeSessionSeen(session.id).catch(() => false).then((seen) => {
        // It may have gone on in the meantime.
        if (!seen && toldOf.current[session.id] === now_[session.id]) add({ kind: 'claude', id: session.id, title: session.project, detail: [session.provider === 'claude' ? undefined : PROVIDER_NAMES[session.provider], stateText(session.state), session.state === 'asks' ? toolText(session.tool) : undefined].filter(Boolean).join(' · ') });
      });
    }
  }, [news]);

  const started = useRef(Date.now());
  const track = song?.playing ? `${song.title}\n${song.artist}` : '';
  useEffect(() => {
    if (!help.song || !track || dialShowsSong || Date.now() - started.current < START) return;
    const [title, artist] = track.split('\n');
    add({ kind: 'song', id: track, title: title || artist, detail: title ? artist : '' });
  }, [track]);
  // The cover comes a moment after the title.
  const cover = song?.picture;
  useEffect(() => { if (cover) setMoments((old) => ({ ...old, list: old.list.map((item) => item.kind === 'song' && item.id === track ? { ...item, picture: cover } : item) })); }, [cover, track]);

  useEffect(() => {
    if (!desktop) return;
    const stop = subscribeMoments((isNew) => {
      // Something else is in the clipboard now.
      if (!isNew) { end('screenshot'); return; }
      if (!wants.current.screenshot) return;
      takeScreenshot().then(songCover).then((picture) => add({ kind: 'screenshot', id: String(Date.now()), title: t('Zrzut ekranu'), detail: '', picture }), () => {});
    }, ({ path, name, document }) => {
      if (wants.current.download) add({ kind: 'download', id: path, title: t('Pobrano'), detail: name, document });
    }, (input) => receive.current(input));
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten()); };
  }, [desktop, notify]);

  // The dial gives its movements away only when the user has seen why.
  const guest = picker.open || takesDial(moments);
  useEffect(() => {
    if (!desktop || !guest) return;
    const timeout = window.setTimeout(() => void setDialGuest(dial, true).catch(() => {}), picker.open ? picker.delay ?? 0 : MEANT_BEFORE);
    return () => { window.clearTimeout(timeout); void setDialGuest(dial, false).catch(() => {}); };
  }, [desktop, guest, picker.open, dial]);

  useEffect(() => onTryMoment(() => add({ kind: 'song', id: `try\n${Date.now()}`, title: song?.title || t('Tytuł utworu'), detail: song ? song.artist : t('Wykonawca'), ...(cover ? { picture: cover } : {}) })));

  const ends = nextEnd(moments);
  useEffect(() => {
    if (ends === Infinity) return;
    const timeout = window.setTimeout(() => setMoments((old) => expire(old, Date.now())), Math.max(0, ends - Date.now()) + 20);
    return () => window.clearTimeout(timeout);
  }, [ends]);

  // Only a call shows its time in seconds. What is left of the others is drawn without this.
  const some = moments.list.some(({ kind }) => kind === 'call');
  useEffect(() => {
    if (!some) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [some]);

  const pressed = useRef<{ at: number; timeout: number } | null>(null);
  const receive = useRef<(input: GuestInput) => void>(() => {});
  receive.current = (input) => {
    if (picker.open) { picker.receive(input); return; }
    const moment = shownMoment(moments);
    const fail = (error: unknown) => notify(errorText(error));
    const drop = () => { if (moment) setMoments((old) => keep(old, (item) => item.kind !== moment.kind || item.id !== moment.id)); };
    if (moment?.until !== undefined) setMoments((old) => prolong(old, Date.now()));
    if (input.type === 'down') { pressed.current = { at: Date.now(), timeout: window.setTimeout(() => { pressed.current = null; drop(); }, PUT_AWAY) }; return; }
    if (input.type === 'up') {
      const press = pressed.current;
      pressed.current = null;
      if (press) window.clearTimeout(press.timeout);
      if (!press || !moment) return;
      if (moment.kind === 'call') { tryAction({ type: 'mute' }).catch(fail); return; }
      drop();
      if (moment.kind === 'screenshot') tryAction({ type: 'paste' }).catch(fail);
      if (moment.kind === 'download') openDownload(moment.id).catch(fail);
      if (moment.kind === 'timer') stopTimer(moment.id);
      if (moment.kind === 'claude') showClaudeSession(moment.id).catch(fail);
      return;
    }
    if (moments.list.length > 1) { setMoments((old) => old.list.length > 1 ? nextMoment(old, input.steps) : old); return; }
    if (moment?.kind === 'timer') { drop(); addMinute(moment.id); }
    if (moment?.kind === 'call') {
      tryAction({ type: 'appVolume', param: moment.id }, input.steps).then(() => window.setTimeout(() => {
        readProgramLevel(moment.id).then((level) => { if (level !== null) setCallLevel({ level, at: Date.now() }); }, () => {});
      }, LEVEL_DELAY)).catch(fail);
    }
  };

  const shown = shownMoment(moments);
  if (!shown) return undefined;
  const muted = computer?.microphoneMuted === true;
  const level = callLevel && now - callLevel.at < LEVEL_TIME ? callLevel.level : undefined;
  const press = shown.kind === 'call' ? muted ? t('włącz') : t('wycisz')
    : shown.kind === 'screenshot' ? t('wklej') : shown.kind === 'timer' ? t('wyłącz') : shown.kind === 'claude' ? t('pokaż okno') : shown.kind === 'download' ? shown.document ? t('otwórz') : t('pokaż folder') : undefined;
  const face = momentFace(moments, style, muted, turn, press);
  if (!face?.moment || shown.kind !== 'call') return face;
  const time = duration(Math.max(0, Math.floor((now - callStart.current) / 1000)));
  return { ...face, moment: { ...face.moment, title: muted ? t('Wyciszony') : t('Mówisz'), detail: level === undefined ? [time, computer?.callName].filter(Boolean).join(' · ') : t('Głośność {0}%', level), ...(level === undefined ? {} : { ring: level / 100 }) } };
}
