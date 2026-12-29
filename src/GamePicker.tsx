import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Gamepad2, RotateCw, Search } from 'lucide-react';
import { loadGameCover, readyGameCover } from './gameCovers';
import { inOrderOfPlay } from './games';
import { errorText, t } from './i18n';
import { inDesktopApp, listGames, type InstalledGame } from './lib';
import type { Action } from './types';

/** The cover is read once the row can be seen. */
function GameCover({ start, size }: { start: string; size: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState(() => readyGameCover(start));
  useEffect(() => {
    setPicture(readyGameCover(start));
    if (!start || readyGameCover(start) !== undefined || !inDesktopApp()) return;
    let current = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void loadGameCover(start).then((loaded) => { if (current) setPicture(loaded); });
    });
    observer.observe(ref.current!);
    return () => { current = false; observer.disconnect(); };
  }, [start]);
  return <span className="program-icon game-cover" ref={ref} style={{ width: size, height: size }}>{picture ? <img src={picture} width={size} height={size} alt="" /> : <Gamepad2 size={size * 0.6} />}</span>;
}

export function GameDialog({ onPick, onAll, onClose, notify }: { onPick: (game: InstalledGame) => void; /** All games on the keys. */ onAll?: () => void; onClose: () => void; notify: (message: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [games, setGames] = useState<InstalledGame[] | null>(null);
  const [search, setSearch] = useState('');
  const load = (again: boolean) => {
    setGames(null);
    if (!inDesktopApp()) { setGames([]); return; }
    listGames(again).then((found) => setGames(inOrderOfPlay(found)), (error) => { setGames([]); notify(errorText(error)); });
  };
  useEffect(() => { ref.current?.showModal(); load(false); }, []);
  const text = search.trim().toLowerCase();
  const shown = useMemo(() => (games ?? []).filter(({ name, store }) => `${name} ${store}`.toLowerCase().includes(text)), [games, text]);
  const pick = (game: InstalledGame) => { onPick(game); onClose(); };
  return (
    <dialog className="dialog program-dialog" ref={ref} onClose={onClose} aria-labelledby="game-title">
      <div className="program-head"><h2 id="game-title">{t('Wybierz grę')}</h2>
        <button className="icon-button" title={t('Odśwież listę')} aria-label={t('Odśwież listę')} onClick={() => load(true)}><RotateCw size={18} /></button></div>
      <label className="search"><Search size={18} /><input className="input" autoFocus value={search} placeholder={t('Szukaj gry')} aria-label={t('Szukaj gry')} onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && text && shown.length) pick(shown[0]); }} /></label>
      <div className="program-list">
        {onAll && !text && <button data-game="" onClick={() => { onAll(); onClose(); }}><span className="program-icon game-cover" style={{ width: 44, height: 44 }}><Gamepad2 size={24} /></span><span>{t('Wszystkie gry')}<small>{t('Pokazuje je na przyciskach')}</small></span></button>}
        {shown.map((game) => <button key={game.start} data-game={game.start} onClick={() => pick(game)}><GameCover start={game.start} size={44} /><span>{game.name}<small>{game.store}</small></span></button>)}
        {!games ? <p className="hint">{t('Szukam gier…')}</p> : !shown.length && <p className="hint">{games.length ? t('Nie ma takiej gry.') : t('Nie ma tu gier ze Steam, Epic Games, GOG ani Xbox. Inną grę ustawisz funkcją „Uruchom program”.')}</p>}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button></div>
    </dialog>
  );
}

/** The game of an action. Without one the key shows all of them. */
export function GameFields({ action, onChange, notify }: { action: Action; onChange: (text: string, name?: string) => void; notify: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const { param = '', name } = action;
  return (
    <div className="field"><span>{t('Gra')}</span>
      <button className="input program-select" data-field="game" aria-label={t('Gra')} onClick={() => setOpen(true)}>
        {param ? <GameCover start={param} size={26} /> : <Gamepad2 size={20} />}<span>{param ? name || param : t('Wszystkie gry')}</span><ChevronDown size={18} />
      </button>
      <p className="hint field-hint">{param ? t('Pokazuje okno działającej gry albo ją uruchamia.') : t('Naciśnięcie pokaże na przyciskach wszystkie gry. Ostatnio grane są pierwsze.')}</p>
      {open && <GameDialog onPick={(game) => onChange(game.start, game.name)} onAll={() => onChange('')} onClose={() => setOpen(false)} notify={notify} />}
    </div>
  );
}
