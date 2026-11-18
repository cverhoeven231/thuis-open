import { friendlyName, numericState, type MappedEntity } from '@thuis/shared';
import { useMemo } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { BatteryLevel } from '../../components/ui';
import { useT, type TKey } from '../../i18n';
import { useEntityStates } from '../../state/hooks';
import { useApp } from '../../state/store';

const ROLE_ICON: Partial<Record<MappedEntity['role'], IconName>> = {
  thermostat: 'thermo',
  temperature: 'thermo',
  humidity: 'drop',
  light: 'bulb',
  media_player: 'speaker',
  vacuum: 'vacuum',
  scene: 'sparkle',
  map: 'map',
};

const ROLE_KIND: Partial<Record<MappedEntity['role'], TKey>> = {
  thermostat: 'room.kind.thermostat',
  temperature: 'room.kind.sensor',
  humidity: 'room.kind.sensor',
  light: 'room.kind.light',
  media_player: 'room.kind.speaker',
  vacuum: 'room.kind.vacuum',
};

interface DeviceGroup {
  key: string;
  name: string;
  model?: string;
  roles: MappedEntity[];
  battery?: MappedEntity;
}

/**
 * Physical devices behind the mapped entities, with availability and battery.
 * Batteries live here (and in Settings), not on the main screen.
 */
export function DeviceList({ entities }: { entities: MappedEntity[] }) {
  const t = useT();
  const devices = useApp((s) => s.devices);
  const allMapped = useApp((s) => s.mapping.entities);
  const groups = useMemo(() => {
    const map = new Map<string, DeviceGroup>();
    for (const e of entities) {
      if (e.role === 'scene' || e.role === 'battery') continue;
      const key = e.deviceId ?? e.entityId;
      const info = e.deviceId ? devices[e.deviceId] : undefined;
      const g = map.get(key) ?? { key, name: info?.name ?? '', model: [info?.manufacturer, info?.model].filter(Boolean).join(' '), roles: [] };
      g.roles.push(e);
      map.set(key, g);
    }
    for (const g of map.values()) {
      const deviceId = g.roles[0]?.deviceId;
      if (deviceId) g.battery = allMapped.find((m) => m.role === 'battery' && m.deviceId === deviceId);
    }
    return [...map.values()];
  }, [entities, devices, allMapped]);

  const ids = groups.flatMap((g) => [...g.roles.map((r) => r.entityId), ...(g.battery ? [g.battery.entityId] : [])]);
  const states = useEntityStates(ids);

  if (!groups.length) return null;
  return (
    <ul className="device-list">
      {groups.map((g) => {
        const primary = g.roles[0]!;
        const unavailable = g.roles.some((r) => states[r.entityId]?.state === 'unavailable');
        const name = primary.label || g.name || friendlyName(states[primary.entityId], primary.entityId);
        const battery = g.battery ? numericState(states[g.battery.entityId]) : null;
        const kind = ROLE_KIND[primary.role];
        return (
          <li key={g.key} className={`device-row${unavailable ? ' is-unavailable' : ''}`}>
            <span className="device-row__icon">
              <Icon name={ROLE_ICON[primary.role] ?? 'grid'} size={18} />
            </span>
            <span className="device-row__text">
              <strong>{name}</strong>
              <span>{[kind ? t(kind) : null, g.model].filter(Boolean).join(' · ')}</span>
            </span>
            {unavailable ? (
              <span className="device-row__status is-warn">
                <Icon name="offline" size={16} /> {t('room.unavailable')}
              </span>
            ) : g.battery ? (
              <BatteryLevel level={battery} />
            ) : (
              <span className="device-row__status">{t('room.connected')}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
