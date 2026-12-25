/**
 * Application core: owns the approval mapping and everything derived from it
 * (allowlist, capabilities, device info) and is the only path from the app to
 * the provider. Transport (REST/WebSocket) lives in routes/ and relay/.
 */
import { EventEmitter } from 'node:events';
import { z } from 'zod';
import {
  DEMO_PLAN,
  emptyMapping,
  emptyPlan,
  findFloor,
  planRooms,
  roomIds,
  type HomePlan,
  mediaCaps,
  type AutomationInfo,
  type BackendCapabilities,
  type BackendStatus,
  type Command,
  type CommandError,
  type DeviceInfo,
  type DiscoveryResult,
  type EntityRole,
  type HassEntity,
  type MappedEntity,
  type Mapping,
  type RobotPose,
  type SiteLocation,
  type Snapshot,
  type TodoItem,
  type VacuumMapCalibration,
  type VacuumMapStatus,
  type VacuumRoomOptions,
} from '@thuis/shared';
import { toServiceCall, type ServiceCall } from './commands/execute';
import { validateCommand, type CommandContext } from './commands/validate';
import { MESSAGES, ServiceError, toCommandError } from './errors';
import type { Logger } from './logger';
import { computeCapabilities, mappedVacuumId, vacuumRoomMethod } from './mapping/capabilities';
import { discover, suggestVacuumRooms } from './mapping/discovery';
import { entityIdSchema, parseMapping } from './mapping/schema';
import type { MappingStore } from './mapping/store';
import { parsePlan } from './plan/schema';
import { PlanStore } from './plan/store';
import { FavoritesCache } from './media/favorites';
import { MediaLibrary } from './media/library';
import { SpeakerQueues } from './media/queue';
import type { SpotifySearch } from './media/spotifySearch';
import { fetchImageUrl, ImageFetchError, isAbsoluteHttpUrl, isRelativeHaPath } from './media/images';
import type { HomeProvider, ImageData, Registries, ServiceCatalog } from './providers/types';
import { sanitizeEntity } from './relay/sanitize';
import { TodoLists } from './todo/lists';
import { VacuumMapStore } from './vacuum/store';
import { RobotTracker } from './vacuum/tracker';
import { SERVER_VERSION } from './version';

/** The demo's robot drives on the plan by itself; there is no map to align. */
const DEMO_ROBOT = 'In the demo the robot is already on the floor plan';

const NO_CAPABILITIES: BackendCapabilities = {
  vacuumRooms: 'none',
  vacuumPositionService: false,
  mediaFavorites: false,
  mediaQueue: false,
  energy: 'unconfigured',
};

const requestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('media_favorites'), entityId: entityIdSchema }),
  z.strictObject({
    kind: z.literal('media_library'),
    entityId: entityIdSchema,
    node: z.strictObject({ type: z.string().min(1).max(100), id: z.string().min(1).max(2000) }).optional(),
  }),
  z.strictObject({ kind: z.literal('media_search'), entityId: entityIdSchema, query: z.string().trim().min(1).max(100) }),
  z.strictObject({ kind: z.literal('media_queue'), entityId: entityIdSchema }),
  z.strictObject({ kind: z.literal('vacuum_rooms'), entityId: entityIdSchema }),
  z.strictObject({ kind: z.literal('automation_info'), entityId: entityIdSchema }),
]);

export type CommandOutcome = { ok: true } | { ok: false; error: CommandError };

export type PlanUpdate = { ok: true; plan: HomePlan } | { ok: false; status: 400; error: string; details?: string[] };

export type MappingUpdate =
  | { ok: true; mapping: Mapping }
  | { ok: false; status: 400 | 503; error: string; details?: string[]; unknown?: string[] };

export interface HomeEvents {
  state: [entityId: string, entity: HassEntity | null];
  status: [status: BackendStatus];
  robot_pose: [pose: RobotPose | null];
  /** A mapped shopping list's items changed. */
  todo: [entityId: string, items: TodoItem[] | null];
  /** Mapping, capabilities or device info changed: clients need a fresh snapshot. */
  snapshot: [];
  /** The floor plan was saved. */
  plan: [plan: HomePlan];
}

