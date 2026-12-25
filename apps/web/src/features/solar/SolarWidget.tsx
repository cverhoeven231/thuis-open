import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { formatTime } from '../../lib/format';
import { useEntityStates, useMappedEntities } from '../../state/hooks';
import { formatEnergy, formatPower, totalKwh, totalWatts } from './model';
import { SolarWeek } from './SolarWeek';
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
      {production && production.days.filter((d) => d.kwh !== null).length > 1 && <SolarWeek days={production.days} />}
    </section>
  );
}
