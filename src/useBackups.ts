import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from './i18n';
import { createBackup, inDesktopApp, listBackups, type Backup, type BackupReason } from './lib';
import { backupText, type Stored } from './storage';

export const BACKUP_REASONS: Record<BackupReason, string> = { daily: 'Codzienna', manual: 'Zrobiona ręcznie', import: 'Przed wczytaniem pliku', delete: 'Przed usunięciem profilu', restore: 'Przed przywróceniem kopii', upgrade: 'Przed przejściem na motywy' };
/** The application may work for many days. */
const CHECK_PAUSE = 60 * 60 * 1000;

export interface Backups {
  /** The newest first. */
  list: Backup[];
  /** Copies the state from before the change that follows. Tells whether it worked. */
  make: (reason: BackupReason) => Promise<boolean>;
}

export function useBackups(stored: Stored, notify: (message: string) => void): Backups {
  const [list, setList] = useState<Backup[]>([]);
  const latest = useRef(stored);
  latest.current = stored;
  const make = useCallback((reason: BackupReason) => {
    if (!inDesktopApp()) return Promise.resolve(false);
    return createBackup(reason, backupText(latest.current)).then((next) => { setList(next); return true; }, (error) => { notify(errorText(error)); return false; });
  }, [notify]);

  useEffect(() => {
    if (!inDesktopApp()) return;
    const check = () => listBackups().then((backups) => {
      setList(backups);
      const today = new Date().toDateString();
      if (!backups.some(({ time }) => new Date(time).toDateString() === today)) void make('daily');
    }, (error) => notify(errorText(error)));
    void check();
    const timer = window.setInterval(() => void check(), CHECK_PAUSE);
    return () => window.clearInterval(timer);
  }, [make, notify]);
  return { list, make };
}
