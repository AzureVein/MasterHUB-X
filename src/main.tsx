import { createRoot } from 'react-dom/client';
import App from './App';
import { errorText, localize, setLanguage, systemLanguage, t } from './i18n';
import { createBackup, dataBridge, inDesktopApp } from './lib';
import { openData } from './storage';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

/** Without the profiles the program does not start, because it would write new ones over them. */
function StartProblem({ error }: { error: unknown }) {
  return (
    <main className="start-problem">
      <h1>{t('Nie udało się otworzyć Twoich profili')}</h1>
      <p>{localize(errorText(error))}</p>
      <p>{t('Nic nie zostało skasowane. Sprawdź, czy inny program nie używa plików z profilami, i spróbuj ponownie.')}</p>
      <button className="button primary" onClick={() => void start()}>{t('Spróbuj ponownie')}</button>
    </main>
  );
}

async function start() {
  try {
    if (inDesktopApp()) await openData(dataBridge, (before) => createBackup('upgrade', before));
    root.render(<App />);
  } catch (error) {
    setLanguage(systemLanguage());
    root.render(<StartProblem error={error} />);
  }
}
void start();
