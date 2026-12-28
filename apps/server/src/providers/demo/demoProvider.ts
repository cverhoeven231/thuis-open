/**
 * Demo provider: a self-contained simulation of a family house's Home
 * Assistant, so the app can be tried (and tested) without real devices.
 * It behaves like the live provider, including delays and failures.
 */
import { EventEmitter } from 'node:events';
import type { BackendStatus, HassEntity, HomePlan, RobotPose, SiteLocation } from '@thuis/shared';
import { MESSAGES, ServiceError } from '../../errors';
import { silentLogger, type Logger } from '../../logger';
import { ImageFetchError } from '../../media/images';
import type {
  BrowseNode,
  EnergySetup,
  HomeProvider,
  ImageData,
  ProviderEvents,
  Registries,
  ServiceCatalog,
  StatisticInfo,
  StatisticRow,
  VacuumSegment,
} from '../types';
import { DemoClimate } from './climate';
import { DemoLights, type TurnOnData } from './lights';
import { DemoMedia, type Enqueue } from './media';
import { DEMO_AREAS, DEMO_DEVICES, DEMO_ENTITY_REGISTRY, DEMO_HA_VERSION, DEMO_SERVICES } from './registry';
import { artworkSvg } from './svg';
import { DemoVacuum, MAP_ENTITY_ID } from './vacuum';
import { DemoCalendar } from './calendar';
import { DemoTodo } from './todo';
import { DEMO_ENERGY, demoStatisticInfo, demoStatistics } from './energy';
import { DemoSolar } from './solar';
import { addDemoPerson } from './presence';
import { DemoTrains } from './trains';
import { DemoAutomations } from './automations';
import { DemoWeather, WEATHER_ENTITY_ID } from './weather';
import { DemoWorld } from './world';

export type DemoFault = 'none' | 'disconnect' | 'command_failures';

export interface DemoProviderOptions {
  logger?: Logger;
  /** How long a command takes to take effect, like a real device round trip. */
  commandDelayMs?: [min: number, max: number];
  /** Simulation interval; 0 disables the timer (tests drive tick() themselves). */
  tickMs?: number;
  random?: () => number;
}

