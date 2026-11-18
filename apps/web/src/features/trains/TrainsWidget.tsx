import { useMemo } from 'react';
import { Icon } from '../../components/Icon';
import { useNow } from '../../lib/environment';
import { formatTime } from '../../lib/format';
import { useEntityStates, useMappedEntities } from '../../state/hooks';
import { useLang, useT } from '../../i18n';
import { commonOrigin, showTrain, trainView, type TrainView } from './model';

/**
 * Trains: the mapped NS routes at a glance, for a quick look before leaving.
 * Per route the departure (the actual time big, the planned one struck through
 * when it's late), the status (on time, minutes late, cancelled, …), the
 * platform (marked when it changed), the arrival and the next train. Routes
 * set for fixed days show only then (from the evening before); without any
 * route to show the widget isn't there. Read-only.
 */
export function TrainsWidget() {
  const t = useT();
  const lang = useLang();
  const mapped = useMappedEntities({ role: 'train' });
  const states = useEntityStates(mapped.map((m) => m.entityId));
  const now = useNow(60_000);
  const trains = useMemo(
    () =>
      mapped
        .map((m) => ({ view: trainView(m, states[m.entityId]), days: m.days }))
        .filter((t) => showTrain(t.view, t.days, now))
        .map((t) => t.view),
    // The status texts are in the current language.
    [mapped, states, now, lang], // eslint-disable-line react-hooks/exhaustive-deps
  );
  if (!trains.length) return null;
  // All from the same station (the usual case): say it once, and per row only where to.
  const origin = commonOrigin(trains);
  const updated = trains
    .map((t) => t.updatedAt)
    .filter((t): t is string => !!t)
    .sort()
    .at(-1);

  return (
    <section className="widget widget--trains" aria-labelledby="trains-title">
      <div className="trains__head">
        <h2 className="widget__title" id="trains-title">
          {t('trains.title')}
          {origin && <span className="trains__origin"> {t('trains.fromStation', { station: origin })}</span>}
        </h2>
        {updated && <span className="trains__updated">NS · {formatTime(new Date(updated))}</span>}
      </div>
      <ul className="trains">
        {trains.map((t) => (
          <li key={t.entityId}>
            <TrainRow train={t} title={origin ? t.to! : t.name} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Keeps "1 transfer" or "arrives 08:31" together; lines only break between facts. */
const together = (s: string) => s.replace(/ /g, '\u00a0');

function TrainRow({ train: tr, title }: { train: TrainView; title: string }) {
  const t = useT();
  // A train that doesn't run has no platform or arrival worth reading; the next one is what counts.
  const facts = (
    tr.cancelled
      ? []
      : [
          tr.platform && (tr.plannedPlatform ? null : t('trains.platform', { platform: tr.platform })),
          tr.arrival && `${t('trains.arrival', { time: tr.arrival })}${tr.arrivalDelayMinutes > 0 ? ` (+${tr.arrivalDelayMinutes})` : ''}`,
          tr.transfers ? t('trains.transfers', { count: tr.transfers }) : null,
        ]
  )
    .filter((f): f is string => !!f)
    .map(together);
  const spoken = [
    tr.name,
    tr.departure ? t('trains.spoken.departure', { time: tr.departure }) : null,
    tr.plannedDeparture ? t('trains.spoken.planned', { time: tr.plannedDeparture }) : null,
    tr.statusLabel,
    tr.plannedPlatform ? t('trains.spoken.platformChanged', { platform: tr.platform ?? '' }) : null,
    tr.next ? t('trains.spoken.next', { time: tr.next }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className={`train train--${tr.tone}`} aria-label={spoken}>
      <div className="train__time tabular" aria-hidden="true">
        <span className={tr.cancelled ? 'train__departure is-cancelled' : 'train__departure'}>{tr.departure ?? '–'}</span>
        {tr.plannedDeparture && <s className="train__planned">{tr.plannedDeparture}</s>}
      </div>
      <div className="train__body" aria-hidden="true">
        <span className="train__route">{title}</span>
        <span className="train__facts">
          {tr.plannedPlatform && !tr.cancelled && (
            <span className="train__platform-changed">
              <Icon name="warning" size={13} /> {t('trains.platformChanged', { platform: tr.platform ?? '', planned: tr.plannedPlatform })}
            </span>
          )}
          {facts.join(' · ')}
        </span>
        {tr.next && <span className="train__next">{t('trains.next', { time: tr.next })}</span>}
      </div>
      <span className="train__status" aria-hidden="true">
        {tr.tone === 'cancelled' && <Icon name="close" size={13} />}
        {tr.tone === 'notice' && <Icon name="warning" size={13} />}
        {tr.tone === 'ok' && <Icon name="check" size={13} />}
        {tr.statusLabel}
      </span>
    </div>
  );
}
