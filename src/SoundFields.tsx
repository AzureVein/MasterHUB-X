import { useEffect, useState } from 'react';
import { ChevronDown, FolderOpen } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, listSoundDevices, pickPath } from './lib';
import { ACTIONS } from './model';
import { DeviceChoice } from './SoundDeviceFields';
import { SOUND_AGAIN, soundParts, soundText, type SoundSettings } from './soundFile';
import type { SoundDevice } from './soundDevice';
import { Slider } from './ui';

export function SoundFields({ param, onChange, notify }: { param?: string; onChange: (text: string) => void; notify: (message: string) => void }) {
  const [devices, setDevices] = useState<SoundDevice[]>([]);
  useEffect(() => { if (inDesktopApp()) listSoundDevices().then(({ output }) => setDevices(output), (error) => notify(errorText(error))); }, [notify]);
  const parts = soundParts(param);
  const change = (next: Partial<SoundSettings>) => onChange(soundText({ ...parts, ...next }));
  const { label, placeholder } = ACTIONS.sound.param!;
  const browse = () => { pickPath('sound').then((file) => { if (file) change({ file }); }, (error) => notify(errorText(error))); };
  return (
    <>
      <div className="field"><span>{t(label)}</span><div className="field-row">
        <input className="input" data-field="sound-file" aria-label={t(label)} value={parts.file} placeholder={t(placeholder!)} onChange={(event) => change({ file: event.target.value })} />
        {inDesktopApp() && <button className="button field-button" onClick={browse}><FolderOpen size={18} />{t('Wybierz')}</button>}
      </div></div>
      <div className="field"><span>{t('Głośność')}</span><Slider label="" name={t('Głośność')} step={5} value={parts.volume} onChange={(volume) => change({ volume })} /></div>
      <label className="field"><span>{t('Następne naciśnięcie')}</span><div className="select"><select className="input" data-field="sound-again" value={parts.again} onChange={(event) => change({ again: event.target.value })}>
        {SOUND_AGAIN.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <DeviceChoice label={t('Gdzie grać')} empty={t('Tam, gdzie cały komputer')} value={parts.device} devices={devices} onChange={(device) => change({ device })} />
    </>
  );
}
