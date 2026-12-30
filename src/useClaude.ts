import { createContext, useCallback, useEffect, useRef, useState } from 'react';
import { PROGRAM_NAMES, type OtherSetup, type Provider } from './assistants';
import { CLAUDE_OFF, NO_CLAUDE, type ClaudeSetup, type ClaudeState } from './claude';
import { runTool, type ToolContext, type ToolResult } from './claudeTools';
import { errorText, t } from './i18n';
import { checkAction, claudeResult, getClaudeAccount, getClaudeSetup, getOtherSetups, inDesktopApp, listInstalledPrograms, setClaude, signInClaude, signInOther, signOutClaude, subscribeClaude, subscribeClaudeAccount, subscribeClaudeCalls, subscribeOtherAccount } from './lib';

export interface ClaudeAccount {
  /** Undefined until Claude Code tells it. */
  signedIn?: boolean;
  /** The window for signing in is open. */
  signing: boolean;
  /** Grows with every new sign-in that was seen. */
  signIns: number;
  check: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** The programs of the other providers. */
export interface OtherAi {
  setups: OtherSetup[];
  /** Whose window for signing in is open. */
  signing: Provider | null;
  refresh: () => Promise<void>;
  signIn: (provider: Provider, out: boolean) => Promise<void>;
}

export interface Claude { others: OtherAi; account: ClaudeAccount; state: ClaudeState; setup: ClaudeSetup; /** Reads the settings of Claude Code again. */ refresh: () => Promise<void> }
export const ClaudeContext = createContext<Claude>({ others: { setups: [], signing: null, refresh: async () => {}, signIn: async () => {} }, account: { signing: false, signIns: 0, check: async () => {}, signIn: async () => {}, signOut: async () => {} }, state: NO_CLAUDE, setup: CLAUDE_OFF, refresh: async () => {} });

function useClaudeAccount(notify: (message: string) => void): ClaudeAccount {
  const [{ signedIn, signIns }, setAccount] = useState<{ signedIn?: boolean; signIns: number }>({ signIns: 0 });
  const [signing, setSigning] = useState(false);
  /** An account that has expired still counts as signed in, so only a change or a finished sign-in tells that it works again. */
  const learn = useCallback((now: boolean | null, finished = false) => setAccount((before) => ({ signedIn: now ?? undefined, signIns: before.signIns + (now && (finished || before.signedIn === false) ? 1 : 0) })), []);
  const check = useCallback(() => inDesktopApp() ? getClaudeAccount().then((now) => learn(now), (error) => notify(errorText(error))) : Promise.resolve(), [learn, notify]);
  const signIn = useCallback(async () => {
    setSigning(true);
    try {
      await signInClaude();
      notify(t('Dokończ logowanie w oknie, które się otworzyło.'));
    } catch (error) { setSigning(false); notify(errorText(error)); }
  }, [notify]);
  const signOut = useCallback(async () => {
    try {
      learn(await signOutClaude());
      notify(t('Claude Code jest wylogowany.'));
    } catch (error) { notify(errorText(error)); }
  }, [learn, notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeClaudeAccount((now) => {
      setSigning(false);
      learn(now, true);
      notify(now ? t('Claude Code jest zalogowany.') : t('Logowanie do Claude nie zostało dokończone.'));
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [learn, notify]);
  // The user may have signed in elsewhere, for example in a terminal.
  useEffect(() => {
    if (signedIn !== false) return;
    const look = () => void check();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [signedIn, check]);
  return { signedIn, signing, signIns, check, signIn, signOut };
}

function useOtherAi(notify: (message: string) => void): OtherAi {
  const [setups, setSetups] = useState<OtherSetup[]>([]);
  const [signing, setSigning] = useState<Provider | null>(null);
  const refresh = useCallback(() => inDesktopApp() ? getOtherSetups().then(setSetups, (error) => notify(errorText(error))) : Promise.resolve(), [notify]);
  const signIn = useCallback(async (provider: Provider, out: boolean) => {
    if (!out) setSigning(provider);
    try {
      await signInOther(provider, out);
      if (!out) { notify(t('Dokończ logowanie w oknie, które się otworzyło.')); return; }
      await refresh();
      notify(t('{0} jest wylogowany.', PROGRAM_NAMES[provider]));
    } catch (error) { setSigning(null); notify(errorText(error)); }
  }, [notify, refresh]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    void refresh();
    const stop = subscribeOtherAccount(() => { setSigning(null); void refresh(); });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify, refresh]);
  return { setups, signing, refresh, signIn };
}

export function useClaude(notify: (message: string) => void): Claude {
  const [state, setState] = useState(NO_CLAUDE);
  const [setup, setSetup] = useState(CLAUDE_OFF);
  const account = useClaudeAccount(notify);
  const others = useOtherAi(notify);
  const refresh = useCallback(() => inDesktopApp() ? getClaudeSetup().then(setSetup, (error) => notify(errorText(error))) : Promise.resolve(), [notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    void refresh();
    const stop = subscribeClaude(setState);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify, refresh]);
  return { others, account, state, setup, refresh };
}

/** Does what Claude asks for with its tools, one call after another. */
export function useClaudeTools(context: Pick<ToolContext, 'profiles' | 'activeId' | 'macros' | 'rules' | 'devices'>, { ready, tools, commands }: { /** A question can be answered on the modules. */ ready: boolean; tools: boolean; /** A command can be read on the dial. */ commands: boolean }, apply: (change: NonNullable<ToolResult['change']>) => void, notify: (message: string) => void) {
  const latest = useRef({ context, apply });
  latest.current = { context, apply };
  useEffect(() => { if (inDesktopApp()) setClaude(ready, tools, commands).catch((error) => notify(errorText(error))); }, [ready, tools, commands, notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    let queue = Promise.resolve();
    let programs: ReturnType<ToolContext['programs']> | undefined;
    const stop = subscribeClaudeCalls(({ id, tool, arguments: input }) => {
      queue = queue.then(async () => {
        try {
          const { text, change } = await runTool(tool, input, { ...latest.current.context, programs: () => programs ??= listInstalledPrograms(false), check: checkAction, now: Date.now() });
          if (change) {
            latest.current.apply(change);
            // The next call has to see this change.
            await new Promise((resolve) => window.setTimeout(resolve, 50));
          }
          await claudeResult(id, text, false);
        } catch (error) {
          programs = undefined;
          await claudeResult(id, error instanceof Error ? error.message : String(error), true).catch(() => {});
        }
      });
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
}
