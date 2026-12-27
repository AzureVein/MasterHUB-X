import { useContext, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { errorText, t } from './i18n';
import { inDesktopApp, isWhatsAppInstalled, tryAction } from './lib';
import { WhatsAppContext } from './useSurroundings';

const STORE = 'https://apps.microsoft.com/detail/9NKSQGP7F2NH';

export function useWhatsAppInstalled(notify: (message: string) => void): boolean | undefined {
  const [installed, setInstalled] = useState<boolean>();
  useEffect(() => { if (inDesktopApp()) isWhatsAppInstalled().then(setInstalled, (error) => notify(errorText(error))); }, [notify]);
  return installed;
}

/** There is nothing to connect: the application on this computer is enough. */
export function WhatsAppSettings({ notify }: { notify: (message: string) => void }) {
  const installed = useWhatsAppInstalled(notify);
  const { unread, watch } = useContext(WhatsAppContext);
  useEffect(() => watch(), [watch]);
  return (
    <>
      <div className="group">
        <div className="row" data-field="whatsapp"><span>{t('Aplikacja WhatsApp')}<small>{installed === false ? t('Bez niej „Napisz do” otworzy stronę WhatsApp, a skróty i licznik nie zadziałają.') : t('Nie trzeba się łączyć ani logować. Program nie widzi Twoich wiadomości ani kontaktów i niczego sam nie wysyła.')}</small></span>
          {installed && <em data-phase="connected">{t('Znaleziono')}</em>}
          {installed === false && <button className="button field-button" onClick={() => { tryAction({ type: 'web', param: STORE }).catch((error) => notify(errorText(error))); }}><ExternalLink size={18} />{t('Otwórz stronę')}</button>}</div>
        <div className="row" data-field="whatsapp-unread"><span>{t('Nieprzeczytane czaty')}<small>{t('To liczba z ikony WhatsApp na pasku zadań. Aplikacja musi być otwarta albo przypięta, a w ustawieniach paska zadań Windows włączone wskaźniki na aplikacjach.')}</small></span>
          <em data-phase={typeof unread === 'number' ? 'connected' : undefined}>{typeof unread === 'number' ? unread : t('Nie widać')}</em></div>
      </div>
    </>
  );
}
