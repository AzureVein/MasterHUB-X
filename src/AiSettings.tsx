import { useContext } from 'react';
import { PROVIDER_NAMES, type Provider } from './assistants';
import { stateText } from './claude';
import { t } from './i18n';
import { inDesktopApp } from './lib';
import type { Settings } from './storage';
import { Switch } from './ui';
import { ClaudeContext } from './useClaude';

/** What the settings of every AI have in common. */

const OLDER: Record<Provider, string> = {
  claude: 'Widać sesje uruchomione na tym komputerze. Starsza rozmowa w aplikacji Claude pojawi się, gdy coś w niej napiszesz. Sesji w chmurze i w WSL nie widać.',
  codex: 'Sesja pojawi się, gdy coś w niej napiszesz. Sesji w chmurze i w WSL nie widać.',
  gemini: 'Sesja pojawi się, gdy coś w niej napiszesz. Sesji w chmurze i w WSL nie widać.',
};

export function AiSessions({ provider }: { provider: Provider }) {
  const sessions = useContext(ClaudeContext).state.sessions.filter((session) => session.provider === provider);
  return (
    <>
      <div className="functions-head"><h2>{t('Sesje teraz')}</h2><small>{t('Numer to miejsce, które wybierasz dla przycisku.')}</small></div>
      <div className="group" data-field="ai-sessions">
        {sessions.map(({ id, slot, project, state }) => <div key={id} className="row" data-provider={provider}><span>{slot + 1}. {project}</span><em data-session={state}>{stateText(state)}</em></div>)}
        {!sessions.length && <div className="row"><span>{t('Nie ma teraz żadnej otwartej sesji.')}<small>{t(OLDER[provider])}</small></span></div>}
      </div>
    </>
  );
}

/** One AI answers at a time, so turning it on here turns the other one off. */
export function AssistantRow({ provider, ready, settings, onSettings }: { provider: Provider; /** Its program is here and can be asked. */ ready: boolean; settings: Settings; onSettings: (settings: Settings) => void }) {
  const { claude } = settings;
  const on = claude.assistant && claude.provider === provider;
  return (
    <div className="row" data-field="ai-assistant"><span>{t('Asystent w oknie')}<small>{claude.assistant && !on ? t('Teraz odpowiada {0}. Po włączeniu przejmie to {1}.', PROVIDER_NAMES[claude.provider], PROVIDER_NAMES[provider])
      : t('Rozmowa obok podglądu modułów, pod przyciskiem u góry. Korzysta z Twojego konta {0} i jego limitów. Trafia do niego to, co napiszesz, oraz opis modułów i profili.', PROVIDER_NAMES[provider])}</small></span>
      <Switch label={t('Asystent w oknie')} checked={on} disabled={!inDesktopApp() || (!ready && !on)} onChange={(assistant) => onSettings({ ...settings, claude: { ...claude, assistant, provider } })} /></div>
  );
}