/** Realistic failure messages for the 'command_failures' fault. */
const FAILURES: Record<string, string> = {
  light: 'Hue Bridge is not responding (simulated failure)',
  scene: 'Hue Bridge is not responding (simulated failure)',
  climate: 'Zigbee device is not responding (simulated failure)',
  media_player: 'Sonos speaker is not responding (simulated failure)',
  vacuum: 'Roborock cloud is unreachable (simulated failure)',
  roborock: 'Roborock cloud is unreachable (simulated failure)',
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function targetIds(target: Record<string, unknown> | undefined): string[] {
  const value = target?.entity_id;
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export class DemoProvider extends EventEmitter<ProviderEvents> implements HomeProvider {
  readonly mode = 'demo' as const;
  private readonly world: DemoWorld;
  private readonly lights: DemoLights;
  private readonly climate: DemoClimate;
  private readonly media: DemoMedia;
  private readonly vacuum: DemoVacuum;
  private readonly weather: DemoWeather;
  private readonly trains: DemoTrains;
  private readonly solar: DemoSolar;
  private readonly calendar: DemoCalendar;
  private readonly todo: DemoTodo;
  private readonly automations: DemoAutomations;
  private readonly logger: Logger;
  private readonly delay: [number, number];
  private readonly tickMs: number;
  private fault: DemoFault = 'none';
  private currentStatus: BackendStatus;
  private timer: NodeJS.Timeout | null = null;
  private lastTick = Date.now();

  constructor(options: DemoProviderOptions = {}) {
    super();
    this.logger = options.logger ?? silentLogger;
    this.delay = options.commandDelayMs ?? [250, 900];
    this.tickMs = options.tickMs ?? 1000;
    this.world = new DemoWorld((entityId, entity) => this.emit('state', entityId, entity), options.random);
    this.lights = new DemoLights(this.world);
    this.climate = new DemoClimate(this.world);
    this.media = new DemoMedia(this.world);
    this.weather = new DemoWeather(this.world);
    this.trains = new DemoTrains(this.world);
    this.solar = new DemoSolar(this.world);
    this.calendar = new DemoCalendar(this.world);
    addDemoPerson(this.world);
    this.todo = new DemoTodo(this.world);
    this.automations = new DemoAutomations(this.world);
    this.vacuum = new DemoVacuum(this.world, (pose) => {
      if (this.fault !== 'disconnect') this.emit('robot_pose', pose);
    });
    this.currentStatus = this.makeStatus('connected');
  }

  async start(): Promise<void> {
    if (this.tickMs <= 0 || this.timer) return;
    this.lastTick = Date.now();
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.logger.info({}, 'Demo simulation started');
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Advances the simulation; called by the timer (or directly in tests). */
  tick(dtSeconds?: number): void {
    const now = Date.now();
    // Cap catch-up after the event loop was blocked (or the laptop slept).
    const dt = Math.min(5, dtSeconds ?? (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.climate.tick(dt);
    this.media.tick();
    this.vacuum.tick(dt);
    this.weather.tick();
    this.trains.tick();
    this.solar.tick();
  }

  setFault(fault: DemoFault): void {
    const previous = this.fault;
    this.fault = fault;
    this.logger.info({ fault }, 'Demo fault set');
    // While "disconnected" the app keeps the last known states; changes are announced on reconnect.
    this.world.hold(fault === 'disconnect');
    if (fault === 'disconnect' && previous !== 'disconnect') {
      this.setStatus(this.makeStatus('disconnected', 'Simulated connection failure (demo)'));
    } else if (fault !== 'disconnect' && previous === 'disconnect') {
      this.setStatus(this.makeStatus('connected'));
      this.emit('robot_pose', this.vacuum.pose());
    }
  }

  status(): BackendStatus {
    return this.currentStatus;
  }

  states(): ReadonlyMap<string, HassEntity> {
    return this.world.states;
  }

  robotPose(): RobotPose | null {
    return this.vacuum.pose();
  }

  /** The robot drives on the home's plan, whichever it is (the demo house until it is redrawn). */
  usePlan(plan: HomePlan): void {
    this.vacuum.setPlan(plan);
  }

  async callService(
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
    target?: Record<string, unknown>,
    returnResponse = false,
  ): Promise<unknown> {
    this.assertConnected();
    if (!DEMO_SERVICES[domain]?.[service]) throw new ServiceError('ha_error', `Action ${domain}.${service} not found`);
    await sleep(this.world.between(this.delay[0], this.delay[1]));
    // A fault may have started while the "device" was busy.
    this.assertConnected();
    if (this.fault === 'command_failures') {
      throw new ServiceError('ha_error', FAILURES[domain] ?? 'Home Assistant error (simulated failure)');
    }
    const response = this.dispatch(domain, service, targetIds(target), data);
    return returnResponse ? response : { context: { id: `demo-${Date.now()}` } };
  }

  async registries(): Promise<Registries> {
    this.assertConnected();
    return { entities: [...DEMO_ENTITY_REGISTRY], devices: [...DEMO_DEVICES], areas: [...DEMO_AREAS] };
  }

  async services(): Promise<ServiceCatalog> {
    this.assertConnected();
    return DEMO_SERVICES;
  }

  /** Amsterdam, so the demo's automatic theme follows a real sunrise and sunset (and the rain radar covers it). */
  async location(): Promise<SiteLocation | null> {
    return { latitude: 52.37, longitude: 4.9 };
  }

  async browseMedia(entityId: string, mediaContentType?: string, mediaContentId?: string): Promise<BrowseNode> {
    this.assertConnected();
    if (!this.media.has(entityId)) throw new ServiceError('ha_error', `${entityId} does not support browsing`);
    return this.media.browse(entityId, mediaContentType, mediaContentId);
  }

  watchTodo(entityId: string, onItems: (items: unknown[] | null) => void): () => void {
    if (!this.todo.has(entityId)) {
      queueMicrotask(() => onItems(null));
      return () => undefined;
    }
    return this.todo.watch(onItems);
  }

  async vacuumSegments(entityId: string): Promise<VacuumSegment[]> {
    this.assertConnected();
    return this.vacuum.has(entityId) ? this.vacuum.segments() : [];
  }

  /** Serves the generated images behind the demo's entity_picture paths. */
  async fetchImage(path: string): Promise<ImageData> {
    const url = new URL(path, 'http://demo.invalid');
    let svg: string | null = null;
    if (url.pathname.startsWith('/api/media_player_proxy/')) svg = artworkSvg(url.searchParams.get('cache') ?? url.pathname);
    else if (url.pathname.startsWith('/demo/artwork/')) svg = artworkSvg(url.pathname.slice('/demo/artwork/'.length));
    else if (url.pathname === `/api/image_proxy/${MAP_ENTITY_ID}`) svg = this.vacuum.mapSvg();
    if (!svg) throw new ImageFetchError('Image not found', 404);
    return { contentType: 'image/svg+xml', body: Buffer.from(svg) };
  }

  async automationDescription(entityId: string): Promise<string> {
    this.assertConnected();
    return this.automations.description(entityId);
  }

  async energySetup(): Promise<EnergySetup | null> {
    this.assertConnected();
    return DEMO_ENERGY;
  }

  async statistics(ids: string[], step: 'hour' | 'day' | 'month', from: Date, to: Date): Promise<Record<string, StatisticRow[]>> {
    this.assertConnected();
    return demoStatistics(ids, step, from, to);
  }

  async statisticInfo(ids: string[]): Promise<Record<string, StatisticInfo>> {
    this.assertConnected();
    return demoStatisticInfo(ids);
  }

  /** The simulated connection only recovers when the fault is cleared. */
  reconnect(): void {}

  // --- internals ----------------------------------------------------------------------

  private assertConnected(): void {
    if (this.fault === 'disconnect') throw new ServiceError('not_connected', MESSAGES.notConnected);
  }

  private makeStatus(ha: 'connected' | 'disconnected', message?: string): BackendStatus {
    return {
      mode: 'demo',
      ha,
      since: new Date().toISOString(),
      haVersion: DEMO_HA_VERSION,
      ...(message ? { message } : {}),
    };
  }

  private setStatus(status: BackendStatus): void {
    this.currentStatus = status;
    this.emit('status', status);
  }

  private dispatch(domain: string, service: string, entityIds: string[], data: Record<string, unknown>): unknown {
    const owned = (has: (id: string) => boolean) => {
      const foreign = entityIds.filter((id) => !has(id));
      if (foreign.length || entityIds.length === 0) {
        throw new ServiceError('ha_error', `Entity not found: ${foreign.join(', ') || '(none)'}`);
      }
      return entityIds;
    };

    switch (domain) {
      case 'light': {
        const ids = owned((id) => this.lights.has(id));
        if (service === 'turn_on') this.lights.turnOn(ids, data as TurnOnData);
        else if (service === 'turn_off') this.lights.turnOff(ids);
        else {
          for (const id of ids) {
            if (this.world.get(id)?.state === 'on') this.lights.turnOff([id]);
            else this.lights.turnOn([id], {});
          }
        }
        return null;
      }
      case 'climate':
        for (const id of owned((i) => this.climate.has(i))) this.climateService(id, service, data);
        return null;
      case 'media_player':
        this.mediaService(owned((id) => this.media.has(id)), service, data);
        return null;
      case 'sonos':
        return this.queueService(owned((id) => this.media.has(id)), service, data);
      case 'vacuum':
        owned((id) => this.vacuum.has(id));
        this.vacuum.handle(service, data);
        return null;
      case 'select':
        for (const id of owned((i) => this.vacuum.hasSetting(i))) {
          if (service !== 'select_option') throw new ServiceError('ha_error', `Action select.${service} not found`);
          this.vacuum.selectOption(id, String(data.option));
        }
        return null;
      case 'scene':
        for (const id of owned((i) => i.startsWith('scene.'))) {
          if (!this.lights.activateScene(id)) throw new ServiceError('ha_error', `Scene not found: ${id}`);
        }
        return null;
      case 'weather':
        return this.weather.forecasts(owned((id) => id === WEATHER_ENTITY_ID), String(data.type ?? 'daily'));
      case 'calendar':
        return this.calendar.events(entityIds, data);
      case 'todo':
        owned((id) => this.todo.has(id));
        this.todo.handle(service, data);
        return null;
      case 'homeassistant':
        return null; // update_entity: the demo's calendars are always fresh
      case 'automation':
        for (const id of owned((i) => this.automations.has(i))) this.automations.handle(id, service);
        return null;
      case 'roborock':
        owned((id) => this.vacuum.has(id));
        return service === 'get_maps' ? this.vacuum.maps() : this.vacuum.currentPosition();
      default:
        throw new ServiceError('ha_error', `Action ${domain}.${service} not found`);
    }
  }

  private climateService(entityId: string, service: string, data: Record<string, unknown>): void {
    switch (service) {
      case 'set_temperature':
        this.climate.setTemperature(entityId, Number(data.temperature));
        return;
      case 'set_hvac_mode':
        this.climate.setHvacMode(entityId, String(data.hvac_mode));
        return;
      case 'turn_on':
        this.climate.setHvacMode(entityId, 'heat');
        return;
      case 'turn_off':
        this.climate.setHvacMode(entityId, 'off');
        return;
      default:
        throw new ServiceError('ha_error', 'This thermostat has no presets');
    }
  }

  /** Sonos' own queue actions; get_queue answers per speaker, as Home Assistant does. */
  private queueService(entityIds: string[], service: string, data: Record<string, unknown>): unknown {
    const { media } = this;
    if (service === 'get_queue') return Object.fromEntries(entityIds.map((id) => [id, media.getQueue(id)]));
    for (const id of entityIds) {
      if (service === 'play_queue') media.playQueue(id, Number(data.queue_position ?? 0));
      else if (service === 'remove_from_queue') media.removeFromQueue(id, Number(data.queue_position));
      else throw new ServiceError('ha_error', `Action sonos.${service} is not supported`);
    }
    return null;
  }

  private mediaService(entityIds: string[], service: string, data: Record<string, unknown>): void {
    const { media } = this;
    if (service === 'volume_set') return media.setVolume(entityIds, Number(data.volume_level));
    for (const id of entityIds) {
      switch (service) {
        case 'media_play':
          media.play(id);
          break;
        case 'media_pause':
          media.pause(id);
          break;
        case 'media_play_pause':
          media.playPause(id);
          break;
        case 'media_stop':
          media.stop(id);
          break;
        case 'media_next_track':
          media.next(id);
          break;
        case 'media_previous_track':
          media.previous(id);
          break;
        case 'volume_mute':
          media.setMuted(id, Boolean(data.is_volume_muted));
          break;
        case 'shuffle_set':
          media.setShuffle(id, Boolean(data.shuffle));
          break;
        case 'repeat_set':
          media.setRepeat(id, data.repeat === 'all' || data.repeat === 'one' ? data.repeat : 'off');
          break;
        case 'join':
          media.join(id, Array.isArray(data.group_members) ? data.group_members.map(String) : []);
          break;
        case 'unjoin':
          media.unjoin(id);
          break;
        case 'select_source':
          media.selectSource(id, String(data.source));
          break;
        case 'play_media': {
          const enqueue = ['add', 'next', 'play', 'replace'].includes(String(data.enqueue)) ? (data.enqueue as Enqueue) : undefined;
          media.playMedia(id, String(data.media_content_id), String(data.media_content_type), enqueue);
          break;
        }
        default:
          throw new ServiceError('ha_error', `Action media_player.${service} is not supported`);
      }
    }
  }
}
