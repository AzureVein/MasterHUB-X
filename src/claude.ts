import { ASSISTANTS, PROGRAM_NAMES, PROVIDER_NAMES, PROVIDERS, type OtherSetup, type Provider } from './assistants.ts';
import { locale, t } from './i18n.ts';
import type { ObsStatus } from './obs.ts';
import type { Action } from './types.ts';
import type { Widget } from './widgets.ts';

/** The same as in crates/claude-link. */
export type ClaudeSessionState = 'ready' | 'working' | 'asks' | 'done';
export interface ClaudeSession {
  /** A prompt can be sent to it, and its work can be interrupted. */
  terminal: boolean;
  provider: Provider;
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
  provider: Provider;
  session: string;
  project: string;
  kind: 'permission' | 'choice' | 'command';
  text: string;
  /** Empty for a permission and for a command. */
  options: string[];
  /** In milliseconds. */
  came: number;
  /** When it goes back to the window of Claude, in milliseconds. */
  until: number;
}
/** Percent, and when it starts anew. */
export interface ClaudeLimit { used: number; resets: number }
export interface AiLimits { hours: ClaudeLimit | null; week: ClaudeLimit | null }
export interface ClaudeState { /** When each program has last told something, since this one started. */ heard: Partial<Record<Provider, number>>; limits: AiLimits; /** Of the subscription of ChatGPT. */ codex: AiLimits; sessions: ClaudeSession[]; /** Id of the session that needs the user the most, or that was chosen by turning. */ front: string | null; question: ClaudeQuestion | null }
export const NO_CLAUDE: ClaudeState = { heard: {}, limits: { hours: null, week: null }, codex: { hours: null, week: null }, sessions: [], front: null, question: null };

/** How the settings of Claude on this computer look. */
export interface ClaudeSetup {
  /** Claude Code tells about its sessions. */
  on: boolean;
  answers: boolean;
  /** Its entries start a program from another place. */
  elsewhere: boolean;
  /** Claude Code tells the limits through its status line. */
  limits: boolean;
  /** The user has a status line of their own, which stays. */
  otherLine: boolean;
  tools: boolean;
  installed: boolean;
  /** For adding the tools by hand. */
  command: string;
}

/** The same texts are in crates/action-engine/src/plan.rs. */
export const SESSION_PLACES = ['Najpilniejsza', 'Pierwsza', 'Druga', 'Trzecia', 'Czwarta', 'Piąta'];
/** The same texts are in crates/action-engine/src/plan.rs. */
export const STOP_PLACES = ['Pracująca', ...SESSION_PLACES.slice(1)];
export const LIMITS = ['Pięć godzin', 'Tydzień', 'ChatGPT: pięć godzin', 'ChatGPT: tydzień'];
const LIMITS_OF = ['claude', 'codex'] as const;
/** Whose limit a function shows. The programs of the others are asked about their limits only while something shows them. */
export const limitOf = (action?: Action) => action?.type === 'claudeLimit' ? LIMITS_OF[Math.max(0, Math.floor(LIMITS.indexOf(action.param ?? '') / 2))] : null;
export const TERMINAL = 'Terminal';
/** A place on the list of sessions in the first line, and the prompt in the others. */
export function promptParts(param = ''): { place: string; text: string } {
  const [place, ...text] = param.split('\n');
  return { place, text: text.join('\n') };
}
/** A folder, a place and a prompt, each from its own line. */
export function newSessionParts(param = ''): { folder: string; terminal: boolean; text: string } {
  const [folder, place, ...text] = param.split('\n');
  return { folder, terminal: place === TERMINAL, text: text.join('\n') };
}
export const newSessionText = ({ folder, terminal, text }: ReturnType<typeof newSessionParts>) => [folder, terminal ? TERMINAL : '', text].join('\n').trimEnd();
export const ANSWER_PLACES = ['Pierwsza', 'Druga', 'Trzecia', 'Czwarta', 'W oknie Claude'];

