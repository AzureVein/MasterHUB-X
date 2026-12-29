import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, listSoundDevices } from './lib';
import { DEVICE_KINDS, deviceChoices, deviceOf, deviceParam, deviceParts, plainName, type SoundDevice, type SoundDevices } from './soundDevice';

interface ChoiceProps { label: string; empty: string; value: string; devices: SoundDevice[]; without?: string; onChange: (value: string) => void }

/** The chosen device stays on the list also when it is not connected. */
export function DeviceChoice({ label, empty, value, devices, without = '', onChange }: ChoiceProps) {
  const left = without ? deviceOf(devices, without) : undefined;
  const choices = deviceChoices(devices).filter(({ device }) => device !== left);
  const chosen = value ? deviceOf(devices, value) : undefined;
  const known = choices.find(({ device }) => device === chosen)?.value;
  return (
    <label className="field"><span>{label}</span><div className="select"><select className="input" value={known ?? value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{empty}</option>
      {choices.map(({ device, value, label }) => <option key={device.id} value={value}>{label}</option>)}
      {value && !known && <option value={value}>{t('{0} (niepodłączone)', plainName(value))}</option>}
    </select><ChevronDown size={18} /></div></label>
  );
}

/** Speakers or a microphone, and the other device that takes turns with it. */
export function SoundDeviceFields({ param, onChange, notify }: { param?: string; onChange: (text: string) => void; notify: (message: string) => void }) {
  const [devices, setDevices] = useState<SoundDevices>({ output: [], input: [] });
  useEffect(() => { if (inDesktopApp()) listSoundDevices().then(setDevices, (error) => notify(errorText(error))); }, [notify]);
  const parts = deviceParts(param);
  const list = parts.kind === DEVICE_KINDS[1] ? devices.input : devices.output;
  const change = (next: Partial<typeof parts>) => onChange(deviceParam({ ...parts, ...next }));
  return (
    <>
      <label className="field"><span>{t('Co zmienić')}</span><div className="select"><select className="input" value={parts.kind} onChange={(event) => change({ kind: event.target.value, first: '', second: '' })}>
        {DEVICE_KINDS.map((kind) => <option key={kind} value={kind}>{t(kind)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <DeviceChoice label={t('Urządzenie')} empty={t('Następne z listy')} value={parts.first} devices={list} onChange={(first) => change({ first })} />
      {parts.first && <DeviceChoice label={t('Na zmianę z')} empty={t('Bez drugiego urządzenia')} value={parts.second} devices={list} without={parts.first} onChange={(second) => change({ second })} />}
    </>
  );
}
