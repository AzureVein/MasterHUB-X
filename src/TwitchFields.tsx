import { useContext, useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from './i18n';
import { inDesktopApp, twitchCategories } from './lib';
import { MODE_SWITCH } from './obs';
import { CHAT_MODES, TWITCH_LIMITS, twitchLines } from './twitch';
import type { Action } from './types';
import { TwitchContext } from './useStreaming';

interface FieldsProps { action: Action; onChange: (text: string) => void }

const Choice = ({ label, field, value, options, onChange }: { label: string; field: string; value: string; options: string[]; onChange: (option: string) => void }) => (
  <label className="field"><span>{label}</span><div className="select"><select className="input" data-field={field} value={value || options[0]} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
  </select><ChevronDown size={18} /></div></label>
);

/** Which mode of the chat, and how long the time is where it has one. */
export function ChatModeFields({ action, onChange }: FieldsProps) {
  const [mode = '', on = '', time = ''] = twitchLines(action.param);
  const change = (next: string[]) => onChange(next.join('\n').replace(/\n+$/, ''));
  const followers = !mode || mode === CHAT_MODES[0];
  const slow = mode === CHAT_MODES[3];
  return (
    <>
      <Choice label={t('Tryb czatu')} field="chat-mode" value={mode} options={CHAT_MODES} onChange={(next) => change([next, on])} />
      <Choice label={t('Co zrobić')} field="chat-switch" value={on} options={MODE_SWITCH} onChange={(next) => change([mode || CHAT_MODES[0], next, time])} />
      {(followers || slow) && <label className="field"><span>{slow ? t('Przerwa między wiadomościami, w sekundach') : t('Od ilu minut ktoś obserwuje kanał')}</span>
        <input className="input" data-field="chat-time" type="number" min={slow ? 3 : 0} max={slow ? 120 : 129600} placeholder={slow ? '30' : '0'} value={time} onChange={(event) => change([mode || CHAT_MODES[0], on || MODE_SWITCH[0], event.target.value])} /></label>}
      {mode === CHAT_MODES[4] && <p className="hint">{t('Tarcza włącza naraz wszystkie zabezpieczenia, które masz ustawione na Twitchu na wypadek ataku na czat.')}</p>}
    </>
  );
}

/** A title and a category that come with one press. Names of categories come from Twitch while the user types. */
export function TwitchTitleFields({ action, onChange }: FieldsProps) {
  const connected = useContext(TwitchContext).phase === 'connected' && inDesktopApp();
  const [title = '', category = ''] = twitchLines(action.param);
  const [names, setNames] = useState<string[]>([]);
  const search = category.trim();
  useEffect(() => {
    if (!connected || search.length < 2) return;
    let current = true;
    // Not for every letter.
    const timeout = window.setTimeout(() => { twitchCategories(search).then((found) => { if (current) setNames(found); }, () => {}); }, 400);
    return () => { current = false; window.clearTimeout(timeout); };
  }, [connected, search]);
  return (
    <>
      <label className="field"><span>{t('Tytuł transmisji')}</span><input className="input" data-field="twitch-title" maxLength={TWITCH_LIMITS.title} value={title} onChange={(event) => onChange([event.target.value, category].join('\n').replace(/\n+$/, ''))} /></label>
      <label className="field"><span>{t('Kategoria')}</span><input className="input" data-field="twitch-category" list="twitch-categories" value={category} placeholder={t('np. Just Chatting')} onChange={(event) => onChange([title, event.target.value].join('\n'))} />
        <datalist id="twitch-categories">{names.map((name) => <option key={name} value={name} />)}</datalist></label>
      <p className="hint">{t('Puste pole zostawia to, co jest teraz na Twitchu.')}</p>
    </>
  );
}
