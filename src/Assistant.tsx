import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Eraser, LogIn, Square, X } from 'lucide-react';
import { IntegrationIcon } from './icons';
import { currentLanguage, errorText, t } from './i18n';
import { inDesktopApp, sayToClaude, signInClaude, stopClaude, subscribeTalk } from './lib';

interface Message { who: 'user' | 'claude' | 'problem'; text: string; /** Pieces of it still come. */ open?: true; signIn?: boolean }
export interface AssistantTalk { messages: Message[]; busy: boolean; /** What Claude does now. */ doing: string; say: (text: string) => void; stop: () => void; forget: () => void }

const DOING: Record<string, string> = { get_modules: 'Sprawdza moduły', list_functions: 'Szuka funkcji', list_programs: 'Szuka programu', get_profile: 'Czyta profil', create_profile: 'Tworzy profil', change_profile: 'Zmienia profil' };
const IDEAS = ['Ustaw na wolnych przyciskach sterowanie muzyką', 'Zrób profil do montażu wideo', 'Co mam teraz na przyciskach?'];

/** The conversation lives as long as the window, also while the panel is closed. */
export function useAssistant(notify: (message: string) => void): AssistantTalk {
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState('');
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeTalk((event) => {
      const closed = (all: Message[]) => all.map(({ open: _, ...message }) => message);
      if (event.type === 'end') { setBusy(false); setDoing(''); setMessages(closed); return; }
      if (event.type === 'tool') { setDoing(DOING[event.name] ?? ''); setMessages(closed); return; }
      if (event.type === 'failed') { setMessages((all) => [...closed(all), { who: 'problem', text: event.text, signIn: event.signIn }]); return; }
      setDoing('');
      setMessages((all) => {
        const last = all.at(-1);
        const text = event.type === 'delta' ? (last?.open ? last.text : '') + event.text : event.text;
        return [...(last?.open ? all.slice(0, -1) : all), { who: 'claude', text, ...(event.type === 'delta' ? { open: true as const } : {}) }];
      });
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [notify]);
  const say = useCallback((text: string) => {
    setMessages((all) => [...all, { who: 'user', text }]);
    setBusy(true);
    sayToClaude(text, currentLanguage() === 'pl' ? 'Polish' : 'English').catch((error) => { setBusy(false); setMessages((all) => [...all, { who: 'problem', text: errorText(error) }]); });
  }, []);
  const stop = useCallback(() => { stopClaude(false).catch((error) => notify(errorText(error))); }, [notify]);
  const forget = useCallback(() => { setMessages([]); stopClaude(true).catch((error) => notify(errorText(error))); }, [notify]);
  return { messages, busy, doing, say, stop, forget };
}

export function Assistant({ talk: { messages, busy, doing, say, stop, forget }, onClose, notify }: { talk: AssistantTalk; onClose: () => void; notify: (message: string) => void }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { void end.current?.scrollIntoView({ block: 'end' }); }, [messages, doing, busy]);
  useEffect(() => { field.current?.focus(); }, []);
  const send = (words: string) => { if (!words.trim() || busy) return; say(words.trim()); setText(''); };
  const signIn = () => signInClaude().then(() => notify(t('Dokończ logowanie w oknie, które się otworzyło, i napisz jeszcze raz.')), (error) => notify(errorText(error)));
  return (
    <aside className="assistant" aria-label={t('Asystent')} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <header><IntegrationIcon id="claude" size={20} /><b>{t('Asystent')}</b>
        {messages.length > 0 && <button className="icon-button" data-field="assistant-new" title={t('Nowa rozmowa')} aria-label={t('Nowa rozmowa')} onClick={() => { forget(); field.current?.focus(); }}><Eraser size={18} /></button>}
        <button className="icon-button" title={t('Zamknij')} aria-label={t('Zamknij')} onClick={onClose}><X size={18} /></button></header>
      <div className="talk" aria-live="polite">
        {!messages.length && <div className="ideas"><p>{t('Napisz, co mają robić moduły. Asystent ustawi je sam, a Ty zostawisz zmianę albo ją cofniesz.')}</p>
          {IDEAS.map((idea) => <button key={idea} className="button" onClick={() => send(t(idea))}>{t(idea)}</button>)}</div>}
        {messages.map((message, index) => <div key={index} className="said" data-who={message.who}>{message.signIn ? t('Claude Code nie jest zalogowany na tym komputerze.') : message.text || t('Claude nie odpowiedział.')}
          {message.signIn && <button className="button small" data-field="assistant-sign-in" onClick={() => void signIn()}><LogIn size={18} />{t('Zaloguj się')}</button>}</div>)}
        {busy && !messages.at(-1)?.open && <p className="hint doing"><i className="dot busy" />{doing ? t(doing) : t('Myśli')}…</p>}
        <div ref={end} />
      </div>
      <form onSubmit={(event) => { event.preventDefault(); send(text); }}>
        <textarea ref={field} className="input" rows={3} maxLength={4000} value={text} placeholder={t('Napisz, czego potrzebujesz')} aria-label={t('Wiadomość do asystenta')} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(text); } }} />
        {busy ? <button type="button" className="icon-button send" data-field="assistant-stop" title={t('Przerwij')} aria-label={t('Przerwij')} onClick={stop}><Square size={16} /></button>
          : <button className="icon-button send" data-field="assistant-send" title={t('Wyślij')} aria-label={t('Wyślij')} disabled={!text.trim()}><ArrowUp size={18} /></button>}
      </form>
    </aside>
  );
}