/** The places as the Studio shows them. What they mean would not be clear from one word. */
export function placeText(type: 'claudeSession' | 'claudeStop' | 'claudeAnswer', place: string, sessions: ClaudeSession[]): string {
  if (type === 'claudeAnswer') return t(['Pierwsza na liście, a przy zgodach „Zezwól”', 'Druga na liście, a przy zgodach „Odmów”', 'Trzecia na liście', 'Czwarta na liście', 'Bez odpowiedzi: przenieś pytanie do okna Claude'][ANSWER_PLACES.indexOf(place)]);
  if (place === SESSION_PLACES[0]) return t('Najpilniejsza: ta, która teraz Cię potrzebuje');
  if (place === STOP_PLACES[0]) return t('Ta, która zaczęła pracę ostatnia');
  const number = SESSION_PLACES.indexOf(place);
  const session = sessions.find(({ slot }) => slot === number - 1);
  return session ? t('Sesja {0}, teraz: {1}', number, session.project) : t('Sesja {0}, teraz wolne miejsce', number);
}

const WORDS: Record<ClaudeSessionState, string> = { ready: 'Gotowa', working: 'Pracuje', asks: 'Pyta', done: 'Skończone' };
/** Backgrounds of the keys. They come from HubDeck (see THIRD_PARTY_NOTICES.md). */
const TINTS: Record<ClaudeSessionState, string> = { ready: '#2a2933', working: '#1e3a8a', asks: '#b45309', done: '#166534' };
const [ALLOW, DENY, CHOICE] = ['#166534', '#7f1d1d', '#3b2a7a'];

/** Names of tools that say nothing to people. */
const TOOL_WORDS: Record<string, string> = { AskUserQuestion: 'pytanie', ExitPlanMode: 'plan' };
export const toolText = (tool: string | null): string | undefined => tool ? TOOL_WORDS[tool] ? t(TOOL_WORDS[tool]) : tool.split('__').at(-1) : undefined;
export const stateText = (state: ClaudeSessionState): string => t(WORDS[state]);

export const optionsOf = ({ kind, options }: ClaudeQuestion): string[] => kind === 'choice' ? options : [t('Zezwól'), t('Odmów')];

/** Letters of one line and lines of one page of a command on the dial. They all have the same width. */
const [LINE, PAGE] = [20, 6];
/** Wide letters take two places. */
const places = (letter: string) => letter.codePointAt(0)! >= 0x1100 ? 2 : 1;

/** The whole command in lines and pages. Nothing is left out, because the user decides about all of it. */
export function commandPages(text: string): string[][] {
  const lines: string[] = [];
  let line = '';
  let used = 0;
  const close = () => { lines.push(line); line = ''; used = 0; };
  for (const word of text.match(/\S+|\s+/gu) ?? []) {
    const long = [...word].reduce((sum, letter) => sum + places(letter), 0);
    if (line && used + long > LINE && long <= LINE) close();
    for (const letter of word) {
      // A space between two lines ends the first one, so that the next one starts at the edge.
      if (word !== ' ' && used + places(letter) > LINE) close();
      line += letter;
      used += places(letter);
    }
  }
  if (line) close();
  return Array.from({ length: Math.ceil(lines.length / PAGE) }, (_, index) => lines.slice(index * PAGE, (index + 1) * PAGE));
}

function sessionOf({ param }: Action, { sessions, front }: ClaudeState): ClaudeSession | undefined {
  const place = Math.max(0, SESSION_PLACES.indexOf(param ?? ''));
  return sessions.find((session) => place ? session.slot === place - 1 : session.id === front);
}

/** The session at this place, when a prompt can go to it. */
export function waitingSession(place: string, state: ClaudeState): ClaudeSession | undefined {
  const session = sessionOf({ type: 'claudeSession', param: place }, state);
  return session?.state === 'ready' || session?.state === 'done' ? session : undefined;
}

