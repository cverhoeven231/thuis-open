import { type DiscoveredEntity, type EntityRole, type MappedEntity } from '@thuis/shared';
import { t, translate, LANGUAGES, type TKey } from '../../i18n';
import { roomName } from '../../state/hooks';
import { fold, searchWords } from '../../lib/search';

const ROLE_KEYS: Record<EntityRole, TKey> = {
  thermostat: 'settings.roles.thermostat',
  temperature: 'settings.roles.temperature',
  humidity: 'settings.roles.humidity',
  battery: 'settings.roles.battery',
  light: 'settings.roles.light',
  media_player: 'settings.roles.media_player',
  vacuum: 'settings.roles.vacuum',
  vacuum_detail: 'settings.roles.vacuum_detail',
  vacuum_setting: 'settings.roles.vacuum_setting',
  map: 'settings.roles.map',
  scene: 'settings.roles.scene',
  weather: 'settings.roles.weather',
  train: 'settings.roles.train',
  calendar: 'settings.roles.calendar',
  shopping_list: 'settings.roles.shopping_list',
  automation: 'settings.roles.automation',
  solar_power: 'settings.roles.solar_power',
  solar_energy: 'settings.roles.solar_energy',
  solar_panel: 'settings.roles.solar_panel',
};

/** What a role is called, in the current language. */
export const roleLabel = (role: EntityRole) => t(ROLE_KEYS[role]);

export interface DeviceGroup {
  id: string;
  /** Translation keys: the heading, and other words people search the group by. */
  titleKey: TKey;
  keywordsKey: TKey;
  domains: string[];
  platform?: string;
}

const deviceGroup = (id: string, domains: string[], platform?: string): DeviceGroup => ({
  id,
  titleKey: `settings.deviceGroups.${id}.title` as TKey,
  keywordsKey: `settings.deviceGroups.${id}.keywords` as TKey,
  domains,
  ...(platform ? { platform } : {}),
});

export const DEVICE_GROUPS: DeviceGroup[] = [
  deviceGroup('climate', ['climate']),
  // NS routes (Dutch railways) are sensors too, but read as their own thing.
  deviceGroup('train', ['sensor', 'binary_sensor'], 'nederlandse_spoorwegen'),
  deviceGroup('sensor', ['sensor', 'binary_sensor']),
  deviceGroup('light', ['light']),
  deviceGroup('media', ['media_player']),
  deviceGroup('vacuum', ['vacuum', 'image', 'select']),
  deviceGroup('scene', ['scene']),
  deviceGroup('weather', ['weather']),
  deviceGroup('calendar', ['calendar']),
  deviceGroup('todo', ['todo']),
  deviceGroup('automation', ['automation']),
];

/** A text in every language, so a search finds it whichever language it's typed in. */
const everyLanguage = (key: TKey) => LANGUAGES.map((l) => translate(l.id, key)).join(' ');

/** The group an entity is listed under (NS sensors under Trains, other sensors under Sensors). */
export function groupOf(e: Pick<DiscoveredEntity, 'domain' | 'platform'>): DeviceGroup | undefined {
  return DEVICE_GROUPS.find(
    (g) => g.domains.includes(e.domain) && (g.platform ? e.platform === g.platform : !DEVICE_GROUPS.some((o) => o.platform && o.platform === e.platform)),
  );
}

/**
 * Everything an entity can be found by: its names (Home Assistant's, the
 * device's, the one given in Thuis), id, area and room, what it is (its group,
 * and the role it has or is suggested for, in every language), make and model,
 * integration and notes.
 */
export function deviceSearchText(e: DiscoveredEntity, mapped?: MappedEntity): string {
  const group = groupOf(e);
  const role = mapped?.role ?? e.suggestedRole;
  const room = mapped ? mapped.room : e.suggestedRoom;
  return fold(
    [
      e.name,
      mapped?.label,
      e.entityId,
      e.deviceName,
      e.areaName,
      room && roomName(room),
      group && everyLanguage(group.titleKey),
      group && everyLanguage(group.keywordsKey),
      role && everyLanguage(ROLE_KEYS[role]),
      e.manufacturer,
      e.model,
      e.platform,
      e.deviceClass,
      ...e.notes,
    ]
      .filter(Boolean)
      .join(' '),
  );
}

export type DeviceFilter = 'suggested' | 'mapped' | 'all';

/**
 * The entities to list for a filter and search: with a query, every word must
 * be found (in any order). `outside` counts the matches the filter leaves out,
 * so the list can say there are more under All.
 */
export function filterDevices(
  entities: readonly DiscoveredEntity[],
  draft: Readonly<Record<string, MappedEntity>>,
  filter: DeviceFilter,
  query: string,
): { shown: DiscoveredEntity[]; outside: number } {
  const words = searchWords(query);
  const matches = words.length
    ? entities.filter((e) => {
        const text = deviceSearchText(e, draft[e.entityId]);
        return words.every((w) => text.includes(w));
      })
    : entities;
  const shown = matches.filter((e) => filter === 'all' || !!draft[e.entityId] || (filter === 'suggested' && e.suggestedRole !== null));
  return { shown, outside: words.length ? matches.length - shown.length : 0 };
}