export class HomeService extends EventEmitter<HomeEvents> {
  private mapping: Mapping = emptyMapping();
  private plan: HomePlan = emptyPlan();
  private allowlist = new Map<string, MappedEntity>();
  private capabilities: BackendCapabilities = NO_CAPABILITIES;
  private site: SiteLocation | null = null;
  private devices: Record<string, DeviceInfo> = {};
  private services: ServiceCatalog = {};
  private entityKeys: Record<string, string> = {};
  private readonly favorites: FavoritesCache;
  private readonly library: MediaLibrary;
  private readonly queues: SpeakerQueues;
  private readonly todo: TodoLists;
  /** Live: the robot's position from its own map. The demo provider makes up its own. */
  private readonly tracker: RobotTracker | null;

  constructor(
    readonly provider: HomeProvider,
    private readonly store: MappingStore,
    private readonly logger: Logger,
    vacuumMapStore: VacuumMapStore = new VacuumMapStore(null),
    spotifySearch: SpotifySearch | null = null,
    private readonly planStore: PlanStore = new PlanStore(null),
  ) {
    super();
    this.favorites = new FavoritesCache(provider);
    this.library = new MediaLibrary(provider, spotifySearch);
    this.queues = new SpeakerQueues(provider, logger, (entityId, contentId) => this.library.queueArtwork(entityId, contentId));
    this.todo = new TodoLists(provider, logger);
    this.todo.on('items', (entityId, items) => this.emit('todo', entityId, items));
    this.tracker = provider.robotPose
      ? null
      : new RobotTracker({
          store: vacuumMapStore,
          fetchImage: (source) => this.fetchPicture(source),
          logger,
          onPose: (pose) => this.emit('robot_pose', pose),
          plan: () => this.plan,
          vacuumRooms: () => (this.mapping.vacuumRooms ?? []).map((t) => t.room),
        });
  }

  get mode(): 'demo' | 'live' {
    return this.provider.mode;
  }

  async start(): Promise<void> {
    this.provider.on('state', (entityId, entity) => this.onState(entityId, entity));
    this.provider.on('status', (status) => this.onStatus(status));
    this.provider.on('robot_pose', (pose) => this.emit('robot_pose', pose));
    await this.provider.start();

    // The demo comes with its own house; a live home starts without a plan until one is drawn.
    this.plan = (await this.planStore.load()) ?? (this.mode === 'demo' ? DEMO_PLAN : emptyPlan());
    this.provider.usePlan?.(this.plan);
    const stored = await this.store.load();
    if (stored) {
      this.mapping = withoutUnknownRooms(stored, this.plan);
    } else if (this.mode === 'demo') {
      // The demo works out of the box; live mode waits for the user to approve entities.
      this.mapping = (await this.discovery()).suggestion;
    }
    this.rebuildAllowlist();
    await this.refreshMeta();
  }

  async stop(): Promise<void> {
    this.todo.stop();
    await this.provider.stop();
  }

  // --- read side ---------------------------------------------------------------

  status(): BackendStatus {
    return this.provider.status();
  }

  currentMapping(): Mapping {
    return this.mapping;
  }

  currentPlan(): HomePlan {
    return this.plan;
  }

  isMapped(entityId: string): boolean {
    return this.allowlist.has(entityId);
  }

  /** The current state of a mapped entity (null for anything not mapped). */
  currentState(entityId: string): HassEntity | null {
    return this.allowlist.has(entityId) ? (this.provider.states().get(entityId) ?? null) : null;
  }

  capabilitiesNow(): BackendCapabilities {
    return this.capabilities;
  }

  /** The mapping entry of an approved entity. */
  mappedEntity(entityId: string): MappedEntity | undefined {
    return this.allowlist.get(entityId);
  }

  robotPose(): RobotPose | null {
    return this.provider.robotPose ? this.provider.robotPose() : (this.tracker?.pose() ?? null);
  }

  /** Where the robot's map lies on the plan (Settings). */
  async vacuumMapStatus(): Promise<VacuumMapStatus> {
    if (!this.tracker) {
      return { calibration: null, suggestion: null, image: null, robot: null, problem: DEMO_ROBOT };
    }
    return this.tracker.status();
  }