/** Prompts to choose from, one in a line. */
export const promptList = (param?: string): string[] => promptParts(param).text.split('\n').map((text) => text.trim()).filter(Boolean);

/** What the screen of a function shows: a session as a value, and an answer as a text on its own. */
export interface ClaudeLook { widget?: Widget; tint?: string; caption?: string; /** Nothing but the caption, in several lines. */ bare?: true; status?: ObsStatus }

/** Above this the limit is close. */
const NEARLY = 90;
function limitWidget(place: number, { limits, codex }: ClaudeState): Widget {
  const week = place % 2 === 1;
  const all = [limits, codex][Math.floor(place / 2)];
  const limit = week ? all.week : all.hours;
  const label = [t('Limit 5 h'), t('Limit tyg.'), t('GPT 5 h'), t('GPT tyg.')][place];
  if (!limit) return { label, value: '–' };
  const until = new Date(limit.resets);
  const time = until.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return { label, value: String(Math.round(limit.used)), unit: '%', detail: week ? `${until.toLocaleDateString(locale(), { weekday: 'short' })} ${time}` : t('do {0}', time), fraction: limit.used / 100, alert: limit.used >= NEARLY };
}

export function claudeLook(action: Action | undefined, state: ClaudeState, assistant: Provider = 'claude'): ClaudeLook {
  if (action?.type === 'assistant') return { caption: PROVIDER_NAMES[PROVIDERS[ASSISTANTS.indexOf(action.param ?? '') - 1] ?? assistant] };
  if (action?.type === 'claudeLimit') return { widget: limitWidget(Math.max(0, LIMITS.indexOf(action.param ?? '')), state) };
  if (action?.type === 'claudePrompt' || action?.type === 'claudePick') return waitingSession(promptParts(action.param).place, state) ? {} : { status: 'missing' };
  if (action?.type === 'claudeStop') {
    const slot = STOP_PLACES.indexOf(action.param ?? '') - 1;
    return state.sessions.some((session) => session.terminal && session.state === 'working' && (slot < 0 || session.slot === slot)) ? {} : { status: 'missing' };
  }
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
  const detail = (session.state === 'asks' ? toolText(session.tool) : undefined) ?? (session.provider === 'claude' ? undefined : PROVIDER_NAMES[session.provider]);
  return { widget: { label: session.project, value: stateText(session.state), ...(detail ? { detail } : {}) }, tint: TINTS[session.state] };
}

export const CLAUDE_OFF: ClaudeSetup = { on: false, answers: false, elsewhere: false, limits: false, otherLine: false, tools: false, installed: true, command: '' };

/** Null while the function can work. */
export function claudeProblem(action: Action | undefined, setup: ClaudeSetup, others: OtherSetup[] = []): string | null {
  if (!action?.type.startsWith('claude') || action.type === 'claudeNew') return null;
  const other = (what: (setup: OtherSetup) => boolean) => others.some(what);
  const whose = limitOf(action);
  if (whose && whose !== 'claude') return other(({ provider, signedIn }) => provider === whose && signedIn !== false) ? null : t('Zainstaluj {0} i zaloguj się w nim, żeby zobaczyć limit {1}.', PROGRAM_NAMES[whose], PROVIDER_NAMES[whose]);
  if (action.type === 'claudeLimit') return setup.limits ? null : t('Włącz limit subskrypcji w zakładce Integracje, w Claude.');
  const shared = action.type === 'claudeSession' || action.type === 'claudeBrowse' || action.type === 'claudeAnswer';
  if (!setup.on && !(shared && other(({ on }) => on))) return t('Włącz stan sesji w zakładce Integracje, przy swoim AI.');
  return action.type === 'claudeAnswer' && !setup.answers && !other(({ answers }) => answers) ? t('Włącz odpowiadanie z modułów w zakładce Integracje, przy swoim AI.') : null;
}
