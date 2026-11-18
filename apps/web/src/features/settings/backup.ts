import type { HaBackupStatus } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { api } from './api';

/** A backup older than this is reported as stale. */
const STALE_MS = 3 * 24 * 3_600_000;

export type BackupVerdict =
  | { level: 'ok'; title: string }
  | { level: 'warn' | 'danger'; title: string; detail: string }
  | { level: 'unknown'; title: string; detail: string };

/** How Home Assistant's backups are doing, in words (the current language). */
export function judgeBackups(b: HaBackupStatus, now = Date.now()): BackupVerdict {
  if (!b.available) {
    return {
      level: 'unknown',
      title: t('settings.backup.unknown'),
      detail: t('settings.backup.unknownDetail'),
    };
  }
  if (!b.scheduled && !b.lastSuccessful) {
    return {
      level: 'danger',
      title: t('settings.backup.none'),
      detail: t('settings.backup.noneDetail'),
    };
  }
  const last = b.lastSuccessful ? Date.parse(b.lastSuccessful) : null;
  const attempted = b.lastAttempted ? Date.parse(b.lastAttempted) : null;
  if (attempted !== null && (last === null || attempted > last + 60_000)) {
    return { level: 'danger', title: t('settings.backup.failed'), detail: t('settings.backup.failedDetail') };
  }
  if (last === null || now - last > STALE_MS) {
    return { level: 'warn', title: t('settings.backup.stale'), detail: t('settings.backup.staleDetail') };
  }
  if (!b.scheduled) {
    return { level: 'warn', title: t('settings.backup.notScheduled'), detail: t('settings.backup.notScheduledDetail') };
  }
  return { level: 'ok', title: t('settings.backup.ok') };
}

/** The server's history status (with the backups), refreshed every half hour. */
export function useHistoryStatus() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.historyStatus>> | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api.historyStatus().then(
        (s) => alive && setStatus(s),
        () => undefined,
      );
    void load();
    const timer = window.setInterval(load, 30 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);
  return status;
}
