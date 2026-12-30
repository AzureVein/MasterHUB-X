import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Eraser, LogIn, RotateCcw, Square, X } from 'lucide-react';
import { PROGRAM_NAMES, PROVIDER_NAMES, type Provider } from './assistants';
import { AiIcon } from './icons';
import { currentLanguage, errorText, t } from './i18n';
import { inDesktopApp, sayToClaude, stopClaude, subscribeTalk } from './lib';
import { Segmented } from './ui';
import type { ClaudeAccount, OtherAi } from './useClaude';

interface Message { who: 'user' | 'claude' | 'problem' | 'note'; text: string; /** Who was asked. */ provider?: Provider; /** Pieces of it still come. */ open?: true; /** There was no account, or there is one now. */ signIn?: 'needed' | 'done' }
export interface AssistantTalk { messages: Message[]; busy: boolean; /** What Claude does now. */ doing: string; say: (text: string) => void; stop: () => void; forget: () => void }

const DOING: Record<string, string> = { get_modules: 'Sprawdza moduły', list_functions: 'Szuka funkcji', list_programs: 'Szuka programu', get_profile: 'Czyta profil', create_profile: 'Tworzy profil', change_profile: 'Zmienia profil' };
const IDEAS = ['Ustaw na wolnych przyciskach sterowanie muzyką', 'Zrób profil do montażu wideo', 'Co mam teraz na przyciskach?'];

/** The conversation lives as long as the window, also while the panel is closed. */
export function useAssistant({ signIns, check }: ClaudeAccount, others: OtherAi, provider: Provider, notify: (message: string) => void): AssistantTalk {
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState('');
  /** Who has the conversation. Choosing another one ends it with the next message. */
  const asked = useRef<Provider | null>(null);
  const signedIn = (all: Message[]) => all.some(({ signIn }) => signIn === 'needed') ? all.map((message): Message => message.signIn ? { ...message, signIn: 'done' } : message) : all;
  useEffect(() => { if (signIns) setMessages((all) => all.some((message) => message.signIn && message.provider !== 'claude') ? all : signedIn(all)); }, [signIns]);
  const otherIn = others.setups.filter(({ signedIn: is }) => is).map((setup) => setup.provider).join();
  useEffect(() => { setMessages((all) => all.some((message) => message.signIn === 'needed' && otherIn.split(',').includes(message.provider ?? '')) ? signedIn(all) : all); }, [otherIn]);
  const refresh = others.refresh;
  useEffect(() => {
    if (!inDesktopApp()) return;
    const stop = subscribeTalk((event) => {
      const closed = (all: Message[]) => all.map(({ open: _, ...message }) => message);
      if (event.type === 'end') { setBusy(false); setDoing(''); setMessages(closed); return; }
      if (event.type === 'tool') { setDoing(DOING[event.name] ?? ''); setMessages(closed); return; }
      if (event.type === 'failed') {
        setMessages((all) => [...closed(all), { who: 'problem', text: event.text, provider: asked.current ?? 'claude', ...(event.signIn ? { signIn: 'needed' as const } : {}) }]);
        if (event.signIn) void (asked.current === 'claude' ? check() : refresh());
        return;
      }
      setDoing('');
      setMessages((before) => {
        // An answer means that there is an account.
        const all = signedIn(before);
        const last = all.at(-1);
        const text = event.type === 'delta' ? (last?.open ? last.text : '') + event.text : event.text;
        return [...(last?.open ? all.slice(0, -1) : all), { who: 'claude', text, ...(event.type === 'delta' ? { open: true as const } : {}) }];
      });
    });
    stop.catch((error) => notify(errorText(error)));
    return () => { void stop.then((unlisten) => unlisten(), () => {}); };
  }, [check, refresh, notify]);
  const say = useCallback((text: string) => {
    const other = asked.current !== null && asked.current !== provider;
    asked.current = provider;
    setMessages((all) => [...all, ...(other && all.length ? [{ who: 'note' as const, text: t('Nowa rozmowa: {0}', PROVIDER_NAMES[provider]) }] : []), { who: 'user', text }]);
    setBusy(true);
    sayToClaude(text, currentLanguage() === 'pl' ? 'Polish' : 'English', provider).catch((error) => { setBusy(false); setMessages((all) => [...all, { who: 'problem', text: errorText(error) }]); });
  }, [provider]);
  const stop = useCallback(() => { stopClaude(false).catch((error) => notify(errorText(error))); }, [notify]);
  const forget = useCallback(() => { setMessages([]); stopClaude(true).catch((error) => notify(errorText(error))); }, [notify]);
  return { messages, busy, doing, say, stop, forget };
}

export function Assistant({ talk: { messages, busy, doing, say, stop, forget }, account, others, provider, ready, onProvider, onClose }: { talk: AssistantTalk; account: ClaudeAccount; others: OtherAi; provider: Provider; /** Whose programs are on this computer. */ ready: Provider[]; onProvider: (provider: Provider) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { void end.current?.scrollIntoView({ block: 'end' }); }, [messages, doing, busy]);
  useEffect(() => { field.current?.focus(); }, []);
  const send = (words: string) => { if (!words.trim() || busy) return; say(words.trim()); setText(''); };
  const signing = provider === 'claude' ? account.signing : others.signing === provider;
  const asked = messages.filter(({ who }) => who === 'user').at(-1)?.text;
  return (
    <aside className="assistant" aria-label={t('Asystent')} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <header><AiIcon id={provider} size={20} /><b>{t('Asystent')}</b>
        {messages.length > 0 && <button className="icon-button" data-field="assistant-new" title={t('Nowa rozmowa')} aria-label={t('Nowa rozmowa')} onClick={() => { forget(); field.current?.focus(); }}><Eraser size={18} /></button>}
        <button className="icon-button" title={t('Zamknij')} aria-label={t('Zamknij')} onClick={onClose}><X size={18} /></button></header>
      {ready.length > 1 && <div className="who" data-field="assistant-who"><Segmented label="" value={provider} options={ready.map((id) => [id, PROVIDER_NAMES[id]])} onChange={(id) => { if (!busy) onProvider(id); }} /></div>}
      <div className="talk" aria-live="polite">
        {!messages.length && <div className="ideas"><p>{t('Napisz, co mają robić moduły. Asystent ustawi je sam, a Ty zostawisz zmianę albo ją cofniesz.')}</p>
          {IDEAS.map((idea) => <button key={idea} className="button" onClick={() => send(t(idea))}>{t(idea)}</button>)}</div>}
        {messages.map((message, index) => <div key={index} className="said" data-who={message.signIn === 'done' ? 'claude' : message.who}>{message.signIn === 'needed' ? t('{0} nie jest zalogowany na tym komputerze.', PROGRAM_NAMES[message.provider ?? 'claude']) : message.signIn ? t('{0} jest już zalogowany.', PROGRAM_NAMES[message.provider ?? 'claude']) : message.text || t('Asystent nie odpowiedział.')}
          {message.signIn === 'needed' && <button className="button small" data-field="assistant-sign-in" disabled={signing} onClick={() => void (message.provider === 'claude' ? account.signIn() : others.signIn(message.provider ?? 'claude', false))}><LogIn size={18} />{signing ? t('Czekam na logowanie') : t('Zaloguj się')}</button>}
          {message.signIn === 'done' && asked && !busy && index === messages.length - 1 && <button className="button small" data-field="assistant-again" onClick={() => send(asked)}><RotateCcw size={18} />{t('Wyślij ponownie')}</button>}</div>)}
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
