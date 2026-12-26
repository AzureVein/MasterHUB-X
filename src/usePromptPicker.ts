import { useCallback, useEffect, useRef, useState } from 'react';
import { promptList, promptParts, waitingSession, type ClaudeState } from './claude';
import { errorText, t } from './i18n';
import { inDesktopApp, subscribePrompts, tryAction, type GuestInput } from './lib';
import { PUT_AWAY } from './moments';
import { movedTo, PICK_TIME } from './playlistPicker';
import type { PlaylistPicker } from './usePlaylists';

const [WAITS, NOBODY] = ['#e58a5f', '#6d6880'];

/** `came` is the time of the last movement. */
interface Shown { param: string; index: number; came: number }

/** Choosing a prompt from a list: turning goes to the next one, a press sends it to Claude, and holding closes the list. */
export function usePromptPicker(claude: ClaudeState, turn: number, notify: (message: string) => void): PlaylistPicker {
  const [shown, setShown] = useState<Shown | null>(null);
  const latest = useRef({ shown, claude });
  latest.current = { shown, claude };
  /** The last choice on each list. */
  const last = useRef(new Map<string, number>());
  const closing = useRef(0);
  const pressed = useRef(0);

  // Movements may come faster than the window is drawn.
  const show = useCallback((next: Omit<Shown, 'came'> | null) => {
    const now = next && { ...next, came: Date.now() };
    latest.current.shown = now;
    setShown(now);
    window.clearTimeout(closing.current);
    if (now) closing.current = window.setTimeout(() => show(null), PICK_TIME);
  }, []);

  const choose = useCallback(() => {
    const { shown: now, claude: state } = latest.current;
    if (!now) return;
    const { place } = promptParts(now.param);
    if (!waitingSession(place, state)) { notify(t('Żadna sesja Claude nie czeka teraz na polecenie.')); show(now); return; }
    last.current.set(now.param, now.index);
    show(null);
    tryAction({ type: 'claudePrompt', param: `${place}\n${promptList(now.param)[now.index]}` }).catch((error) => notify(errorText(error)));
  }, [notify, show]);

  const open = useCallback((param: string) => {
    if (latest.current.shown?.param === param) choose(); else show({ param, index: Math.min(last.current.get(param) ?? 0, promptList(param).length - 1) });
  }, [choose, show]);

  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribePrompts(open);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [open, notify]);
  useEffect(() => () => { window.clearTimeout(closing.current); window.clearTimeout(pressed.current); }, []);

  const receive = useCallback((input: GuestInput) => {
    const { shown: now } = latest.current;
    if (input.type === 'turn') {
      if (now) show({ ...now, index: movedTo(now.index, promptList(now.param).length, { by: Math.sign(input.steps), to: null }) });
      return;
    }
    const held = pressed.current;
    window.clearTimeout(held);
    pressed.current = 0;
    if (input.type === 'down') pressed.current = window.setTimeout(() => { pressed.current = 0; show(null); }, PUT_AWAY);
    else if (held) choose();
  }, [choose, show]);

  if (!shown) return { open: false, receive };
  const texts = promptList(shown.param);
  const session = waitingSession(promptParts(shown.param).place, claude);
  return {
    open: true, receive,
    face: { screen: 'dial', turn, color: '#ffffff', moment: {
      kind: 'question', style: 'ring', title: texts[shown.index], detail: `${session?.project ?? t('Nikt nie czeka')} · ${shown.index + 1} / ${texts.length}`,
      countdown: { came: shown.came, stays: PICK_TIME }, color: session ? WAITS : NOBODY, count: 0, at: 0,
    } },
  };
}
