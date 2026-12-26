import { useEffect, useMemo, useRef, useState } from 'react';
import { File, Layers, ListOrdered, Search, Settings, Zap, type LucideIcon } from 'lucide-react';
import { findable, search, type Found, type FoundKind, type Place } from './find';
import { t } from './i18n';
import { ActionIcon } from './icons';

const ICONS: Record<Exclude<FoundKind, 'control' | 'action'>, LucideIcon> = { profile: Layers, page: File, macro: ListOrdered, rule: Zap, setting: Settings };

/** One search for everything in the window. */
export function FindDialog({ onPick, onClose, ...contents }: Parameters<typeof findable>[0] & { onPick: (place: Place) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [marked, setMarked] = useState(0);
  // The contents cannot change while the dialog is open.
  const items = useMemo(() => findable(contents), []);
  const found = useMemo(() => search(items, text), [items, text]);
  useEffect(() => ref.current?.showModal(), []);
  // Newer browsers return a promise here, and React takes any returned value for a cleanup.
  useEffect(() => { void list.current?.children[marked]?.scrollIntoView({ block: 'nearest' }); }, [marked]);
  const pick = (item?: Found) => { if (item) onPick(item.place); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step && found.length) { event.preventDefault(); setMarked((marked + step + found.length) % found.length); }
    if (event.key === 'Enter') { event.preventDefault(); pick(found[marked]); }
  };
  return (
    <dialog className="dialog find-dialog" ref={ref} onClose={onClose} onClick={(event) => { if (event.target === ref.current) onClose(); }} aria-label={t('Szukaj')}>
      <label className="search"><Search size={20} /><input className="input" autoFocus value={text} placeholder={t('Szukaj przycisku, akcji, makra lub ustawienia')} aria-label={t('Szukaj')} onKeyDown={onKeyDown} onChange={(event) => { setText(event.target.value); setMarked(0); }} /></label>
      {found.length > 0 && <div className="found" ref={list}>
        {found.map((item, index) => {
          const Icon = item.kind === 'control' || item.kind === 'action' ? null : ICONS[item.kind];
          return (
            <button key={item.id} data-kind={item.kind} aria-current={index === marked ? 'true' : undefined} onPointerMove={() => setMarked(index)} onClick={() => pick(item)}>
              {Icon ? <Icon size={20} strokeWidth={1.8} /> : <ActionIcon action={item.action!} />}<span>{item.title}<small>{item.where}</small></span>
            </button>
          );
        })}
      </div>}
      {text.trim() && !found.length && <p className="hint">{t('Nic nie znaleziono. Spróbuj innego słowa.')}</p>}
    </dialog>
  );
}

/** Scrolls to a heading or a setting and marks it for a moment. */
export function showText(text: string): void {
  const own = (element: Element) => [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)?.textContent?.trim();
  const target = [...document.querySelectorAll('main .row > span, main h2')].find((element) => own(element) === text);
  const block = target?.closest('.row') ?? target;
  if (!block) return;
  block.scrollIntoView({ block: 'center' });
  block.classList.add('shown');
  window.setTimeout(() => block.classList.remove('shown'), 2400);
}
