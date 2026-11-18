import type { RoomType } from '@thuis/shared';
import type { IconName } from '../../components/Icon';
import { t } from '../../i18n';
import { formatPercent, formatTemp } from '../../lib/format';
import type { RoomSummary } from '../../state/hooks';

/** The icon for a room, by its type. */
export const ROOM_TYPE_ICON: Record<RoomType, IconName> = {
  living: 'sofa',
  kitchen: 'pot',
  dining: 'pot',
  bedroom: 'bed',
  kids: 'bed',
  office: 'desk',
  bathroom: 'bath',
  toilet: 'bath',
  hall: 'door',
  stairs: 'door',
  laundry: 'grid',
  storage: 'grid',
  garage: 'grid',
  outdoor: 'sun',
  other: 'home',
};

/** What a screen reader hears for a room: name, readings and what is on (in the current language). */
export function roomAriaLabel(room: RoomSummary): string {
  const parts = [room.name];
  if (room.temperature) {
    const temp = formatTemp(room.temperature.value);
    parts.push(room.temperature.source === 'thermostat' ? t('overview.roomAria.tempFromThermostat', { temp }) : temp);
  }
  if (room.humidity) parts.push(t('overview.roomAria.humidity', { value: formatPercent(room.humidity.value) }));
  if (room.lightsOn) parts.push(t('overview.roomAria.lightsOn', { count: room.lightsOn }));
  if (room.heating) parts.push(t('overview.roomAria.heating'));
  if (room.playing) parts.push(t('overview.roomAria.playing'));
  return parts.join(', ');
}
