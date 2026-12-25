import type { EventEmitter } from 'node:events';
import type { BackendStatus, HassEntity, HomePlan, RobotPose, SiteLocation } from '@thuis/shared';

export interface EntityRegistryEntry {
  entity_id: string;
  device_id: string | null;
  area_id: string | null;
  platform: string;
  disabled_by: string | null;
  hidden_by: string | null;
  entity_category: 'config' | 'diagnostic' | null;
  name: string | null;
  original_name: string | null;
  /** The integration's name for this kind of entity (e.g. 'departure'); not always sent. */
  translation_key?: string | null;
  unique_id?: string;
}

export interface DeviceRegistryEntry {
  id: string;
  name: string | null;
  name_by_user: string | null;
  manufacturer: string | null;
  model: string | null;
  area_id: string | null;
  /** The device this one is connected through (a Roborock dock: the robot). */
  via_device_id?: string | null;
}

export interface AreaEntry {
  area_id: string;
  name: string;
  floor_id?: string | null;
}

/** A floor in Home Assistant. Level 0 is the ground floor; it may be left empty. */
export interface FloorEntry {
  floor_id: string;
  name: string;
  level: number | null;
}

export interface Registries {
  entities: EntityRegistryEntry[];
  devices: DeviceRegistryEntry[];
  areas: AreaEntry[];
  /** Absent when Home Assistant has none (or is older than floors, 2024.4). */
  floors?: FloorEntry[];
}

/** The Energy dashboard as set up in Home Assistant (`energy/get_prefs`), unchecked. */
export interface EnergySetup {
  prefs: Record<string, unknown>;
  /** Energy statistic → the cost statistic Home Assistant made for it. */
  costSensors: Record<string, unknown>;
  currency: string | null;
}

/** A row of `recorder/statistics_during_period`; start in milliseconds. */
export interface StatisticRow {
  start: number;
  change?: number | null;
}

export interface StatisticInfo {
  name: string | null;
  /** 'energy', 'volume', … */
  unitClass: string | null;
}

/** Node of a `media_player/browse_media` result. */
export interface BrowseNode {
  title: string;
  media_class?: string;
  media_content_type: string;
  media_content_id: string;
  can_play: boolean;
  can_expand: boolean;
  thumbnail?: string | null;
  children?: BrowseNode[];
}

/** `get_services`: domain → service → description. */
export type ServiceCatalog = Record<string, Record<string, unknown>>;

export interface VacuumSegment {
  id: number;
  name: string;
}

export interface ImageData {
  contentType: string;
  body: Buffer;
}

export interface ProviderEvents {
  state: [entityId: string, entity: HassEntity | null];
  status: [status: BackendStatus];
  robot_pose: [pose: RobotPose | null];
}

/**
 * Source of Home Assistant data: the real instance (live) or the simulation
 * (demo). Everything above this interface is identical for both modes.
 */
export interface HomeProvider extends EventEmitter<ProviderEvents> {
  readonly mode: 'demo' | 'live';
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): BackendStatus;
  states(): ReadonlyMap<string, HassEntity>;
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    returnResponse?: boolean,
  ): Promise<unknown>;
  /** Cached for about a minute. */
  registries(): Promise<Registries>;
  /** Cached for about five minutes. */
  services(): Promise<ServiceCatalog>;
  browseMedia(entityId: string, mediaContentType?: string, mediaContentId?: string): Promise<BrowseNode>;
  /** Rooms the vacuum knows about; [] when the integration offers no way to list them. */
  vacuumSegments(entityId: string): Promise<VacuumSegment[]>;
  /** GET a Home Assistant path (from an approved entity's entity_picture) with credentials. */
  fetchImage(path: string): Promise<ImageData>;
  /**
   * Follows a to-do list's items (`todo/item/subscribe`): `onItems` gets the
   * whole list at once, after every change and after every reconnect, as Home
   * Assistant sends it; null when Home Assistant refuses (no such list).
   * Returns a function that stops it.
   */
  watchTodo(entityId: string, onItems: (items: unknown[] | null) => void): () => void;
  /** A rule's description as written in Home Assistant ('' when it has none). */
  automationDescription(entityId: string): Promise<string>;
  /** The Energy dashboard's settings; null when it isn't set up. */
  energySetup(): Promise<EnergySetup | null>;
  /** How much each counter went up per step, in kWh or m³ (costs in the home's currency). */
  statistics(ids: string[], step: 'hour' | 'day' | 'month', from: Date, to: Date): Promise<Record<string, StatisticRow[]>>;
  statisticInfo(ids: string[]): Promise<Record<string, StatisticInfo>>;
  /** Home location from the HA configuration, rounded to about 1 km; null if HA has none. */
  location?(): Promise<SiteLocation | null>;
  /** Home Assistant's time zone (IANA name) from its configuration; null if it has none. Stays on the server. */
  timeZone?(): Promise<string | null>;
  reconnect(): void;
  /** Latest simulated robot position (demo only), so new clients can show it immediately. */
  robotPose?(): RobotPose | null;
  /** The home's floor plan, at start and whenever it is saved (demo only: its robot drives on it). */
  usePlan?(plan: HomePlan): void;
}