  /** Stores a calibration set by hand; null goes back to placing the map automatically. */
  async setVacuumCalibration(calibration: VacuumMapCalibration | null): Promise<void> {
    if (!this.tracker) throw new ServiceError('unsupported', DEMO_ROBOT);
    if (calibration?.floorId && !findFloor(this.plan, calibration.floorId)) {
      throw new ServiceError('invalid_params', `Floor ${calibration.floorId} is not in the floor plan`);
    }
    await this.tracker.setCalibration(calibration);
  }

  /** Home location from Home Assistant, rounded to about 1 km (null until HA has reported it). */
  siteLocation(): SiteLocation | null {
    return this.site;
  }

  snapshot(): Snapshot {
    const states: Record<string, HassEntity> = {};
    const all = this.provider.states();
    for (const entityId of this.allowlist.keys()) {
      const entity = all.get(entityId);
      if (entity) states[entityId] = sanitizeEntity(entity);
    }
    return {
      status: this.status(),
      mapping: this.mapping,
      devices: this.devices,
      states,
      entityKeys: this.entityKeys,
      capabilities: this.capabilities,
      plan: this.plan,
      site: this.site,
      todo: this.todo.all(),
      serverTime: new Date().toISOString(),
      serverVersion: SERVER_VERSION,
    };
  }

  async discovery(): Promise<DiscoveryResult> {
    const [registries, services] = await Promise.all([this.provider.registries(), this.provider.services()]);
    const states = this.provider.states();
    const rooms = planRooms(this.plan);
    const { entities, suggested } = discover({ states, registries, rooms, floors: this.plan.floors });
    const suggestion: Mapping = { version: 1, entities: suggested, vacuumRooms: [], updatedAt: new Date(0).toISOString() };

    // Room cleaning options for the mapped vacuum, or the suggested one before anything is mapped.
    const vacuumId = mappedVacuumId(this.mapping) ?? mappedVacuumId(suggestion);
    const vacuumRooms = vacuumId
      ? await this.vacuumRoomOptions(vacuumId, registries, services)
      : { method: 'none' as const, areas: [], segments: [] };
    suggestion.vacuumRooms = suggestVacuumRooms(
      vacuumRooms.method,
      registries.areas,
      vacuumRooms.segments,
      rooms.filter((r) => r.kind === 'indoor'),
      registries.floors,
      this.plan.floors,
    );

    const haVersion = this.status().haVersion;
    return {
      mode: this.mode,
      generatedAt: new Date().toISOString(),
      ...(haVersion ? { haVersion } : {}),
      entities,
      suggestion,
      capabilities: computeCapabilities(this.mapping, states, services),
      vacuumRooms,
    };
  }

  /** Original (credentialed) picture location of an approved entity with the given role. */
  pictureSource(entityId: string, role: EntityRole): string | null {
    if (this.allowlist.get(entityId)?.role !== role) return null;
    const picture = this.provider.states().get(entityId)?.attributes.entity_picture;
    return typeof picture === 'string' && picture ? picture : null;
  }

  /** Thumbnail location for a favorite or library item previously listed for an approved player. */
  favoriteThumbnail(entityId: string, key: string): string | undefined {
    if (this.allowlist.get(entityId)?.role !== 'media_player') return undefined;
    return this.favorites.thumbnailSource(entityId, key) ?? this.library.thumbnailSource(key);
  }

  /** Loads a picture from Home Assistant (relative path) or from an absolute URL HA gave us. */
  fetchPicture(source: string): Promise<ImageData> {
    if (isRelativeHaPath(source)) return this.provider.fetchImage(source);
    if (isAbsoluteHttpUrl(source)) return fetchImageUrl(source);
    return Promise.reject(new ImageFetchError('No image', 404));
  }

  // --- write side ----------------------------------------------------------------

