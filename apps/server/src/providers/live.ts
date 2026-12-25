/**
 * Live provider: the real Home Assistant through one WebSocket connection,
 * plus authenticated HTTP for images.
 */
import { EventEmitter } from 'node:events';
import { type BackendStatus, type HassEntity, type SiteLocation } from '@thuis/shared';
import type { HaConnectionConfig } from '../config';
import { MESSAGES, ServiceError } from '../errors';
import { HaClient, type HaClientOptions, type HaStatus } from '../ha/haClient';
import { silentLogger, type Logger } from '../logger';
import { fetchImageUrl, ImageFetchError, isRelativeHaPath } from '../media/images';
import type {
  AreaEntry,
  FloorEntry,
  BrowseNode,
  DeviceRegistryEntry,
  EnergySetup,
  EntityRegistryEntry,
  HomeProvider,
  ImageData,
  ProviderEvents,
  Registries,
  ServiceCatalog,
  StatisticInfo,
  StatisticRow,
  VacuumSegment,
} from './types';

const REGISTRY_TTL_MS = 60_000;
const SERVICES_TTL_MS = 5 * 60_000;
const LOCATION_TTL_MS = 60 * 60_000;

/** Rounds to two decimals (about 1 km): plenty for sunrise/sunset, and no more precise than needed. */
export function roundedLocation(config: Record<string, unknown>): SiteLocation | null {
  const { latitude, longitude } = config;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 };
}

class Cached<T> {
  private value: { data: T; at: number } | null = null;
  private inflight: Promise<T> | null = null;

  constructor(
    private readonly ttlMs: number,
    private readonly load: () => Promise<T>,
  ) {}

