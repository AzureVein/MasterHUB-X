import { t } from './i18n';
import type { Action } from './types';
import { chatParts, chatText } from './whatsapp';

export function WhatsAppChatFields({ action, onChange }: { action: Action; onChange: (text: string) => void }) {
  const parts = chatParts(action.param);
  return (
    <>
      <label className="field"><span>{t('Numer telefonu')}</span><input className="input" type="tel" autoComplete="off" spellCheck={false} maxLength={40} value={parts.number} placeholder={t('np. +48 600 000 000')} onChange={(event) => onChange(chatText({ ...parts, number: event.target.value }))} /></label>
      <label className="field"><span>{t('Wiadomość (niewymagana)')}</span><textarea className="input" rows={3} maxLength={1000} value={parts.text} placeholder={t('np. Będę za 10 minut')} onChange={(event) => onChange(chatText({ ...parts, text: event.target.value }))} /></label>
      <p className="hint field-hint">{t('Otworzy czat i wpisze wiadomość, a wysyłasz ją klawiszem Enter. Numer i wiadomość są zapisane w profilu, także w jego kopii i eksporcie.')}</p>
    </>
  );
}
