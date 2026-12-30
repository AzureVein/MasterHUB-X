import { useEffect, useState } from 'react';
import { animateAvatar } from './avatar';
import { errorText, t } from './i18n';
import { AiIcon } from './icons';
import { filmMuseAvatar, hasMuse, inDesktopApp } from './lib';

/** Takes the avatar of Muse for the dial. It is here only while Muse has a window. */
export function AvatarButton({ onFile, notify }: { onFile: (file: File) => Promise<void>; notify: (message: string) => void }) {
  const [here, setHere] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (inDesktopApp()) hasMuse().then(setHere, () => {}); }, []);
  if (!here) return null;
  const take = async () => {
    setBusy(true);
    try {
      const { file, moves } = await animateAvatar(await filmMuseAvatar());
      await onFile(file);
      notify(t(moves ? 'Awatar z Muse porusza się na Dialu.' : 'Ten awatar stoi, więc porusza go sam program. Prawdziwy ruch nagrasz z okna „Udostępnij mojego awatara” w Muse.'));
    } catch (error) { notify(errorText(error)); } finally { setBusy(false); }
  };
  return <button className="button field-button" data-field="muse-avatar" disabled={busy} onClick={() => void take()} title={t('Nagrywa przez 8 sekund awatar z okna Muse. Najlepiej otwórz tam „Udostępnij mojego awatara”. Okno pokaże się na ten czas nad innymi.')}><AiIcon id="muse" size={18} />{busy ? t('Nagrywam…') : t('Awatar z Muse')}</button>;
}
