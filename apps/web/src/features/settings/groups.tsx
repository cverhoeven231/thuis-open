import type { ReactNode } from 'react';
import type { IconName } from '../../components/Icon';
import { Section } from '../../components/ui';
import { t, type TKey } from '../../i18n';
import { fold, searchWords } from '../../lib/search';
import { useApp } from '../../state/store';
import { DataSection } from './DataSection';
import { MappingEditor } from './MappingEditor';
import { RemoteSection } from './RemoteSection';
import { VacuumMapSection } from './VacuumMapSection';
import { PlannerSettings } from '../planner/PlannerSettings';
import { HallwaySettings } from '../hallway/HallwaySettings';
import {
  AboutSection,
  BatterySection,
  DeveloperSection,
  ConnectionSection,
  DisplaySection,
  InstallSection,
  LaterSection,
  SessionsSection,
} from './sections';

export type GroupId =
  | 'plattegrond'
  | 'apparaten'
  | 'stofzuiger'
  | 'gangscherm'
  | 'batterijen'
  | 'gegevens'
  | 'verbinding'
  | 'toegang'
  | 'afstand'
  | 'weergave'
  | 'beginscherm'
  | 'binnenkort'
  | 'over'
  | 'ontwikkelaar';

export interface SettingsGroup {
  id: GroupId;
  titleKey: TKey;
  icon: IconName;
  descriptionKey?: TKey;
  /** Only with the developer options switched on. */
  dev?: boolean;
  render: () => ReactNode;
}

/** A searchable setting: `id` matches a `data-setting` anchor inside the group. */
export interface SearchEntry {
  id: string;
  group: GroupId;
  titleKey: TKey;
  /** Other words people search it by, in that language (may include common words of the other one). */
  keywordsKey: TKey;
}

function DevicesGroup() {
  const mapping = useApp((s) => s.mapping);
  return (
    <Section anchor="apparaten">
      <MappingEditor current={mapping} />
    </Section>
  );
}

export const GROUP_SECTIONS: Array<{ headingKey: TKey; groups: SettingsGroup[] }> = [
  {
    headingKey: 'settings.sections.home',
    groups: [
      {
        id: 'plattegrond',
        titleKey: 'settings.groups.plan.title',
        icon: 'plan',
        descriptionKey: 'settings.groups.plan.description',
        render: () => <PlannerSettings />,
      },
      {
        id: 'apparaten',
        titleKey: 'settings.groups.devices.title',
        icon: 'grid',
        descriptionKey: 'settings.groups.devices.description',
        render: () => <DevicesGroup />,
      },
      {
        id: 'stofzuiger',
        titleKey: 'settings.groups.vacuum.title',
        icon: 'vacuum',
        descriptionKey: 'settings.groups.vacuum.description',
        render: () => <VacuumMapSection />,
      },
      {
        id: 'gangscherm',
        titleKey: 'settings.groups.hallway.title',
        icon: 'door',
        descriptionKey: 'settings.groups.hallway.description',
        render: () => <HallwaySettings />,
      },
      { id: 'batterijen', titleKey: 'settings.groups.batteries.title', icon: 'battery', render: () => <BatterySection /> },
      {
        id: 'gegevens',
        titleKey: 'settings.groups.data.title',
        icon: 'chart',
        descriptionKey: 'settings.groups.data.description',
        render: () => <DataSection />,
      },
    ],
  },
  {
    headingKey: 'settings.sections.connection',
    groups: [
      { id: 'verbinding', titleKey: 'settings.groups.connection.title', icon: 'link', render: () => <ConnectionSection /> },
      { id: 'toegang', titleKey: 'settings.groups.access.title', icon: 'lock', render: () => <SessionsSection /> },
      {
        id: 'afstand',
        titleKey: 'settings.groups.remote.title',
        icon: 'globe',
        descriptionKey: 'settings.groups.remote.description',
        render: () => <RemoteSection />,
      },
    ],
  },
  {
    headingKey: 'settings.sections.device',
    groups: [
      { id: 'weergave', titleKey: 'settings.groups.display.title', icon: 'sun', render: () => <DisplaySection /> },
      { id: 'beginscherm', titleKey: 'settings.groups.install.title', icon: 'device', render: () => <InstallSection /> },
    ],
  },
  {
    headingKey: 'settings.sections.about',
    groups: [
      { id: 'binnenkort', titleKey: 'settings.groups.later.title', icon: 'sparkle', render: () => <LaterSection /> },
      { id: 'over', titleKey: 'settings.groups.about.title', icon: 'info', render: () => <AboutSection /> },
      {
        id: 'ontwikkelaar',
        titleKey: 'settings.groups.developer.title',
        icon: 'code',
        dev: true,
        descriptionKey: 'settings.groups.developer.description',
        render: () => <DeveloperSection />,
      },
    ],
  },
];

