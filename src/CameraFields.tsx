import { useEffect, useState } from 'react';
import { Camera, ChevronDown } from 'lucide-react';
import { AUTOMATIC, CAMERA_PARTS, cameraSet, cameraSetParam, cameraTurn, cameraTurnParam, keptValues } from './camera';
import { errorText, t } from './i18n';
import { cameraValues, inDesktopApp, listCameras } from './lib';
import type { Action } from './types';
import { Switch } from './ui';

interface FieldsProps { action: Action; onChange: (text: string) => void; notify: (message: string) => void }

/** Reading the names does not turn any camera on. */
function CameraChoice({ value, onChange, notify }: { value: string; onChange: (name: string) => void; notify: (message: string) => void }) {
  const [names, setNames] = useState<string[]>();
  useEffect(() => {
    if (!inDesktopApp()) return;
    let current = true;
    listCameras().then((all) => { if (current) setNames([...new Set(all)]); }, (error) => notify(errorText(error)));
    return () => { current = false; };
  }, [notify]);
  return (
    <label className="field"><span>{t('Kamera')}</span><div className="select"><select className="input" data-field="camera" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t('Pierwsza kamera')}</option>
      {value && !names?.includes(value) && <option value={value}>{names ? t('{0} (teraz niepodłączona)', value) : value}</option>}
      {names?.map((name) => <option key={name} value={name}>{name}</option>)}
    </select><ChevronDown size={18} /></div>
    {names?.length === 0 && <small className="hint">{t('Windows nie widzi teraz żadnej kamery.')}</small>}</label>
  );
}

/** What a knob changes in the camera. */
export function CameraTurnFields({ action, onChange, notify }: FieldsProps) {
  const turn = cameraTurn(action.param);
  const change = (next: Partial<typeof turn>) => onChange(cameraTurnParam({ ...turn, ...next }));
  return (
    <>
      <label className="field"><span>{t('Co regulować')}</span><div className="select"><select className="input" data-field="camera-part" value={turn.part} onChange={(event) => change({ part: event.target.value })}>
        {CAMERA_PARTS.map(([id, name]) => <option key={id} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      <CameraChoice value={turn.camera} onChange={(camera) => change({ camera })} notify={notify} />
      <div className="setting" data-field="camera-picture"><span>{t('Pokaż obraz z kamery na Dialu')}</span><Switch label={t('Pokaż obraz z kamery na Dialu')} checked={turn.picture} onChange={(picture) => change({ picture })} /></div>
      <p className="hint">{turn.picture ? t('Obraz widać tylko podczas kręcenia i chwilę po nim. Lampka kamery się wtedy zapala. Obraz nie jest nigdzie zapisywany.') : t('Nie każda kamera ma wszystkie ustawienia. Zoomu często brakuje w kamerach laptopów.')}</p>
    </>
  );
}

/** Settings of the camera that come back with one press. */
export function CameraSetFields({ action, onChange, notify }: FieldsProps) {
  const { camera, values } = cameraSet(action.param);
  const [reading, setReading] = useState(false);
  const keep = async () => {
    setReading(true);
    try {
      const kept = keptValues(await cameraValues(camera));
      if (kept.some(Boolean)) onChange(cameraSetParam(camera, kept)); else notify(t('Tej kamery nie da się ustawić z programu.'));
    } catch (error) { notify(errorText(error)); }
    setReading(false);
  };
  const change = (index: number, value: string) => onChange(cameraSetParam(camera, values.map((old, other) => other === index ? value : old)));
  return (
    <>
      <CameraChoice value={camera} onChange={(name) => onChange(cameraSetParam(name, values))} notify={notify} />
      <button className="button field-button" type="button" data-field="camera-keep" disabled={!inDesktopApp() || reading} onClick={() => void keep()}><Camera size={18} />{t('Zapamiętaj obecne ustawienia')}</button>
      {CAMERA_PARTS.map(([id, name], index) => (
        <label key={id} className="field"><span>{t(name)}</span><div className="select"><select className="input" data-field={`camera-${id}`} value={values[index]} onChange={(event) => change(index, event.target.value)}>
          <option value="">{t('Nie zmieniaj')}</option>
          <option value={AUTOMATIC}>{t('Automatycznie')}</option>
          {values[index] && values[index] !== AUTOMATIC && <option value={values[index]}>{t('Zapamiętane: {0}', values[index])}</option>}
        </select><ChevronDown size={18} /></div></label>
      ))}
      <p className="hint">{t('Ustaw kamerę pokrętłem albo w innym programie, a potem zapamiętaj. Liczby pochodzą z kamery, więc każda ma inne.')}</p>
    </>
  );
}
