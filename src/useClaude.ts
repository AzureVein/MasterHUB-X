import { createContext, useCallback, useEffect, useRef, useState } from 'react';
import { CLAUDE_OFF, NO_CLAUDE, type ClaudeSetup, type ClaudeState } from './claude';
import { runTool, type ToolContext, type ToolResult } from './claudeTools';
import { errorText } from './i18n';
import { checkAction, claudeResult, getClaudeSetup, inDesktopApp, listInstalledPrograms, setClaude, subscribeClaude, subscribeClaudeCalls } from './lib';

export interface Claude { state: ClaudeState; setup: ClaudeSetup; /** Reads the settings of Claude Code again. */ refresh: () => Promise<void> }
export const ClaudeContext = createContext<Claude>({ state: NO_CLAUDE, setup: CLAUDE_OFF, refresh: async () => {} });

export function useClaude(notify: (message: string) => void): Claude {
  const [state, setState] = useState(NO_CLAUDE);
  const [setup, setSetup] = useState(CLAUDE_OFF);
  const refresh = useCallback(() => inDesktopApp() ? getClaudeSetup().then(setSetup, (error) => notify(errorText(error))) : Promise.resolve(), [notify]);
  useEffect(() => {
    if (!inDesktopApp()) return;
    void refresh();
    const stop = subscribeClaude(setState);
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify, refresh]);
  return { state, setup, refresh };
}

/** Does what Claude asks for with its tools, one call after another. */
export function useClaudeTools(context: Pick<ToolContext, 'profiles' | 'activeId' | 'macros' | 'devices'>, { ready, tools, commands }: { /** A question can be answered on the modules. */ ready: boolean; tools: boolean; /** A command can be read on the dial. */ commands: boolean }, apply: (change: NonNullable<ToolResult['change']>) => void, notify: (message: string) => void) {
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
