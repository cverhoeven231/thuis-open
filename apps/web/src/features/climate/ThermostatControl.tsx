import { hasValue, numericState, type MappedEntity } from '@thuis/shared';
import { Icon } from '../../components/Icon';
import { TickDial } from '../../components/TickDial';
import { BatteryLevel, IconButton, Segmented, SyncMark } from '../../components/ui';
import { useT, type TKey } from '../../i18n';
import { formatSince, formatTemp } from '../../lib/format';
import { useThermostat } from './useThermostat';

/** The HVAC modes offered (others a thermostat may have are left out). */
const MODE_LABEL: Record<string, TKey> = {
  off: 'climate.modes.off',
  heat: 'climate.modes.heat',
  cool: 'climate.modes.cool',
  heat_cool: 'climate.modes.heat_cool',
  auto: 'climate.modes.auto',
};

/** `embedded`: inside a room tile, which is the card already. */
export function ThermostatControl({ mapped, compact, embedded }: { mapped: MappedEntity; compact?: boolean; embedded?: boolean }) {
  const t = useT();
  const th = useThermostat(mapped);
  const { entity, battery, caps, name, unavailable, off, own, action, disabled, canControl, shown } = th;

  const statusNode = unavailable ? (
    <span className="dial-status dial-status--warn">{t('climate.status.unavailable')}</span>
  ) : off ? (
    <span className="dial-status">{t('common.off')}</span>
  ) : action === 'heating' || action === 'preheating' ? (
    <span className="dial-status dial-status--heat">
      <Icon name="flame" size={14} /> {t('climate.status.heating')}
    </span>
  ) : action === 'idle' ? (
    <span className="dial-status">{t('climate.status.idle')}</span>
  ) : null;

  const showModes = caps.hvacModes.includes('off') && caps.hvacModes.length > 1;
  const setMode = th.setMode;

  return (
    <div className={`thermostat${compact ? ' thermostat--compact' : ''}${embedded ? ' thermostat--embedded' : ''}`}>
      <div className="thermostat__head">
        <div>
          <strong className="thermostat__name">
            {name}
            <SyncMark pending={th.pending} confirmedAt={th.confirmedAt} />
          </strong>
          <span className="thermostat__sub">{t('climate.thermostat')}</span>
        </div>
        {battery && <BatteryLevel level={numericState(battery)} />}
      </div>

      <div className="thermostat__dial">
        <TickDial
          value={shown}
          min={caps.minTemp}
          max={caps.maxTemp}
          step={caps.step}
          current={own}
          active={!off && !unavailable}
          disabled={disabled || off}
          pending={th.pending}
          label={t('climate.targetOf', { name })}
          caption={off ? t('climate.captionOff') : t('climate.caption')}
          status={statusNode}
          onPreview={th.preview}
          onCommit={th.commit}
          onCancel={th.cancel}
        />
        <div className="thermostat__steppers">
          <IconButton icon="minus" label={t('climate.colder')} variant="filled" size="lg" disabled={!th.canLower} onClick={() => th.nudge(-caps.step)} />
          <IconButton icon="plus" label={t('climate.warmer')} variant="filled" size="lg" disabled={!th.canRaise} onClick={() => th.nudge(caps.step)} />
        </div>
      </div>

      {showModes && (
        <Segmented
          label={t('climate.modeOf', { name })}
          value={entity?.state ?? null}
          disabled={!canControl || unavailable}
          options={caps.hvacModes.filter((m) => m in MODE_LABEL).map((m) => ({ value: m, label: t(MODE_LABEL[m]!) }))}
          onChange={setMode}
        />
      )}

      <dl className="facts">
        <div>
          <dt>{t('climate.facts.temperature')}</dt>
          <dd className="tabular">{typeof own === 'number' ? formatTemp(own) : '–'}</dd>
        </div>
        {caps.reportsAction && (
          <div>
            {/* hvac_action as reported by HA; no valve position is derived from it. */}
            <dt>{t('climate.facts.activity')}</dt>
            <dd>
              {action === 'heating' || action === 'preheating'
                ? t('climate.status.heating')
                : action === 'idle'
                  ? t('climate.status.idle')
                  : action === 'off'
                    ? t('common.off')
                    : '–'}
            </dd>
          </div>
        )}
        {entity && hasValue(entity) && (
          <div>
            <dt>{t('climate.facts.updated')}</dt>
            <dd>{formatSince(entity.last_updated)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
