import { useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { KNOWN_GAMES } from './games';
import { errorText, t } from './i18n';
import { inDesktopApp, listGames, listInstalledPrograms } from './lib';
import { ProgramIcon } from './ProgramPicker';
import { PROGRAM_SETS, nameOf, type ProgramSet } from './programSets';
import type { Profile } from './types';

export interface ReadyFor { set: ProgramSet; game: boolean }
interface Found extends ReadyFor { /** For the icon. */ start: string; has: boolean }

/** Ready profiles for the programs of this computer, several at once. */
export function InstalledDialog({ profiles, onAccept, onClose, notify }: { profiles: Profile[]; onAccept: (chosen: ReadyFor[]) => void; onClose: () => void; notify: (message: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const load = (again: boolean) => {
    setFound(null);
    if (!inDesktopApp()) { setFound([]); return; }
    Promise.all([listInstalledPrograms(again), listGames(again)]).then(([programs, games]) => {
      const starts = new Map<string, string>();
      for (const { program, start } of [...programs, ...games]) if (program && !starts.has(program.toLowerCase())) starts.set(program.toLowerCase(), start);
      const list = ([[PROGRAM_SETS, false], [KNOWN_GAMES, true]] as const).flatMap(([sets, game]) => sets.flatMap((set): Found[] => {
        const exe = set.exes.find((name) => starts.has(name));
        return exe ? [{ set, game, start: starts.get(exe)!, has: set.exes.some((name) => profiles.some((profile) => profile.programs.includes(name))) }] : [];
      }));
      setFound(list);
      // Those without a profile are what the user has come for.
      setChosen(list.filter(({ has }) => !has).map(({ set }) => set.id));
    }).catch((error) => { setFound([]); notify(errorText(error)); });
  };
  useEffect(() => { ref.current?.showModal(); load(false); }, []);
  const accepted = found?.filter(({ set }) => chosen.includes(set.id)) ?? [];
  return (
    <dialog className="dialog program-dialog" ref={ref} onClose={onClose} aria-labelledby="installed-title">
      <div className="program-head"><h2 id="installed-title">{t('Profile dla Twoich programów')}</h2>
        <button className="icon-button" title={t('Odśwież listę')} aria-label={t('Odśwież listę')} onClick={() => load(true)}><RotateCw size={18} /></button></div>
      <p>{t('Na tym komputerze są programy, dla których mamy gotowe przyciski. Każdy zaznaczony dostanie profil, który włączy się razem z nim.')}</p>
      <div className="program-list">
        {found?.map(({ set, start, has }) => <label key={set.id} className="check-row" data-installed={set.id}><input type="checkbox" checked={chosen.includes(set.id)} disabled={has} onChange={(event) => setChosen((old) => event.target.checked ? [...old, set.id] : old.filter((id) => id !== set.id))} />
          <ProgramIcon source={start} /><span>{nameOf(set)}{has && <small>{t('Ma już swój profil')}</small>}</span></label>)}
        {!found ? <p className="hint">{t('Szukam programów…')}</p> : !found.length && <p className="hint">{t('Nie ma tu programów z gotowymi przyciskami.')}</p>}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button>
        <button className="button primary" data-field="add-installed" disabled={!accepted.length} onClick={() => { onAccept(accepted); onClose(); }}>{t('Dodaj profile: {0}', accepted.length)}</button></div>
    </dialog>
  );
}
