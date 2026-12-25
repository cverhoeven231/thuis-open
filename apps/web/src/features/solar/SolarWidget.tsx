import type { SolarDay } from '@thuis/shared';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { dateFormat, formatNumber, formatTime } from '../../lib/format';
import { useEntityStates, useMappedEntities } from '../../state/hooks';
import { formatEnergy, formatPower, totalKwh, totalWatts } from './model';
import { useSolar } from './useSolar';

/**
 * Solar panels: what they produce now, today and in total, and the last seven
 * days as bars. Without a solar sensor the widget isn't there. Read-only.
 */
export function SolarWidget() {
  const t = useT();
  const power = useMappedEntities({ role: 'solar_power' });
  const energy = useMappedEntities({ role: 'solar_energy' });
  const states = useEntityStates([...power, ...energy].map((m) => m.entityId));
  const production = useSolar(energy.length > 0);
  if (!power.length && !energy.length) return null;

  const watts = totalWatts(power.map((m) => states[m.entityId]));
  const today = production?.days.at(-1);
  return (
    <section className="widget widget--solar" aria-labelledby="solar-title">
      <h2 className="widget__title" id="solar-title">
        {t('solar.title')}
      </h2>
      <div className="solar__top">
        {power.length > 0 && (
          <div className="solar__now">
            <span className={`solar__icon${watts ? ' is-on' : ''}`} aria-hidden="true">
              <Icon name="sun" size={24} />
            </span>
            <span>
              <span className="solar__power tabular">{formatPower(watts)}</span>
              <span className="solar__label">{watts === null ? t('solar.unavailable') : t('solar.now')}</span>
            </span>
          </div>
        )}
        {energy.length > 0 && (
          <dl className="solar__facts">
            <div>
              <dt>{today?.from ? t('solar.todaySince', { time: formatTime(new Date(today.from)) }) : t('solar.today')}</dt>
              <dd className="tabular">{formatEnergy(today?.kwh ?? null)}</dd>
            </div>
            <div>
              <dt>{t('solar.total')}</dt>
              <dd className="tabular">{formatEnergy(totalKwh(energy.map((m) => states[m.entityId])))}</dd>
            </div>
          </dl>
        )}
      </div>
      {/* One day says nothing yet; the bars come once there is something to compare. */}
      {production && production.days.filter((d) => d.kwh !== null).length > 1 && <Week days={production.days} />}
    </section>
  );
}

function Week({ days }: { days: SolarDay[] }) {
  const t = useT();
  const max = Math.max(0.1, ...days.map((d) => d.kwh ?? 0));
  return (
    <ol className="solar__week" aria-label={t('solar.week')}>
      {days.map((d, i) => {
        const date = new Date(d.start);
        const value = d.kwh === null ? t('solar.noData') : formatEnergy(d.kwh);
        const text = t('solar.day', {
          day: dateFormat({ weekday: 'long', day: 'numeric', month: 'long' }).format(date),
          value: d.partial && d.kwh !== null ? t('solar.partial', { value }) : value,
        });
        const classes = ['solar__day', i === days.length - 1 && 'is-today', d.partial && 'is-partial'].filter(Boolean).join(' ');
        return (
          <li key={d.start} className={classes} title={text}>
            <span className="sr-only">{text}</span>
            <span className="solar__track" aria-hidden="true">
              <span className="solar__value tabular">{d.kwh === null ? '–' : formatNumber(d.kwh)}</span>
              <span className="solar__bar" style={{ height: `${((d.kwh ?? 0) / max) * 48}px` }} />
            </span>
            <span className="solar__weekday" aria-hidden="true">
              {dateFormat({ weekday: 'short' }).format(date)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
