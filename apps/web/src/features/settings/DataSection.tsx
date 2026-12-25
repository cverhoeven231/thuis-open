import type { HistorySummary } from '@thuis/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Notice, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { rich } from '../../i18n/rich';
import { clockOptions, dateFormat, formatHours, formatNumber, formatSince } from '../../lib/format';
import { api } from './api';
import { TransferSection } from './TransferSection';
import { judgeBackups, useHistoryStatus } from './backup';

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };

const sum = (list: Array<{ hours: number }>) => Math.round(list.reduce((n, d) => n + d.hours, 0) * 10) / 10;

const TAGS = {
  b: (c: ReactNode) => <strong>{c}</strong>,
  i: (c: ReactNode) => <em>{c}</em>,
};

/**
 * Settings → Data: Home Assistant's backups (the safety net for both
 * Home Assistant and this history) and what Thuis has collected so far.
 */
export function DataSection() {
  const t = useT();
  const status = useHistoryStatus();
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  useEffect(() => {
    api.historySummary(7).then(setSummary, () => undefined);
  }, []);
  if (!status) return <p className="section__description">{t('common.loading')}</p>;
  const verdict = judgeBackups(status.backup);

  return (
    <>
      <Section title={t('settings.data.backups')} anchor="backups">
        {verdict.level === 'ok' ? (
          <Notice tone="info" icon="check" title={verdict.title} />
        ) : (
          <Notice tone={verdict.level === 'danger' ? 'danger' : 'warn'} title={verdict.title}>
            {verdict.detail}
          </Notice>
        )}
        <dl className="facts">
          <div>
            <dt>{t('settings.data.lastBackup')}</dt>
            <dd>{status.backup.lastSuccessful ? formatSince(status.backup.lastSuccessful) : t('settings.data.never')}</dd>
          </div>
          <div>
            <dt>{t('settings.data.nextBackup')}</dt>
            <dd>{status.backup.next ? dateFormat({ weekday: 'short', day: 'numeric', month: 'short', ...clockOptions() }).format(new Date(status.backup.next)) : t('settings.data.notPlanned')}</dd>
          </div>
        </dl>
        {verdict.level !== 'ok' && (
          <ol className="steps">
            <li>{rich(t('settings.data.step1'), TAGS)}</li>
            <li>{rich(t('settings.data.step2'), TAGS)}</li>
            <li>{rich(t('settings.data.step3'), TAGS)}</li>
            <li>{rich(t('settings.data.step4'), TAGS)}</li>
          </ol>
        )}
        <p className="section__description">{t('settings.data.backupNote')}</p>
      </Section>

      <TransferSection />

      <Section title={t('settings.data.history')} anchor="geschiedenis">
        {!status.enabled ? (
          <Notice tone="warn" title={t('settings.data.historyOff')}>
            {status.reason}
          </Notice>
        ) : (
          <>
            <dl className="facts">
              <div>
                <dt>{t('settings.data.collectingSince')}</dt>
                <dd>{status.since ? dateFormat(DATE).format(new Date(status.since)) : t('settings.data.today')}</dd>
              </div>
              <div>
                <dt>{t('settings.data.samples')}</dt>
                <dd className="tabular">{formatNumber(status.samples + status.events, 0)}</dd>
              </div>
              <div>
                <dt>{t('settings.data.size')}</dt>
                <dd className="tabular">{t('settings.data.megabytes', { size: formatNumber(status.sizeBytes / 1_048_576, 1) })}</dd>
              </div>
              <div>
                <dt>{t('settings.data.lastSaved')}</dt>
                <dd>{status.lastFlush ? formatSince(status.lastFlush) : '–'}</dd>
              </div>
            </dl>
            {summary && (
              <>
                <h3 className="data-subtitle">{t('settings.data.lastWeek')}</h3>
                <dl className="facts">
                  {summary.heating.length > 0 && (
                    <div>
                      <dt>{t('settings.data.heating')}</dt>
                      <dd className="tabular">{formatHours(sum(summary.heating))}</dd>
                    </div>
                  )}
                  {summary.lights.length > 0 && (
                    <div>
                      <dt>{t('settings.data.lights')}</dt>
                      <dd className="tabular">{formatHours(sum(summary.lights))}</dd>
                    </div>
                  )}
                  {summary.music.length > 0 && (
                    <div>
                      <dt>{t('settings.data.music')}</dt>
                      <dd className="tabular">
                        {t('settings.data.musicValue', { hours: formatHours(sum(summary.music)), count: summary.music.reduce((n, m) => n + m.times, 0) })}
                      </dd>
                    </div>
                  )}
                  {summary.vacuum && (
                    <div>
                      <dt>{t('settings.data.vacuum')}</dt>
                      <dd className="tabular">{t('settings.data.vacuumValue', { count: summary.vacuum.runs, hours: formatHours(summary.vacuum.hours) })}</dd>
                    </div>
                  )}
                  {summary.outdoor && (
                    <div>
                      <dt>{t('settings.data.outdoor')}</dt>
                      <dd className="tabular">
                        {t('settings.data.outdoorValue', {
                          mean: formatNumber(summary.outdoor.mean),
                          min: formatNumber(summary.outdoor.min),
                          max: formatNumber(summary.outdoor.max),
                        })}
                      </dd>
                    </div>
                  )}
                </dl>
              </>
            )}
            <p className="section__description">{t('settings.data.recorded')}</p>
            <a className="btn btn--secondary btn--sm data-export" href="api/history/export" download>
              {t('settings.data.download')}
            </a>
          </>
        )}
      </Section>
    </>
  );
}
