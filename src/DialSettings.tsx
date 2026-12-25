import { t } from './i18n';
import { MOMENTS, MOMENT_KINDS } from './moments';
import type { Settings } from './storage';
import { Switch } from './ui';

/** What the dial does in every profile. */
export function DialSettings({ settings, onSettings }: { settings: Settings; onSettings: (settings: Settings) => void }) {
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
      <h2>{t('Współpraca z innymi modułami')}</h2>
      <div className="row"><span>{t('Pokazuj na Dialu, czym sterujesz')}<small>{t('Gdy zmieniasz głośność faderem lub pokrętłem, Dial pokazuje nazwę aplikacji i poziom. Znika sekundę po zatrzymaniu.')}</small></span>
        <Switch label={t('Pokazuj na Dialu, czym sterujesz')} checked={settings.volumeNotice} onChange={(volumeNotice) => onSettings({ ...settings, volumeNotice })} /></div>
      <div className="row"><span>{t('Przytrzymany przycisk oddaje swoją wartość Dialowi')}<small>{t('Trzymaj przycisk i kręć Dialem: przycisk programu zmienia jego głośność, mikrofonu czułość, a wejścia monitora jasność. Akcja takiego przycisku działa po puszczeniu.')}</small></span>
        <Switch label={t('Przytrzymany przycisk oddaje swoją wartość Dialowi')} checked={help.lend} onChange={(lend) => setHelp({ lend })} /></div>
    </div>
  );
}
