import type { Action } from './types.ts';
import type { ClaudeLook } from './claude.ts';

/** Shortcuts of WhatsApp for Windows. The same names are in crates/action-engine/src/plan.rs. */
export const WHATSAPP_KEYS = ['Nowy czat', 'Szukaj', 'Szukaj w czacie', 'Następny czat', 'Poprzedni czat', 'Zamknij czat', 'Oznacz jako nieprzeczytany', 'Wycisz czat', 'Archiwizuj czat', 'Przypnij czat',
  'Informacje o czacie', 'Odpowiedz', 'Nagraj wiadomość głosową', 'Nowa grupa', 'Ustawienia WhatsApp', 'Zablokuj aplikację'];

/** A phone number in the first line, and the text in the others. */
export function chatParts(param = ''): { number: string; text: string } {
  const [number, ...text] = param.split('\n');
  return { number, text: text.join('\n') };
}
export const chatText = ({ number, text }: ReturnType<typeof chatParts>) => text ? `${number}\n${text}` : number;

const NEW = '#166534';
/** The number of unread chats. Null when Windows does not show it. */
export function whatsappLook(action: Action | undefined, unread: number | null | undefined): ClaudeLook {
  if (action?.type !== 'whatsappUnread') return {};
  return { widget: { label: 'WhatsApp', value: unread === null || unread === undefined ? '–' : String(unread) }, ...(unread ? { tint: NEW } : {}) };
}

/** People are called by the name that the user has given to the key, so a number is shown only at its end. */
export const numberEnd = (number: string) => { const digits = number.replace(/\D/g, ''); return digits.length > 3 ? `…${digits.slice(-3)}` : undefined; };