  async updateMapping(input: unknown): Promise<MappingUpdate> {
    const parsed = parseMapping(input);
    if (!parsed.ok) return { ok: false, status: 400, error: 'Invalid mapping', details: parsed.errors };
    const known = roomIds(this.plan);
    const strangers = [...parsed.mapping.entities.map((e) => e.room), ...(parsed.mapping.vacuumRooms ?? []).map((t) => t.room)].filter(
      (room): room is string => room !== null && !known.has(room),
    );
    if (strangers.length) {
      return { ok: false, status: 400, error: 'Invalid mapping', details: [...new Set(strangers)].map((room) => `room ${room} is not in the floor plan`) };
    }

    const states = this.provider.states();
    if (states.size === 0 && this.status().ha !== 'connected') {
      return { ok: false, status: 503, error: MESSAGES.notConnected };
    }
    // New entities must exist in Home Assistant. Ones that were already mapped and have since gone
    // (renamed, removed, or not reported yet) may stay, so they never block saving other changes;
    // the editor lists them so they can be removed.
    const before = new Set(this.mapping.entities.map((e) => e.entityId));
    const absent = parsed.mapping.entities.map((e) => e.entityId).filter((id) => !states.has(id));
    const unknown = absent.filter((id) => !before.has(id));
    if (unknown.length > 0) {
      return { ok: false, status: 400, error: 'Unknown entities in Home Assistant', unknown };
    }
    if (absent.length) this.logger.warn({ entities: absent }, 'Mapped entities not found in Home Assistant');

    this.mapping = await this.store.save(parsed.mapping);
    this.rebuildAllowlist();
    this.logger.info({ entities: this.mapping.entities.length }, 'Mapping updated');
    await this.refreshMeta(true);
    return { ok: true, mapping: this.mapping };
  }

  /**
   * Saves a new floor plan. Devices in rooms that are gone are kept, without a
   * room (and rooms the vacuum could clean are dropped), so the mapping always
   * matches the plan.
   */
  async updatePlan(input: unknown): Promise<PlanUpdate> {
    const parsed = parsePlan(input);
    if (!parsed.ok) return { ok: false, status: 400, error: 'Invalid floor plan', details: parsed.errors };
    this.plan = await this.planStore.save(parsed.plan);
    this.logger.info({ floors: this.plan.floors.length, rooms: roomIds(this.plan).size }, 'Floor plan updated');
    this.emit('plan', this.plan);
    this.provider.usePlan?.(this.plan);
    const cleaned = withoutUnknownRooms(this.mapping, this.plan);
    if (cleaned !== this.mapping) {
      this.mapping = await this.store.save(cleaned);
      this.rebuildAllowlist();
      this.logger.info({}, 'Removed rooms that are no longer in the plan from the mapping');
      await this.refreshMeta(true);
    }
    // After the mapping: the robot's floor follows the vacuum's rooms.
    this.tracker?.planChanged().catch((error: unknown) => this.logger.warn({ err: (error as Error).message }, 'Could not place the robot on the new plan'));
    return { ok: true, plan: this.plan };
  }

  async runCommand(raw: unknown): Promise<CommandOutcome> {
    const validation = await validateCommand(raw, this.commandContext());
    if (!validation.ok) {
      this.logger.debug({ error: validation.error }, 'Command rejected');
      return validation;
    }
    return this.execute(validation.command);
  }

  async handleRequest(raw: unknown): Promise<unknown> {
    const parsed = requestSchema.safeParse(raw);
    if (!parsed.success) throw new ServiceError('bad_request', 'Invalid request');
    const request = parsed.data;
    const { entityId } = request;
    if (request.kind === 'media_favorites' || request.kind === 'media_library' || request.kind === 'media_search') {
      const entity = this.requireMapped(entityId, 'media_player');
      const caps = mediaCaps(entity);
      if (request.kind !== 'media_favorites') {
        if (!caps.browse || !caps.playMedia) throw new ServiceError('unsupported', 'This speaker cannot choose music');
        if (request.kind === 'media_search') return this.library.search(entityId, request.query);
        return this.library.page(entityId, request.node);
      }
      if (!caps.browse || !caps.playMedia) throw new ServiceError('unsupported', 'This speaker has no favorites');
      return this.favorites.get(entityId);
    }
    if (request.kind === 'media_queue') {
      const entity = this.requireMapped(entityId, 'media_player');
      if (!this.capabilities.mediaQueue || !mediaCaps(entity).enqueue) throw new ServiceError('unsupported', 'This speaker has no queue');
      return this.queues.list(entityId, entity);
    }
    if (request.kind === 'automation_info') {
      this.requireMapped(entityId, 'automation');
      return { description: await this.provider.automationDescription(entityId) } satisfies AutomationInfo;
    }
    this.requireMapped(entityId, 'vacuum');
    const [registries, services] = await Promise.all([this.provider.registries(), this.provider.services()]);
    return this.vacuumRoomOptions(entityId, registries, services);
  }

