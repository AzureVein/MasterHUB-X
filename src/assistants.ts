/** The same as in crates/claude-link. */
export type Provider = 'claude' | 'codex' | 'gemini';
export const PROVIDERS: Provider[] = ['claude', 'codex', 'gemini'];
export const PROVIDER_NAMES: Record<Provider, string> = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini' };
/** The program that works with the account of the user. */
export const PROGRAM_NAMES: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity' };
export const PROGRAM_PAGES: Record<Exclude<Provider, 'claude'>, string> = { codex: 'https://developers.openai.com/codex/cli', gemini: 'https://antigravity.google/docs/install' };
/** The same texts are in crates/action-engine/src/plan.rs. */
export const ASSISTANTS = ['Wybrany asystent', ...PROVIDERS.map((id) => PROVIDER_NAMES[id])];

export const isProvider = (value: unknown): value is Provider => PROVIDERS.includes(value as Provider);

/** How a program of another provider looks on this computer. */
export interface OtherSetup {
  provider: Exclude<Provider, 'claude'>;
  installed: boolean;
  /** Only its application with a window is here. It tells about its sessions, but it can be neither asked nor signed in from here. */
  onlyApplication: boolean;
  /** It tells about its sessions. */
  on: boolean;
  answers: boolean;
  /** Its entries start a program from another place. */
  elsewhere: boolean;
  /** Null when it does not tell. */
  signedIn: boolean | null;
}

/** Whether it can be the assistant. */
export const talks = ({ installed, onlyApplication }: OtherSetup) => installed && !onlyApplication;

/** What a knob or a fader says: steps, or a percent. */
export interface Adjusting { by: number | null; to: number | null }

/** Turning goes round, and a fader has a place for each of them. */
export function nextProvider(now: Provider, all: Provider[], { by, to }: Adjusting): Provider {
  if (!all.length) return now;
  if (to !== null) return all[Math.round(to * (all.length - 1) / 100)];
  const at = all.indexOf(now);
  return at < 0 ? all[0] : all[(at + (by ?? 0) % all.length + all.length) % all.length];
}