export const ALL_GROUPS: SettingsGroup[] = GROUP_SECTIONS.flatMap((s) => s.groups);

/** A search entry whose texts are `settings.search.<key>.title` and `.keywords`. */
const entry = (id: string, group: GroupId, key: string): SearchEntry => ({
  id,
  group,
  titleKey: `settings.search.${key}.title` as TKey,
  keywordsKey: `settings.search.${key}.keywords` as TKey,
});

export const SEARCH_ENTRIES: SearchEntry[] = [
  entry('plattegrond', 'plattegrond', 'plan'),
  entry('apparaten', 'apparaten', 'devices'),
  entry('stofzuiger-kamers', 'apparaten', 'vacuumRooms'),
  entry('stofzuiger-kaart', 'stofzuiger', 'vacuumMap'),
  entry('gangscherm', 'gangscherm', 'hallway'),
  entry('backups', 'gegevens', 'backups'),
  entry('overzetten', 'gegevens', 'transfer'),
  entry('geschiedenis', 'gegevens', 'history'),
  entry('batterijen', 'batterijen', 'batteries'),
  entry('verbinding', 'verbinding', 'connection'),
  entry('storing', 'verbinding', 'fault'),
  entry('versies', 'verbinding', 'versions'),
  entry('afstand', 'afstand', 'remote'),
  entry('toegang', 'toegang', 'access'),
  entry('thema', 'weergave', 'theme'),
  entry('taal', 'weergave', 'language'),
  entry('kwaliteit', 'weergave', 'quality'),
  entry('scherm', 'weergave', 'keepAwake'),
  entry('omgeving', 'weergave', 'ambience'),
  entry('versie', 'over', 'version'),
  entry('omgeving-testen', 'ontwikkelaar', 'skyLab'),
  entry('ontwikkelaarsopties', 'ontwikkelaar', 'devOptions'),
  entry('beginscherm', 'beginscherm', 'install'),
  entry('energie', 'binnenkort', 'energy'),
  entry('standen', 'binnenkort', 'modes'),
];

/**
 * Every word of the query must appear (in the current language, ignoring case
 * and accents); titles that start with the query rank first.
 */
export function searchSettings(query: string, entries: SearchEntry[] = SEARCH_ENTRIES): SearchEntry[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const groupTitle = new Map(ALL_GROUPS.map((g) => [g.id, t(g.titleKey)]));
  return entries
    .map((e) => {
      const title = fold(t(e.titleKey));
      const haystack = `${title} ${fold(t(e.keywordsKey))} ${fold(groupTitle.get(e.group) ?? '')}`;
      if (!words.every((w) => haystack.includes(w))) return null;
      const score = (title.startsWith(words[0]!) ? 0 : title.includes(words[0]!) ? 1 : 2) + (e.id === e.group ? 0 : 0.5);
      return { e, score };
    })
    .filter((r): r is { e: SearchEntry; score: number } => r !== null)
    .sort((a, b) => a.score - b.score)
    .map((r) => r.e);
}

/** What a device can still look at and change when it's used remotely: its own display, and information. */
const REMOTE_GROUPS = new Set<GroupId>(['batterijen', 'afstand', 'weergave', 'beginscherm', 'over']);
/** Settings of the 3D home, which phones don't show. */
const THREE_D_SETTINGS = new Set(['kwaliteit', 'omgeving', 'stofzuiger-kaart']);
const THREE_D_GROUPS = new Set<GroupId>(['stofzuiger']);

/**
 * The groups and search entries this device may see: the developer group only
 * when unlocked; remotely only what's about this device (the server refuses
 * the rest anyway); on phones nothing about the 3D view. Empty sections drop out.
 */
export function visibleSettings(devMode: boolean, { remote = false, phone = false }: { remote?: boolean; phone?: boolean } = {}) {
  const hidden = new Set(
    ALL_GROUPS.filter((g) => (g.dev && !devMode) || (remote && !REMOTE_GROUPS.has(g.id)) || (phone && THREE_D_GROUPS.has(g.id))).map((g) => g.id),
  );
  return {
    sections: GROUP_SECTIONS.map((s) => ({ ...s, groups: s.groups.filter((g) => !hidden.has(g.id)) })).filter((s) => s.groups.length > 0),
    entries: SEARCH_ENTRIES.filter((e) => !hidden.has(e.group) && !(phone && THREE_D_SETTINGS.has(e.id))),
  };
}
