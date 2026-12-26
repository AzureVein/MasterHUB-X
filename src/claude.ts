import { t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';
import type { Widget } from './widgets.ts';

/** The same as in crates/claude-link. */
export type ClaudeSessionState = 'ready' | 'working' | 'asks' | 'done';
export interface ClaudeSession {
  id: string;
  /** Place on the list, from 0. */
  slot: number;
  project: string;
  state: ClaudeSessionState;
  /** What it asks about. */
  tool: string | null;
  since: number;
}
export interface ClaudeQuestion {
  id: number;
  session: string;
  project: string;
  kind: 'permission' | 'choice';
  text: string;
  /** Empty for a permission. */
  options: string[];
  /** When it goes back to the window of Claude, in milliseconds. */
  until: number;
}
export interface ClaudeState { sessions: ClaudeSession[]; /** Id of the session that needs the user the most, or that was chosen by turning. */ front: string | null; question: ClaudeQuestion | null }
export const NO_CLAUDE: ClaudeState = { sessions: [], front: null, question: null };

/** How the settings of Claude on this computer look. */
export interface ClaudeSetup {
  /** Claude Code tells about its sessions. */
  on: boolean;
  answers: boolean;
  /** Its entries start a program from another place. */
  elsewhere: boolean;
  tools: boolean;
  installed: boolean;
  /** For adding the tools by hand. */
  command: string;
}

/** Seconds for an answer on the modules, as in crates/claude-link/src/hooks.rs. */
export const ANSWER_SECONDS = 30;
/** The same texts are in crates/action-engine/src/plan.rs. */
export const SESSION_PLACES = ['Najpilniejsza', 'Pierwsza', 'Druga', 'Trzecia', 'Czwarta', 'Piąta'];
export const ANSWER_PLACES = ['Pierwsza', 'Druga', 'Trzecia', 'Czwarta', 'W oknie Claude'];

const WORDS: Record<ClaudeSessionState, string> = { ready: 'Gotowa', working: 'Pracuje', asks: 'Pyta', done: 'Skończone' };
/** Backgrounds of the keys. They come from HubDeck (see THIRD_PARTY_NOTICES.md). */
const TINTS: Record<ClaudeSessionState, string> = { ready: '#2a2933', working: '#1e3a8a', asks: '#b45309', done: '#166534' };
const [ALLOW, DENY, CHOICE] = ['#166534', '#7f1d1d', '#3b2a7a'];

/** Names of tools that say nothing to people. */
const TOOL_WORDS: Record<string, string> = { AskUserQuestion: 'pytanie', ExitPlanMode: 'plan' };
export const toolText = (tool: string | null): string | undefined => tool ? TOOL_WORDS[tool] ? t(TOOL_WORDS[tool]) : tool.split('__').at(-1) : undefined;
export const stateText = (state: ClaudeSessionState): string => t(WORDS[state]);

export const optionsOf = ({ kind, options }: ClaudeQuestion): string[] => kind === 'permission' ? [t('Zezwól'), t('Odmów')] : options;

function sessionOf({ param }: Action, { sessions, front }: ClaudeState): ClaudeSession | undefined {
  const place = Math.max(0, SESSION_PLACES.indexOf(param ?? ''));
  return sessions.find((session) => place ? session.slot === place - 1 : session.id === front);
}

/** What the screen of a function shows: a session as a value, and an answer as a text on its own. */
export interface ClaudeLook { widget?: Widget; tint?: string; caption?: string; /** Nothing but the caption, in several lines. */ bare?: true; status?: ObsStatus }

export function claudeLook(action: Action | undefined, state: ClaudeState): ClaudeLook {
  if (action?.type === 'claudeAnswer') {
    const { question } = state;
    const place = Math.max(0, ANSWER_PLACES.indexOf(action.param ?? ''));
    if (!question) return { status: 'missing' };
    if (place === ANSWER_PLACES.length - 1) return { caption: t('W oknie Claude'), bare: true, tint: TINTS.ready };
    const text = optionsOf(question)[place];
    return text ? { caption: text, bare: true, tint: question.kind === 'choice' ? CHOICE : place ? DENY : ALLOW } : { status: 'missing' };
  }
  if (action?.type !== 'claudeSession' && action?.type !== 'claudeBrowse') return {};
  const session = sessionOf(action, state);
  if (!session) return action.param && action.param !== SESSION_PLACES[0] ? { status: 'missing' } : {};
  const detail = session.state === 'asks' ? toolText(session.tool) : undefined;
  return { widget: { label: session.project, value: stateText(session.state), ...(detail ? { detail } : {}) }, tint: TINTS[session.state] };
}

export const CLAUDE_OFF: ClaudeSetup = { on: false, answers: false, elsewhere: false, tools: false, installed: true, command: '' };

/** Null while the function can work. */
export function claudeProblem(action: Action | undefined, setup: ClaudeSetup): string | null {
  if (!action?.type.startsWith('claude')) return null;
  if (!setup.on) return t('Włącz stan sesji w zakładce Integracje, w Claude.');
  return action.type === 'claudeAnswer' && !setup.answers ? t('Włącz odpowiadanie z modułów w zakładce Integracje, w Claude.') : null;
}
