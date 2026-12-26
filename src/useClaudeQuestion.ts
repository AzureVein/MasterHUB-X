import { useEffect, useRef, useState } from 'react';
import { commandPages, optionsOf, type ClaudeQuestion } from './claude';
import { errorText } from './i18n';
import { answerClaude, claudeQuestionRead, type GuestInput } from './lib';
import { MEANT_BEFORE, PUT_AWAY } from './moments';
import type { PlaylistPicker } from './usePlaylists';

const COLORS = { allow: '#5fc78e', deny: '#ff6b74', choice: '#a98bff', command: '#f5b556' };

/** What turning goes through. `answer` is the number that the answer has for Claude. */
interface Step { title: string; lines?: string[]; answer?: number; color: string }

/** A command is read first, page by page. Refusing comes before allowing, so that pressing on without reading allows nothing. */
function stepsOf(question: ClaudeQuestion): Step[] {
  const options = optionsOf(question);
  if (question.kind === 'choice') return options.map((title, answer) => ({ title, answer, color: COLORS.choice }));
  const [allow, deny] = [{ title: options[0], answer: 0, color: COLORS.allow }, { title: options[1], answer: 1, color: COLORS.deny }];
  return question.kind === 'permission' ? [allow, deny] : [...commandPages(question.text).map((lines) => ({ title: '', lines, color: COLORS.command })), deny, allow];
}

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
  const steps = question ? stepsOf(question) : [];
  const place = Math.min(at, steps.length - 1);
  // The last page of the command is on the screen.
  const read = question?.kind === 'command' && Boolean(steps[place]) && !steps[place + 1]?.lines;
  useEffect(() => { if (read && id !== undefined) claudeQuestionRead(id).catch((error) => notify(errorText(error))); }, [read, id, notify]);
  if (!question) return { open: false, receive: () => {} };
  const answer = (index: number | null) => {
    if (answered.current === question.id) return;
    answerClaude(question.id, index).then((taken) => { if (taken) answered.current = question.id; }, (error) => notify(errorText(error)));
  };
  const receive = (input: GuestInput) => {
    if (input.type === 'turn') {
      const next = place + Math.sign(input.steps);
      setAt(question.kind === 'command' ? Math.min(steps.length - 1, Math.max(0, next)) : (next + steps.length) % steps.length);
      return;
    }
    if (input.type === 'down') { pressed.current = { timeout: window.setTimeout(() => { pressed.current = null; answer(null); }, PUT_AWAY) }; return; }
    const press = pressed.current;
    pressed.current = null;
    if (!press) return;
    window.clearTimeout(press.timeout);
    const chosen = steps[place].answer;
    if (chosen === undefined) setAt(place + 1); else answer(chosen);
  };
  const { title, lines, color } = steps[place];
  return {
    open: true, delay: MEANT_BEFORE, receive,
    face: { screen: 'dial', turn, color: '#ffffff', moment: { kind: 'question', style: 'ring', title, ...(lines ? { lines } : {}), detail: question.text, countdown: { came: question.came, stays: question.until - question.came }, color, count: steps.length, at: place } },
  };
}
