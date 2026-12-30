import { createRoot } from 'react-dom/client';
import App from './App';
import { errorText, localize, setLanguage, systemLanguage, t } from './i18n';
import { answerNative, createBackup, dataBridge, inDesktopApp, noteWindowError } from './lib';
import { openData } from './storage';
import './styles.css';

/** An error while drawing takes the whole window away. It is written to the log, and the window comes back by itself, but not again and again. */
const BACK_PAUSE = 10 * 60_000;
const BACK = 'masterhubx.cameBack';
const root = createRoot(document.getElementById('root')!, { onUncaughtError: (error) => {
  note(error);
  if (Date.now() - Number(sessionStorage.getItem(BACK) ?? 0) < BACK_PAUSE) return;
  sessionStorage.setItem(BACK, String(Date.now()));
  window.setTimeout(() => window.location.reload(), 500);
} });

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

/** One broken thing may repeat with every frame, so only the first ones are written. */
let noted = 0;
function note(error: unknown) {
  if (!inDesktopApp() || noted >= 5) return;
  noted += 1;
  void noteWindowError(error instanceof Error ? `${error.name}: ${error.message}` : 'unknown').catch(() => {});
}
window.addEventListener('error', ({ error }) => { if (error) note(error); });

if (inDesktopApp()) void answerNative().catch(() => {});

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
