import { beforeEach, describe, expect, it } from 'vitest';
import { judgeBackups } from '../features/settings/backup';
import { useLangStore } from '../i18n';

const base = { available: true, scheduled: true, lastSuccessful: null, lastAttempted: null, next: null, state: 'idle' };
const NOW = Date.parse('2026-10-11T12:00:00Z');

describe('backup verdict', () => {
  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('raises the alarm when Home Assistant makes no automatic backups', () => {
    expect(judgeBackups({ ...base, scheduled: false }, NOW).level).toBe('danger');
  });

  it('notices a failed or stale backup', () => {
    expect(judgeBackups({ ...base, lastSuccessful: '2026-10-09T03:00:00Z', lastAttempted: '2026-10-11T03:00:00Z' }, NOW).title).toBe(
      'De laatste back-up is mislukt',
    );
    expect(judgeBackups({ ...base, lastSuccessful: '2026-10-05T03:00:00Z', lastAttempted: '2026-10-05T03:00:00Z' }, NOW).level).toBe('warn');
  });

  it('says it in the language of the app', () => {
    useLangStore.setState({ pref: 'en' });
    expect(judgeBackups({ ...base, lastSuccessful: '2026-10-09T03:00:00Z', lastAttempted: '2026-10-11T03:00:00Z' }, NOW).title).toBe('The last backup failed');
  });

  it('is happy with a recent backup and the next one planned', () => {
    expect(
      judgeBackups({ ...base, lastSuccessful: '2026-10-11T03:00:00Z', lastAttempted: '2026-10-11T03:00:00Z', next: '2026-10-12T03:00:00Z' }, NOW).level,
    ).toBe('ok');
  });

  it('does not guess without Home Assistant’s backup sensors', () => {
    expect(judgeBackups({ ...base, available: false }, NOW).level).toBe('unknown');
  });
});
