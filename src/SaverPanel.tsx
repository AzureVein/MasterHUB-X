import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BackdropFields, type BackdropKind } from './BackdropFields';
import { t } from './i18n';
import { SAVER_AFTER, hasTime, type Saver } from './saver';
import { isScene } from './scenes';
import type { Settings } from './storage';
import { Segmented, Slider, Switch } from './ui';
import { PANEL } from './wallpaper';

const KINDS: [BackdropKind, string][] = [['scene', 'Scena'], ['image', 'Obraz'], ['none', 'Czarne tło']];

interface SaverPanelProps {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** Shows the saver on the modules while this panel is open. */
  onShow: (on: boolean) => void;
  onDarkAfter: () => void;
  onClose: () => void;
  notify: (message: string) => void;
}

/** What the modules show when nobody is there. When they go dark is set with the hardware. */
export function SaverPanel({ settings, onSettings, onShow, onDarkAfter, onClose, notify }: SaverPanelProps) {
  const { saver, darkAfter } = settings;
  const change = (part: Partial<Saver>) => onSettings({ ...settings, saver: { ...saver, ...part } });
  useEffect(() => { onShow(saver.on); return () => onShow(false); }, [saver.on]);
  const line = (label: string, name: 'clock' | 'date' | 'wakes' | 'call' | 'busy', note?: string) => <div className="line"><span>{label}{note && <small className="hint">{note}</small>}</span><Switch label={label} checked={saver[name]} onChange={(on) => change({ [name]: on })} /></div>;
  const scenic = isScene(saver.background);
  return (
    <>
      <header className="side-head edit"><button className="icon-button" data-field="close-saver" title={t('Wróć')} aria-label={t('Wróć')} onClick={onClose}><ArrowLeft size={18} /></button>
        <h2>{t('Wygaszacz ekranów')}</h2><Switch label={t('Wygaszacz ekranów')} checked={saver.on} onChange={(on) => change({ on })} /></header>
      <div className="side-scroll">
        {!saver.on ? <p className="hint">{t('Moduły pokazują zwykłe przyciski, aż ekrany zgasną.')}</p> : <>
          <section className="part"><h2>{t('Kiedy')}</h2>
            <div className="field"><span>{t('Włącz po')}</span><Segmented label="" value={String(saver.after)} options={SAVER_AFTER.map((minutes) => [String(minutes), `${minutes} min`])} onChange={(minutes) => change({ after: Number(minutes) })} /></div>
            <div className="line"><small className="hint">{!darkAfter ? t('Ekrany nie gasną same.') : darkAfter <= saver.after ? t('Ekrany gasną po {0} min, więc wygaszacza nie będzie widać. Ustaw dłuższy czas.', darkAfter) : t('Ekrany gasną po {0} min.', darkAfter)}</small><button className="button small" data-field="dark-after" onClick={onDarkAfter}>{t('Zmień')}</button></div></section>
          <section className="part"><h2>{t('Co widać')}</h2>
            <BackdropFields value={saver.background} size={[PANEL.width, PANEL.height]} kinds={KINDS} onChange={(background) => change({ background })} notify={notify} />
            {!hasTime(saver) && line(t('Godzina'), 'clock', t('Cyfry na przyciskach, wskazówki na Dialu'))}
            {!hasTime(saver) && saver.clock && line(t('Data'), 'date')}
            <div className="field"><span>{t('Jasność')}</span><Slider label="" name={t('Jasność')} min={10} value={saver.brightness} onChange={(brightness) => change({ brightness })} /></div>
            <div className="field"><span>{t('Światła modułów')}</span><Segmented label="" value={saver.lights === 'scene' && !scenic ? 'same' : saver.lights} options={[...(scenic ? [['scene', t('Kolory sceny')] as [Saver['lights'], string]] : []), ['same', t('Bez zmian')], ['off', t('Zgaszone')]]} onChange={(lights) => change({ lights })} /></div></section>
          <section className="part"><h2>{t('Budzenie')}</h2>
            {line(t('Pierwsze naciśnięcie tylko budzi'), 'wakes', t('Akcja przycisku się nie wykona'))}
            {line(t('Rozmowa i koniec minutnika budzą ekrany'), 'call')}
            {line(t('Nie włączaj podczas gry, filmu i nagrywania'), 'busy')}</section>
        </>}
      </div>
      {saver.on && <footer className="side-foot"><span className="note"><b>{t('Podgląd na modułach')}</b><small>{t('Zniknie po wyjściu z tego panelu')}</small></span><button className="button primary" onClick={onClose}>{t('Gotowe')}</button></footer>}
    </>
  );
}
