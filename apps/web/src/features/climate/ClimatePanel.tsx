import { Icon } from '../../components/Icon';
import { Button, EmptyState, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { formatPercent, formatTemp } from '../../lib/format';
import { useMappedEntities, useRoomSummaries } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { PanelTitle } from '../shell/PanelTitle';
import { RulesSection } from './RulesSection';
import { ThermostatControl } from './ThermostatControl';

export function ClimatePanel() {
  const t = useT();
  const rooms = useRoomSummaries().filter((r) => r.temperature || r.humidity || r.thermostat);
  const thermostats = useMappedEntities({ role: 'thermostat' });
  const selectRoom = useUi((s) => s.selectRoom);
  const setSection = useUi((s) => s.setSection);
  const heating = rooms.filter((r) => r.heating).length;

  return (
    <div className="section-panel">
      <PanelTitle
        title={t('climate.title')}
        subtitle={thermostats.length ? (heating ? t('climate.heatingCount', { count: heating }) : t('climate.noneHeating')) : undefined}
      />

      {!rooms.length && (
        <EmptyState
          icon="thermo"
          title={t('climate.empty.title')}
          action={<Button onClick={() => setSection('settings')}>{t('climate.empty.action')}</Button>}
        >
          {t('climate.empty.body')}
        </EmptyState>
      )}

      {rooms.length > 0 && (
        <Section title={t('climate.byRoom')}>
          <table className="climate-table">
            <thead>
              <tr>
                <th scope="col">{t('common.room')}</th>
                <th scope="col">{t('climate.table.measured')}</th>
                <th scope="col">{t('climate.table.thermostat')}</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.id} onClick={() => selectRoom(r.id)} className="climate-table__row">
                  <th scope="row">
                    <button type="button" className="link-btn" onClick={() => selectRoom(r.id)}>
                      {r.name}
                    </button>
                  </th>
                  <td className="tabular">
                    {r.temperature ? formatTemp(r.temperature.value) : '–'}
                    {r.humidity && (
                      <span className="climate-table__humidity" aria-label={t('climate.table.humidity', { value: formatPercent(r.humidity.value) })}>
                        <Icon name="drop" size={12} />
                        {formatPercent(r.humidity.value)}
                      </span>
                    )}
                    {r.temperature?.source === 'thermostat' && <span className="source-tag">{t('climate.table.fromThermostat')}</span>}
                  </td>
                  <td className="tabular">
                    {r.thermostat ? (
                      <span className={`target${r.heating ? ' is-heating' : ''}`}>
                        {r.heating && <Icon name="flame" size={14} />}
                        {r.targetTemperature !== null ? `→ ${formatTemp(r.targetTemperature)}` : t('common.off')}
                      </span>
                    ) : (
                      <span className="muted">{t('climate.table.none')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {thermostats.length > 0 && (
        <Section title={t('climate.thermostats')}>
          <div className="thermostat-grid">
            {thermostats.map((m) => (
              <ThermostatControl key={m.entityId} mapped={m} compact />
            ))}
          </div>
        </Section>
      )}

      <RulesSection />

      <Section>
        <p className="footnote">
          <Icon name="info" size={15} />
          <span>{t('climate.footnote')}</span>
        </p>
      </Section>
    </div>
  );
}