  // --- internals ------------------------------------------------------------------

  private async execute(command: Command): Promise<CommandOutcome> {
    try {
      await this.perform(command);
      this.logger.info({ action: command.action, entityIds: command.entityIds }, 'Command executed');
      return { ok: true };
    } catch (error) {
      const commandError = toCommandError(error);
      this.logger.warn({ action: command.action, entityIds: command.entityIds, error: commandError }, 'Command failed');
      return { ok: false, error: commandError };
    }
  }

  /** Carries out a validated command. What changes a speaker's queue goes through `queues`, in turn. */
  private async perform(command: Command): Promise<void> {
    const ctx = { vacuumRooms: this.mapping.vacuumRooms ?? [], capabilities: this.capabilities };
    const [entityId] = command.entityIds as [string];
    if (command.action === 'media_player.play_tracks') {
      const [first, ...rest] = command.data.media_content_ids.map((id, i): ServiceCall => {
        const item = this.library.playableItem(id);
        if (!item) throw new ServiceError('not_allowed', 'One of these tracks is not available');
        const data = { media_content_id: item.id, media_content_type: item.type, ...(i > 0 ? { enqueue: 'add' as const } : {}) };
        return toServiceCall({ action: 'media_player.play_media', entityIds: [entityId], data }, ctx);
      });
      return this.queues.playTracks(entityId, first!, rest);
    }
    const call = toServiceCall(command, ctx);
    switch (command.action) {
      case 'sonos.play_queue':
      case 'sonos.remove_from_queue':
        return this.queues.atPosition(entityId, call, command.data.queue_position, command.data.key);
      case 'media_player.play_media': {
        const { enqueue } = command.data;
        return this.queues.change(entityId, call, enqueue === 'add' ? 'append' : enqueue === 'next' ? 'in_place' : 'replace');
      }
      case 'media_player.play_favorite':
        return this.queues.change(entityId, call, 'replace');
      // What a speaker that changes groups still had to add would end up in another group's queue.
      // The speaker others join keeps its queue (it plays for the whole group).
      case 'media_player.join':
        for (const id of command.data.group_members) this.queues.stop(id);
        break;
      case 'media_player.unjoin':
        this.queues.stop(entityId);
        break;
    }
    await this.provider.callService(call.domain, call.service, call.data, call.target);
  }

  private commandContext(): CommandContext {
    return {
      status: this.status(),
      states: this.provider.states(),
      allowlist: this.allowlist,
      capabilities: this.capabilities,
      vacuumRooms: this.mapping.vacuumRooms ?? [],
      favorites: (entityId) => this.favorites.get(entityId),
      libraryItem: (contentId) => this.library.playableItem(contentId),
      todoItems: (entityId) => this.todo.items(entityId),
    };
  }

  private requireMapped(entityId: string, role: EntityRole): HassEntity {
    if (this.allowlist.get(entityId)?.role !== role) throw new ServiceError('not_allowed', `${entityId} is not approved`);
    const entity = this.provider.states().get(entityId);
    if (!entity) throw new ServiceError('unknown_entity', `${entityId} does not exist in Home Assistant`);
    return entity;
  }

  private async vacuumRoomOptions(
    entityId: string,
    registries: Registries,
    services: ServiceCatalog,
  ): Promise<VacuumRoomOptions> {
    const method = vacuumRoomMethod(this.provider.states().get(entityId), services);
    if (method === 'none') return { method, areas: [], segments: [] };
    const segments = await this.provider.vacuumSegments(entityId).catch((error: unknown) => {
      this.logger.warn({ err: (error as Error).message }, 'Could not load vacuum segments');
      return [];
    });
    return {
      method,
      areas: registries.areas.map((a) => ({ id: a.area_id, name: a.name })),
      segments,
    };
  }

  private rebuildAllowlist(): void {
    this.allowlist = new Map(this.mapping.entities.map((e) => [e.entityId, e]));
    this.todo.follow(this.mapping.entities.filter((e) => e.role === 'shopping_list').map((e) => e.entityId));
    this.updateTracker();
  }

