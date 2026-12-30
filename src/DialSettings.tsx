import { t } from './i18n';
import { MediaFields } from './MediaFields';
import { DIAL_SAMPLE, MOMENTS, MOMENT_KINDS } from './moments';
import { MOMENT_STYLES } from './momentStyles';
import { tryMoment } from './momentTrial';
import { ScreenFace } from './ScreenFace';
import type { Settings } from './storage';
import { Switch } from './ui';

/** What the dial does in every profile. */
export function DialSettings({ settings, picture, onSettings, notify }: { settings: Settings; /** The cover of the song that plays. */ picture?: string; onSettings: (settings: Settings) => void; notify: (message: string) => void }) {
  const { help } = settings;
  const setHelp = (change: Partial<Settings['help']>) => onSettings({ ...settings, help: { ...help, ...change } });
  return (
    <div className="dial-settings">
      <p className="hint">{t('Działają w każdym profilu.')}</p>
      <h2>{t('Dial pokazuje, co się dzieje')}</h2>
      <p className="hint">{t('Przytrzymanie Diala odkłada to, co się pojawiło, i wraca do Twojego ekranu.')}</p>
      <div data-field="moments">
        {MOMENT_KINDS.map((id) => <div className="row" key={id}><span>{t(MOMENTS[id].name)}<small>{t(MOMENTS[id].detail)}</small></span>
          <Switch label={t(MOMENTS[id].name)} checked={help[id]} onChange={(on) => setHelp({ [id]: on })} /></div>)}
      </div>
      <h2>{t('Co liczy się jako utwór')}</h2>
      <p className="hint">{t('Programy muzyczne liczą się zawsze. To, co wyłączysz, nie pojawia się na ekranach, ale przyciski odtwarzania nadal nim sterują.')}</p>
      <MediaFields media={settings.media} onChange={(media) => onSettings({ ...settings, media })} notify={notify} />
      <h2>{t('Wygląd powiadomień')}</h2>
      <p className="hint">{t('Po wybraniu Dial pokazuje przykład. Tak samo wygląda poziom głośności, gdy ruszasz faderem lub pokrętłem.')}</p>
      <div className="moment-styles" role="group" aria-label={t('Wygląd powiadomień')}>
        {MOMENT_STYLES.map(([id, name]) => <button key={id} data-moment-style={id} aria-pressed={settings.momentStyle === id} onClick={() => { onSettings({ ...settings, momentStyle: id }); tryMoment(); }}>
          <span className="round-face"><ScreenFace face={DIAL_SAMPLE(id, picture)} size={88} withImage /></span>{t(name)}</button>)}
      </div>
      <h2>{t('Współpraca z innymi modułami')}</h2>
      <div className="row"><span>{t('Pokazuj na Dialu, czym sterujesz')}<small>{t('Gdy zmieniasz głośność faderem lub pokrętłem, Dial pokazuje nazwę aplikacji i poziom. Znika sekundę po zatrzymaniu.')}</small></span>
        <Switch label={t('Pokazuj na Dialu, czym sterujesz')} checked={settings.volumeNotice} onChange={(volumeNotice) => onSettings({ ...settings, volumeNotice })} /></div>
      <div className="row"><span>{t('Przytrzymany przycisk oddaje swoją wartość Dialowi')}<small>{t('Trzymaj przycisk i kręć Dialem: przycisk programu zmienia jego głośność, mikrofonu czułość, a wejścia monitora jasność. Akcja takiego przycisku działa po puszczeniu.')}</small></span>
        <Switch label={t('Przytrzymany przycisk oddaje swoją wartość Dialowi')} checked={help.lend} onChange={(lend) => setHelp({ lend })} /></div>
    </div>
  );
}
