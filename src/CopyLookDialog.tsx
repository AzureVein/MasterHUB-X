import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from './i18n';
import { controlName } from './model';
import { keysInOrder } from './sheet';
import { Segmented } from './ui';

interface Props {
  from: string;
  /** How the module with the keys is turned. */
  turn: number;
  /** The key that leads out of a folder. It cannot change. */
  back: string | null;
  drawing: (control: string) => ReactNode;
  onAccept: (targets: string[], whole: boolean) => void;
  onClose: () => void;
}

/** Chooses the keys that take over the look of another one. */
export function CopyLookDialog({ from, turn, back, drawing, onAccept, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  useEffect(() => ref.current?.showModal(), []);
  const keys = keysInOrder(turn);
  const others = keys.filter((key) => key !== from && key !== back);
  const all = chosen.length === others.length;
  return (
    <dialog className="dialog copy-look" ref={ref} onClose={onClose} aria-labelledby="copy-look-title">
      <h2 id="copy-look-title">{t('Skopiuj wygląd: {0}', controlName(from))}</h2>
      <div className="field"><span>{t('Co skopiować')}</span><Segmented label="" value={whole ? 'whole' : 'style'} options={[['style', t('Styl')], ['whole', t('Cały wygląd')]]} onChange={(value) => setWhole(value === 'whole')} />
        <p className="hint field-hint">{whole ? t('Przyciski dostaną też tekst, ikonę i obrazek.') : t('Kolory, tło, ramka, czcionka i wyglądy zależne od warunków. Teksty, ikony i obrazki zostaną.')}</p></div>
      <div className="line"><span>{t('Na które przyciski')}</span><button className="button small" data-field="copy-all" onClick={() => setChosen(all ? [] : others)}>{all ? t('Odznacz') : t('Wszystkie')}</button></div>
      <div className="copy-keys" style={{ gridTemplateColumns: `repeat(${turn % 180 === 0 ? 5 : 3}, 1fr)` }}>
        {keys.map((key) => <button key={key} data-copy={key} disabled={key === from || key === back} aria-label={controlName(key)} title={key === from ? t('Stąd kopiujesz') : undefined} aria-pressed={chosen.includes(key)}
          className={key === from ? 'source' : undefined} onClick={() => setChosen(chosen.includes(key) ? chosen.filter((item) => item !== key) : [...chosen, key])}>{drawing(key)}</button>)}
      </div>
      <div className="dialog-buttons"><button className="button field-button" onClick={onClose}>{t('Anuluj')}</button>
        <button className="button primary" data-field="copy-look-accept" disabled={!chosen.length} onClick={() => { onAccept(chosen, whole); onClose(); }}>{t('Skopiuj ({0})', chosen.length)}</button></div>
    </dialog>
  );
}
