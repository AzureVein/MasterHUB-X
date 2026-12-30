import { ChevronDown, FolderOpen } from 'lucide-react';
import { ShortcutField } from './ActionFields';
import { RECORDERS, clipParam, clipParts } from './clipSave';
import { errorText, t } from './i18n';
import { inDesktopApp, pickPath } from './lib';
import { Segmented } from './ui';

const FOLDERS: Record<string, string> = { NVIDIA: 'Wideo', Medal: 'C:\\Medal', 'Game Bar': 'Wideo\\Przechwycone' };

/** Which program saves the clip, how, and where its file appears. */
export function ClipFields({ param, onChange, notify }: { param?: string; onChange: (text: string) => void; notify: (message: string) => void }) {
  const parts = clipParts(param);
  const change = (next: Partial<typeof parts>) => onChange(clipParam({ ...parts, ...next }));
  const usual = RECORDERS.find(([name]) => name === parts.recorder)![1];
  const browse = () => { pickPath('folder').then((folder) => { if (folder) change({ folder }); }, (error) => notify(errorText(error))); };
  return (
    <>
      <div className="field" data-field="clip-does"><span>{t('Co zrobić')}</span><Segmented label="" value={parts.opens ? 'open' : 'save'} options={[['save', t('Zapisz klip')], ['open', t('Otwórz folder')]]} onChange={(what) => change({ opens: what === 'open' })} /></div>
      <label className="field"><span>{t('Program nagrywający')}</span><div className="select"><select className="input" data-field="recorder" value={parts.recorder} onChange={(event) => onChange(clipParam({ recorder: event.target.value, keys: '', folder: '', opens: parts.opens }))}>
        {RECORDERS.map(([name]) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>
      {!parts.opens && <ShortcutField key={parts.recorder} label={'Skrót zapisu klipu'} value={parts.keys || usual} onChange={(keys) => change({ keys: keys.trim() === usual ? '' : keys })} />}
      <div className="field"><span>{t('Folder z klipami')}</span><div className="field-row">
        <input className="input" data-field="clip-folder" aria-label={t('Folder z klipami')} value={parts.folder} placeholder={FOLDERS[parts.recorder] ? t(FOLDERS[parts.recorder]) : t('np. D:\\Klipy')} onChange={(event) => change({ folder: event.target.value })} />
        {inDesktopApp() && <button className="button field-button" onClick={browse}><FolderOpen size={18} />{t('Wybierz')}</button>}
      </div></div>
      {parts.opens ? <p className="hint">{t('Otwiera folder, w którym program zapisuje klipy. Dobrze pasuje do przytrzymania przycisku, który je zapisuje.')}</p> : <p className="hint">{t('Program musi już nagrywać w tle. Przycisk pokaże „Zapisany” dopiero wtedy, gdy plik jest w folderze. Dla OBS wybierz „Zapisz powtórkę”.')}</p>}
    </>
  );
}
