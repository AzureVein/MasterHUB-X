import { useContext } from 'react';
import { t } from './i18n';
import { obsParts } from './obs';
import { NameChoice, Switching } from './ObsFields';
import { STREAMLABS_SWITCHES } from './streamlabs';
import type { Action } from './types';
import { StreamlabsContext } from './useStreaming';

/** The scene or the source of an action, and what to do with it. */
export function StreamlabsFields({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const { phase, scenes, inputs } = useContext(StreamlabsContext);
  const [first = '', second = '', third = ''] = obsParts(action.param);
  const { type } = action;
  const from = { connected: phase === 'connected', gone: '{0} (nie ma w Streamlabs)' };
  const hint = !from.connected && <p className="hint">{t('Po połączeniu ze Streamlabs wybierzesz nazwę z listy.')}</p>;
  if (type === 'streamlabsScene' || type === 'streamlabsSource') return (
    <>
      <NameChoice {...from} label={t('Scena')} empty={t('Wybierz scenę')} value={first} names={scenes.map(({ name }) => name)} onChange={(scene) => onChange(type === 'streamlabsScene' ? scene : [scene, '', third].join('\n'))} />
      {type === 'streamlabsSource' && <NameChoice {...from} label={t('Źródło')} empty={t('Wybierz źródło')} value={second} names={scenes.find(({ name }) => name === first)?.sources.map(({ name }) => name) ?? []} onChange={(source) => onChange([first, source, third].join('\n'))} />}
      {hint}
      {type === 'streamlabsSource' && <Switching value={third} options={STREAMLABS_SWITCHES[type]!} onChange={(option) => onChange([first, second, option].join('\n'))} />}
    </>
  );
  return (
    <>
      <NameChoice {...from} label={t('Źródło dźwięku')} empty={t('Wybierz źródło')} value={first} names={inputs.map(({ name }) => name)} onChange={(source) => onChange(type === 'streamlabsMute' ? [source, second].join('\n') : source)} />
      {hint}
      {type === 'streamlabsMute' && <Switching value={second} options={STREAMLABS_SWITCHES[type]!} onChange={(option) => onChange([first, option].join('\n'))} />}
    </>
  );
}
