import type { PresenceState } from '@thuis/shared';
import { useState, type CSSProperties } from 'react';
import { Icon } from '../../components/Icon';
import { StatusDot } from '../../components/ui';
import { useT } from '../../i18n';
import { useNow } from '../../lib/environment';
import { formatDate, formatTime } from '../../lib/format';
import { setState, toast, useApp } from '../../state/store';
import { api, apiErrorText } from '../settings/api';
import { connectionView } from '../shell/ConnectionPill';
import { Toasts } from '../shell/Toasts';
import { UpdatePrompt } from '../shell/UpdatePrompt';
import { sinceText, tileColumns } from './model';
import { useFreshPage } from './useFreshPage';

/**
 * Who is home, for a small touch screen by the door: the time, a big tile per
 * person (tap to switch between home and away) and "Everyone away".
 */
export function HallwayScreen() {
  const t = useT();
  const now = useNow(60_000);
  const people = useApp((s) => s.presence);
  const socket = useApp((s) => s.socket);
  const status = useApp((s) => s.status);
  const hasSnapshot = useApp((s) => s.hasSnapshot);
  const [busy, setBusy] = useState(false);
  useFreshPage();

  // Setting someone only needs the Thuis server; Home Assistant may be away.
  const online = socket === 'open';
  const connection = connectionView({ socket, status, hasSnapshot }, t);

  const run = async (change: () => Promise<PresenceState[]>) => {
    setBusy(true);
    try {
      setState({ presence: await change() });
    } catch (error) {
      toast('error', t('hallway.failed'), apiErrorText(error));
    } finally {
      setBusy(false);
    }
  };

  const allAway = !!people?.length && people.every((p) => p.home === false);

  return (
    <main className="hallway" aria-label={t('hallway.title')}>
      <header className="hallway__top">
        <time className="hallway__clock tabular">{formatTime(now)}</time>
        <span className="hallway__date">{formatDate(now)}</span>
        {connection.tone !== 'ok' && (
          <span className="hallway__status" role="status">
            <StatusDot tone={connection.tone} pulse={connection.pulse} />
            {connection.label}
          </span>
        )}
      </header>

      {people?.length === 0 ? (
        <div className="hallway__empty">
          <strong>{t('hallway.empty')}</strong>
          <p>{t('hallway.emptyText')}</p>
        </div>
      ) : (
        <ul className="hallway__people" style={{ '--columns': tileColumns(people?.length ?? 0) } as CSSProperties}>
          {(people ?? []).map((p) => (
            <li key={p.id}>
              <PersonTile person={p} now={now} disabled={!online || busy} onSet={(home) => void run(() => api.setPresence(p.id, home))} />
            </li>
          ))}
        </ul>
      )}

      {!!people?.length && (
        <button type="button" className="hallway__all" disabled={!online || busy || allAway} onClick={() => void run(api.everyoneAway)}>
          <Icon name={allAway ? 'check' : 'logout'} size={24} />
          {allAway ? t('hallway.everyoneIsAway') : t('hallway.everyoneAway')}
        </button>
      )}
      <Toasts />
      <UpdatePrompt />
    </main>
  );
}

function PersonTile({ person, now, disabled, onSet }: { person: PresenceState; now: Date; disabled: boolean; onSet: (home: boolean) => void }) {
  const t = useT();
  const { name, home } = person;
  const key = home === null ? 'unknown' : home ? 'home' : 'away';
  // Where it comes from only matters for someone who can change without a tap.
  const source = person.source && t(`hallway.${person.source}`);
  const detail = home === null ? t('hallway.tapToSet') : [source, sinceText(person.since, now)].filter(Boolean).join(' · ');
  const label = home === null ? t('hallway.tileUnknown', { name }) : home ? t('hallway.tileHome', { name }) : t('hallway.tileAway', { name });
  return (
    <button type="button" className={`hallway-tile hallway-tile--${key}`} aria-label={label} disabled={disabled} onClick={() => onSet(home !== true)}>
      <span className="hallway-tile__name">{name}</span>
      <span className="hallway-tile__state">
        <Icon name={home ? 'home' : 'door'} size={40} />
        {t(`hallway.${key}`)}
      </span>
      <span className="hallway-tile__detail">{detail}</span>
    </button>
  );
}