  private updateTracker(): void {
    if (!this.tracker) return;
    const states = this.provider.states();
    const vacuum = this.mapping.entities.find((e) => e.role === 'vacuum');
    const map = this.mapping.entities.find((e) => e.role === 'map');
    this.tracker.update(vacuum && states.get(vacuum.entityId), map && states.get(map.entityId));
  }

  /**
   * Reloads services and device info and recomputes capabilities. Emits
   * 'snapshot' when something clients see changed (or when forced).
   */
  private async refreshMeta(force = false): Promise<void> {
    let registries: Registries | null = null;
    let site = this.site;
    if (this.status().ha === 'connected') {
      try {
        [registries, this.services] = await Promise.all([this.provider.registries(), this.provider.services()]);
      } catch (error) {
        this.logger.warn({ err: (error as Error).message }, 'Could not load registries/services');
      }
      try {
        site = (await this.provider.location?.()) ?? null;
      } catch (error) {
        this.logger.warn({ err: (error as Error).message }, 'Could not load the Home Assistant location');
      }
    }
    const devices = registries ? this.mappedDevices(registries) : this.devices;
    const entityKeys = registries ? this.mappedKeys(registries) : this.entityKeys;
    const capabilities = computeCapabilities(this.mapping, this.provider.states(), this.services);
    const changed =
      JSON.stringify(devices) !== JSON.stringify(this.devices) ||
      JSON.stringify(entityKeys) !== JSON.stringify(this.entityKeys) ||
      JSON.stringify(capabilities) !== JSON.stringify(this.capabilities) ||
      JSON.stringify(site) !== JSON.stringify(this.site);
    this.devices = devices;
    this.entityKeys = entityKeys;
    this.capabilities = capabilities;
    this.site = site;
    if (changed || force) this.emit('snapshot');
  }

  /** Translation keys of mapped entities: what kind of sensor each is, whatever language HA speaks. */
  private mappedKeys(registries: Registries): Record<string, string> {
    const keys: Record<string, string> = {};
    for (const entry of registries.entities) {
      if (entry.translation_key && this.allowlist.has(entry.entity_id)) keys[entry.entity_id] = entry.translation_key;
    }
    return keys;
  }

  private mappedDevices(registries: Registries): Record<string, DeviceInfo> {
    const wanted = new Set(this.mapping.entities.flatMap((e) => (e.deviceId ? [e.deviceId] : [])));
    const devices: Record<string, DeviceInfo> = {};
    for (const device of registries.devices) {
      if (!wanted.has(device.id)) continue;
      devices[device.id] = {
        id: device.id,
        name: device.name_by_user ?? device.name ?? device.id,
        ...(device.manufacturer ? { manufacturer: device.manufacturer } : {}),
        ...(device.model ? { model: device.model } : {}),
      };
    }
    return devices;
  }

  private onStatus(status: BackendStatus): void {
    this.emit('status', status);
    if (status.ha === 'connected') {
      this.favorites.clear();
      void this.refreshMeta();
    }
  }

  private onState(entityId: string, entity: HassEntity | null): void {
    this.emit('state', entityId, entity);
    // Feature changes (e.g. a speaker coming back online) can change capabilities.
    const role = this.allowlist.get(entityId)?.role;
    if (role === 'vacuum' || role === 'map') this.updateTracker();
    if (role === 'shopping_list' && entity) this.todo.retry(entityId);
    if (role === 'vacuum' || role === 'media_player') {
      const capabilities = computeCapabilities(this.mapping, this.provider.states(), this.services);
      if (JSON.stringify(capabilities) !== JSON.stringify(this.capabilities)) {
        this.capabilities = capabilities;
        this.emit('snapshot');
      }
    }
  }
}

/** The mapping without rooms the plan no longer has (the same object when nothing changes). */
export function withoutUnknownRooms(mapping: Mapping, plan: HomePlan): Mapping {
  const known = roomIds(plan);
  const strayEntity = mapping.entities.some((e) => e.room !== null && !known.has(e.room));
  const strayTarget = (mapping.vacuumRooms ?? []).some((t) => !known.has(t.room));
  if (!strayEntity && !strayTarget) return mapping;
  return {
    ...mapping,
    entities: mapping.entities.map((e) => (e.room !== null && !known.has(e.room) ? { ...e, room: null } : e)),
    vacuumRooms: (mapping.vacuumRooms ?? []).filter((t) => known.has(t.room)),
  };
}
