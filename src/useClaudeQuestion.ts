import { useEffect, useRef, useState } from 'react';
import { ANSWER_SECONDS, optionsOf, type ClaudeQuestion } from './claude';
import { errorText } from './i18n';
import { answerClaude, type GuestInput } from './lib';
import { MEANT_BEFORE, PUT_AWAY } from './moments';
import type { PlaylistPicker } from './usePlaylists';

const COLORS = { allow: '#5fc78e', deny: '#ff6b74', choice: '#a98bff' };

/** A question of Claude on the dial: turning goes through the answers, a press chooses one, and holding leaves the question to the window of Claude. */
export function useClaudeQuestion(question: ClaudeQuestion | null, turn: number, notify: (message: string) => void): PlaylistPicker {
  const id = question?.id;
  const [at, setAt] = useState(0);
  const pressed = useRef<{ timeout: number } | null>(null);
  const answered = useRef<number | undefined>(undefined);
  useEffect(() => {
    setAt(0);
    return () => { if (pressed.current) window.clearTimeout(pressed.current.timeout); pressed.current = null; };
  }, [id]);
  if (!question) return { open: false, receive: () => {} };
  const options = optionsOf(question);
  const place = Math.min(at, options.length - 1);
  const answer = (index: number | null) => {
    if (answered.current === question.id) return;
    answerClaude(question.id, index).then((taken) => { if (taken) answered.current = question.id; }, (error) => notify(errorText(error)));
  };
  const receive = (input: GuestInput) => {
    if (input.type === 'turn') { setAt((place + Math.sign(input.steps) + options.length) % options.length); return; }
    if (input.type === 'down') { pressed.current = { timeout: window.setTimeout(() => { pressed.current = null; answer(null); }, PUT_AWAY) }; return; }
    const press = pressed.current;
    pressed.current = null;
    if (!press) return;
    window.clearTimeout(press.timeout);
    answer(place);
  };
  const color = question.kind === 'choice' ? COLORS.choice : place ? COLORS.deny : COLORS.allow;
  const came = question.until - ANSWER_SECONDS * 1000;
  return {
    open: true, delay: MEANT_BEFORE, receive,
    face: { screen: 'dial', turn, color: '#ffffff', moment: { kind: 'question', style: 'ring', title: options[place], detail: question.text, countdown: { came, stays: ANSWER_SECONDS * 1000 }, color, count: options.length, at: place } },
  };
}
