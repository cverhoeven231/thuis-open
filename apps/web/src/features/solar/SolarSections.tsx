import { powerWatts } from '@thuis/shared';
import { Icon } from '../../components/Icon';
import { Section } from '../../components/ui';
import { useT } from '../../i18n';
import { formatTime } from '../../lib/format';
import { displayName, useEntityStates, useMappedEntities } from '../../state/hooks';
import { formatEnergy, formatPower, totalKwh, totalOfDays, totalWatts } from './model';
import { SolarWeek } from './SolarWeek';
import { useSolar } from './useSolar';

/** The solar panels' meters in the Energy section: now, today, the last days, in total, and per panel. Read-only. */
export function SolarSections() {
  const t = useT();
  const power = useMappedEntities({ role: 'solar_power' });
  const energy = useMappedEntities({ role: 'solar_energy' });
  const panels = useMappedEntities({ role: 'solar_panel' });
  const states = useEntityStates([...power, ...energy, ...panels].map((m) => m.entityId));
  const production = useSolar(energy.length > 0);

  const watts = totalWatts(power.map((m) => states[m.entityId]));
  const today = production?.days.at(-1);
  const week = production ? totalOfDays(production.days) : null;
  const perPanel = panels.map((m) => ({
    id: m.entityId,
    name: displayName(m, states[m.entityId]),
    watts: powerWatts(states[m.entityId]),
  }));
  // Against the best panel, so one that lags behind stands out.
  const best = Math.max(1, ...perPanel.map((p) => p.watts ?? 0));

  return (
    <>
      {(power.length > 0 || energy.length > 0) && (
        <Section title={t('solar.title')}>
          <div className="energy-tiles">
            {power.length > 0 && (
              <div className="energy-card energy-card--now">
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
              <dl className="energy-facts">
                <Fact label={today?.from ? t('solar.todaySince', { time: formatTime(new Date(today.from)) }) : t('solar.today')} value={formatEnergy(today?.kwh ?? null)} />
                <Fact label={week?.partial ? t('solar.lastDaysPartial') : t('solar.lastDays')} value={formatEnergy(week?.kwh ?? null)} />
                <Fact label={t('solar.total')} value={formatEnergy(totalKwh(energy.map((m) => states[m.entityId])))} />
              </dl>
            )}
          </div>
        </Section>
      )}
      {production && (
        <Section title={t('solar.week')} description={t('solar.weekUnit')}>
          <div className="energy-card energy-card--week">
            <SolarWeek days={production.days} height={110} />
          </div>
        </Section>
      )}
      {perPanel.length > 0 && (
        <Section title={t('solar.panels')} description={t('solar.panelsHint')}>
          <ul className="energy-card solar-panels">
            {perPanel.map((p) => (
              <li key={p.id} className="solar-panels__row">
                <span className="solar-panels__name">{p.name}</span>
                <span className="solar-panels__value tabular">{p.watts === null ? t('solar.unavailable') : formatPower(p.watts)}</span>
                <span className="solar-panels__track" aria-hidden="true">
                  <span className="solar-panels__bar" style={{ width: `${(Math.max(0, p.watts ?? 0) / best) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="energy-card">
      <dt>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}