  get(): Promise<T> {
    if (this.value && Date.now() - this.value.at < this.ttlMs) return Promise.resolve(this.value.data);
    this.inflight ??= Promise.resolve()
      .then(this.load)
      .then((data) => {
        this.value = { data, at: Date.now() };
        return data;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  clear(): void {
    this.value = null;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function toEntityEntry(raw: Record<string, unknown>): EntityRegistryEntry {
  const category = raw.entity_category;
  return {
    entity_id: String(raw.entity_id),
    device_id: str(raw.device_id),
    area_id: str(raw.area_id),
    platform: String(raw.platform ?? ''),
    disabled_by: str(raw.disabled_by),
    hidden_by: str(raw.hidden_by),
    entity_category: category === 'config' || category === 'diagnostic' ? category : null,
    name: str(raw.name),
    original_name: str(raw.original_name),
    // What an integration's sensors are, whatever language their names are in (see mapping/discovery.ts).
    translation_key: str(raw.translation_key),
    ...(typeof raw.unique_id === 'string' ? { unique_id: raw.unique_id } : {}),
  };
}

function toDeviceEntry(raw: Record<string, unknown>): DeviceRegistryEntry {
  return {
    id: String(raw.id),
    name: str(raw.name),
    name_by_user: str(raw.name_by_user),
    manufacturer: str(raw.manufacturer),
    model: str(raw.model),
    area_id: str(raw.area_id),
    via_device_id: str(raw.via_device_id),
  };
}

function toArea(raw: Record<string, unknown>): AreaEntry {
  return { area_id: String(raw.area_id), name: String(raw.name ?? raw.area_id), floor_id: str(raw.floor_id) };
}

function toFloor(raw: Record<string, unknown>): FloorEntry {
  return { floor_id: String(raw.floor_id), name: String(raw.name ?? raw.floor_id), level: typeof raw.level === 'number' ? raw.level : null };
}

/** Segment ids must be numeric for the contract; non-numeric ids are skipped. */
function toSegments(entries: Iterable<[unknown, unknown]>): VacuumSegment[] {
  const segments: VacuumSegment[] = [];
  for (const [id, name] of entries) {
    const numeric = typeof id === 'number' ? id : Number(id);
    if (Number.isInteger(numeric) && typeof name === 'string') segments.push({ id: numeric, name });
  }
  return segments;
}

export interface LiveProviderOptions {
  ha: HaConnectionConfig | null;
  logger?: Logger;
  client?: Partial<HaClientOptions>;
}

export class LiveProvider extends EventEmitter<ProviderEvents> implements HomeProvider {
  readonly mode = 'live' as const;
  private readonly client: HaClient | null;
  private readonly logger: Logger;
  private readonly unconfiguredSince = new Date().toISOString();
  private readonly registryCache = new Cached<Registries>(REGISTRY_TTL_MS, () => this.loadRegistries());
  private readonly serviceCache = new Cached<ServiceCatalog>(SERVICES_TTL_MS, () =>
    this.requireClient().sendCommand<ServiceCatalog>({ type: 'get_services' }),
  );
  private readonly configCache = new Cached<Record<string, unknown>>(LOCATION_TTL_MS, () =>
    this.requireClient().sendCommand<Record<string, unknown>>({ type: 'get_config' }),
  );

  constructor(private readonly options: LiveProviderOptions) {
    super();
    this.logger = options.logger ?? silentLogger;
    this.client = options.ha
      ? new HaClient({ url: options.ha.wsUrl, token: options.ha.token, logger: this.logger, ...options.client })
      : null;
    this.client?.on('state', (entityId, entity) => this.emit('state', entityId, entity));
    this.client?.on('status', (status) => {
      if (status.ha === 'connected') {
        // Entities/services may have changed while we were disconnected.
        this.registryCache.clear();
        this.serviceCache.clear();
        this.configCache.clear();
      }
      this.emit('status', this.withMode(status));
    });
  }

  async start(): Promise<void> {
    if (!this.client) {
      this.logger.warn({}, 'Live mode without HA_URL/HA_TOKEN or SUPERVISOR_TOKEN: Home Assistant is unconfigured');
      return;
    }
    this.client.start();
  }

  async stop(): Promise<void> {
    this.client?.stop();
  }

  status(): BackendStatus {
    if (!this.client) {
      return {
        mode: 'live',
        ha: 'unconfigured',
        since: this.unconfiguredSince,
        message: 'Home Assistant is not set up yet (HA_URL and HA_TOKEN are missing).',
      };
    }
    return this.withMode(this.client.status());
  }

  states(): ReadonlyMap<string, HassEntity> {
    return this.client?.states() ?? new Map();
  }

  async callService(
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
    target?: Record<string, unknown>,
    returnResponse = false,
  ): Promise<unknown> {
    return this.requireClient().callService(domain, service, data, target, returnResponse);
  }

  registries(): Promise<Registries> {
    return this.registryCache.get();
  }

  services(): Promise<ServiceCatalog> {
    return this.serviceCache.get();
  }

  async location(): Promise<SiteLocation | null> {
    return roundedLocation(await this.configCache.get());
  }

  async timeZone(): Promise<string | null> {
    const zone = (await this.configCache.get()).time_zone;
    return typeof zone === 'string' && zone ? zone : null;
  }

  async browseMedia(entityId: string, mediaContentType?: string, mediaContentId?: string): Promise<BrowseNode> {
    return this.requireClient().sendCommand<BrowseNode>({
      type: 'media_player/browse_media',
      entity_id: entityId,
      ...(mediaContentType !== undefined ? { media_content_type: mediaContentType } : {}),
      ...(mediaContentId !== undefined ? { media_content_id: mediaContentId } : {}),
    });
  }

  watchTodo(entityId: string, onItems: (items: unknown[] | null) => void): () => void {
    if (!this.client) return () => undefined;
    return this.client.subscribe(
      { type: 'todo/item/subscribe', entity_id: entityId },
      (event) => {
        const items = (event as { items?: unknown } | null)?.items;
        onItems(Array.isArray(items) ? items : null);
      },
      () => onItems(null),
    );
  }

  async vacuumSegments(entityId: string): Promise<VacuumSegment[]> {
    const client = this.requireClient();
    try {
      const result = await client.sendCommand<unknown>({ type: 'vacuum/get_segments', entity_id: entityId });
      const list = Array.isArray(result) ? result : ((result as { segments?: unknown })?.segments ?? []);
      if (Array.isArray(list)) {
        return toSegments(list.map((s: { id?: unknown; name?: unknown }) => [s?.id, s?.name] as [unknown, unknown]));
      }
    } catch (error) {
      // Older HA versions answer unknown_command; fall back to the Roborock service.
      if (!(error instanceof ServiceError) || error.code !== 'ha_error') throw error;
    }

    const services = await this.services();
    if (!services.roborock || !('get_maps' in services.roborock)) return [];
    const response = (await client.callService('roborock', 'get_maps', {}, { entity_id: entityId }, true)) as
      | Record<string, { maps?: { name?: string; rooms?: Record<string, string> }[] }>
      | undefined;
    const maps = response?.[entityId]?.maps ?? [];
    const map = this.currentMap(entityId, maps) ?? maps[0];
    return toSegments(Object.entries(map?.rooms ?? {}));
  }

  /** Roborock exposes the active map as `select.<vacuum>_selected_map`. */
  private currentMap<T extends { name?: string }>(entityId: string, maps: T[]): T | undefined {
    const objectId = entityId.split('.', 2)[1];
    const selected = this.states().get(`select.${objectId}_selected_map`)?.state;
    return selected ? maps.find((m) => m.name === selected) : undefined;
  }

  async fetchImage(path: string): Promise<ImageData> {
    const ha = this.options.ha;
    if (!ha) throw new ServiceError('not_connected', MESSAGES.notConnected);
    if (!isRelativeHaPath(path)) throw new ImageFetchError('Invalid image path', 404);
    // Concatenate rather than resolve: the add-on base has a path (/core) that must be kept.
    const url = new URL(`${ha.httpBase}${path}`);
    if (url.origin !== new URL(ha.httpBase).origin) throw new ImageFetchError('Invalid image path', 404);
    return fetchImageUrl(url.toString(), {
      headers: { authorization: `Bearer ${ha.token}` },
      followRedirects: false,
    });
  }

  async automationDescription(entityId: string): Promise<string> {
    const result = await this.requireClient().sendCommand<{ config?: { description?: unknown } }>({ type: 'automation/config', entity_id: entityId });
    const description = result?.config?.description;
    return typeof description === 'string' ? description.trim() : '';
  }

  async energySetup(): Promise<EnergySetup | null> {
    const client = this.requireClient();
    try {
      const prefs = await client.sendCommand<Record<string, unknown> | null>({ type: 'energy/get_prefs' });
      if (!prefs) return null;
      const [info, config] = await Promise.all([client.sendCommand<{ cost_sensors?: Record<string, unknown> }>({ type: 'energy/info' }), this.configCache.get()]);
      return { prefs, costSensors: info?.cost_sensors ?? {}, currency: str(config.currency) };
    } catch (error) {
      // Never set up, or Home Assistant runs without its energy integration.
      if (error instanceof ServiceError && (error.haCode === 'not_found' || error.haCode === 'unknown_command')) return null;
      throw error;
    }
  }

  async statistics(ids: string[], step: 'hour' | 'day' | 'month', from: Date, to: Date): Promise<Record<string, StatisticRow[]>> {
    if (!ids.length) return {};
    return this.requireClient().sendCommand<Record<string, StatisticRow[]>>({
      type: 'recorder/statistics_during_period',
      start_time: from.toISOString(),
      end_time: to.toISOString(),
      statistic_ids: ids,
      period: step,
      units: { energy: 'kWh', volume: 'm³' },
      types: ['change'],
    });
  }

  async statisticInfo(ids: string[]): Promise<Record<string, StatisticInfo>> {
    if (!ids.length) return {};
    const list = await this.requireClient().sendCommand<Record<string, unknown>[]>({ type: 'recorder/get_statistics_metadata', statistic_ids: ids });
    return Object.fromEntries(list.map((m) => [String(m.statistic_id), { name: str(m.name), unitClass: str(m.unit_class) }]));
  }

  reconnect(): void {
    this.client?.reconnect();
  }

  private requireClient(): HaClient {
    if (!this.client) throw new ServiceError('not_connected', MESSAGES.notConnected);
    return this.client;
  }

  private withMode(status: HaStatus): BackendStatus {
    return { mode: 'live', ...status };
  }

  private async loadRegistries(): Promise<Registries> {
    const client = this.requireClient();
    const [entities, devices, areas, floors] = await Promise.all([
      client.sendCommand<Record<string, unknown>[]>({ type: 'config/entity_registry/list' }),
      client.sendCommand<Record<string, unknown>[]>({ type: 'config/device_registry/list' }),
      client.sendCommand<Record<string, unknown>[]>({ type: 'config/area_registry/list' }),
      // Only refines room suggestions, and older versions don't have it.
      client.sendCommand<Record<string, unknown>[]>({ type: 'config/floor_registry/list' }).catch(() => []),
    ]);
    return {
      entities: entities.map(toEntityEntry),
      devices: devices.map(toDeviceEntry),
      areas: areas.map(toArea),
      floors: floors.map(toFloor),
    };
  }
}
