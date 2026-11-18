/**
 * Roborock QV 35A: cleaning jobs move a simulated robot over a floor of the
 * home's plan (the floor of its rooms), drain the battery and count cleaned
 * area and time; the robot then drives back to its dock and charges. When the
 * plan is redrawn the robot finds its way on the new one.
 */
import { randomBytes } from 'node:crypto';
import {
  DEMO_PLAN,
  findRoom,
  floorOfRoom,
  mainFloor,
  VacuumFeature,
  type HomePlan,
  type PlanFloor,
  type Point,
  type RobotPose,
} from '@thuis/shared';
import { ServiceError } from '../../errors';
import type { VacuumSegment } from '../types';
import { FloorNav, LANE_SPACING, type Dock, type RouteStep } from './robotPath';
import { mapSvg } from './svg';
import type { DemoWorld } from './world';

export const VACUUM_ID = 'vacuum.roborock_qv_35a';
const PREFIX = 'roborock_qv_35a';
const NAME = 'Roborock QV 35A';
export const MAP_ENTITY_ID = `image.${PREFIX}_map`;

/**
 * The rooms the robot knows on the demo house's ground floor: segment ids as
 * the Roborock app numbers them, the plan room, and the Home Assistant area.
 */
export const DEMO_SEGMENTS: (VacuumSegment & { room: string; areaId: string })[] = [
  { id: 16, name: 'Living room', room: 'living', areaId: 'living_room' },
  { id: 17, name: 'Kitchen', room: 'kitchen', areaId: 'kitchen' },
  { id: 18, name: 'Hall', room: 'hall', areaId: 'hall' },
];

/** Where the dock stands in the demo house: against the living room's west wall. On other plans it is found near here. */
const DOCK_HINT: Point = [0.35, 5.2];

const FAN_SPEEDS = ['quiet', 'balanced', 'turbo', 'max', 'max_plus', 'off', 'smart_mode', 'custom'];
const CLEANING_MODES = ['vacuum', 'vac_and_mop', 'mop', 'custom', 'smart_mode'];
const MOP_INTENSITIES = ['off', 'low', 'medium', 'high', 'custom_water_flow', 'smart_mode', 'custom'];
export const CLEANING_MODE_ID = `select.${'roborock_qv_35a'}_cleaning_mode`;
export const MOP_INTENSITY_ID = `select.${'roborock_qv_35a'}_mop_intensity`;
const FEATURES =
  VacuumFeature.START |
  VacuumFeature.PAUSE |
  VacuumFeature.STOP |
  VacuumFeature.RETURN_HOME |
  VacuumFeature.FAN_SPEED |
  VacuumFeature.SEND_COMMAND |
  VacuumFeature.LOCATE |
  VacuumFeature.CLEAN_SPOT |
  VacuumFeature.STATE |
  VacuumFeature.CLEAN_AREA;

const SPEED = { clean: 0.5, travel: 0.7 }; // m/s, faster than real life to keep the demo lively
const DRAIN_PER_S = 1 / 15; // % battery while cleaning
const CHARGE_PER_S = 1 / 6;
const LOW_BATTERY = 15;
const MIN_START_BATTERY = 20;

type VacuumState = 'docked' | 'cleaning' | 'returning' | 'paused' | 'idle';
type Job = { kind: 'rooms'; rooms: string[] } | { kind: 'spot' } | { kind: 'return' };

export class DemoVacuum {
  private state: VacuumState = 'docked';
  private battery = 100;
  private plan: HomePlan = DEMO_PLAN;
  /** Where it can drive; null when the plan has no floor with rooms. */
  private nav: FloorNav | null = null;
  private dock: Dock | null = null;
  /** What "clean everything" covers on the current plan. */
  private everything: string[] = [];
  private position: Point = DOCK_HINT;
  private heading = 0;
  private cleaningMode = 'vac_and_mop';
  private mopIntensity = 'medium';
  /** Floor still to cover in this job (metres of lanes), for the progress. */
  private toClean = 0;
  private cleanedLength = 0;
  private runs = 135;
  private totalSeconds = 85.5 * 3600;
  private totalArea = 4418.9;
  private lastStart: string;
  private lastEnd: string;
  private route: RouteStep[] = [];
  private job: Job | null = null;
  private area = 0;
  private seconds = 0;
  private fanSpeed = 'balanced';
  private lastCleaned: string[] = [];
  private mapUpdated: string;
  private readonly mapToken = randomBytes(16).toString('hex');
  private currentPose: RobotPose | null = null;

  constructor(
    private readonly world: DemoWorld,
    private readonly onPose: (pose: RobotPose | null) => void,
  ) {
    this.mapUpdated = new Date(world.now() - 26 * 3600_000).toISOString();
    this.lastStart = new Date(world.now() - 26 * 3600_000 - 41 * 60_000).toISOString();
    this.lastEnd = this.mapUpdated;
    this.layOut();
    this.emitPose();
    this.render();
  }

  /**
   * The home's plan was saved: drive on the new one. When its own floor
   * changed, a job planned on the old one ends and the robot heads home.
   */
  setPlan(plan: HomePlan): void {
    const before = this.nav ? JSON.stringify(this.nav.floor) : null;
    this.plan = plan;
    const floor = this.pickFloor();
    if (floor && before === JSON.stringify(floor)) return;
    this.layOut(floor);
    this.lastCleaned = this.lastCleaned.filter((room) => this.nav?.hasRoom(room));
    if (this.state === 'docked' || !this.nav || !this.dock) {
      this.parkInDock();
    } else {
      const way = this.nav.route(this.position, this.dock.point);
      this.route = (way ?? []).map((to) => ({ to, clean: false }));
      if (this.route.length) {
        this.job = { kind: 'return' };
        this.setState('returning');
      } else {
        this.parkInDock();
      }
    }
    this.mapUpdated = new Date(this.world.now()).toISOString();
    this.render();
  }

  has(entityId: string): boolean {
    return entityId === VACUUM_ID;
  }

  hasSetting(entityId: string): boolean {
    return entityId === CLEANING_MODE_ID || entityId === MOP_INTENSITY_ID;
  }

  /** select.select_option on one of the robot's settings. */
  selectOption(entityId: string, option: string): void {
    const options = entityId === CLEANING_MODE_ID ? CLEANING_MODES : MOP_INTENSITIES;
    if (!options.includes(option)) throw new ServiceError('ha_error', `Unknown option: ${option}`);
    if (entityId === CLEANING_MODE_ID) this.cleaningMode = option;
    else this.mopIntensity = option;
    this.render();
  }

  pose(): RobotPose | null {
    return this.currentPose;
  }

  /** The robot's map as a picture: its floor of the plan, the rooms it cleaned last and its dock. */
  mapSvg(): string {
    return mapSvg({
      floor: this.nav?.floor ?? null,
      cleaned: this.lastCleaned,
      dock: this.dock?.point ?? null,
      roomNames: Object.fromEntries(DEMO_SEGMENTS.map((s) => [s.room, s.name])),
    });
  }

  handle(service: string, data: Record<string, unknown>): void {
    switch (service) {
      case 'start':
        if (this.state === 'paused' && this.job && this.job.kind !== 'return') this.setState('cleaning');
        else if (this.state !== 'cleaning') this.startJob({ kind: 'rooms', rooms: this.allRooms() });
        break;
      case 'pause':
        if (this.state === 'cleaning' || this.state === 'returning') this.setState('paused');
        break;
      case 'stop':
        if (this.state !== 'docked') {
          this.route = [];
          this.job = null;
          this.setState('idle');
        }
        break;
      case 'return_to_base':
        if (this.state !== 'docked') this.returnToDock();
        break;
      case 'locate':
        break; // "I'm here!" — no state change
      case 'clean_spot': {
        const nav = this.requireNav();
        // From the dock: a spot just in front of it.
        const center: Point =
          this.state === 'docked' ? [this.position[0] + 0.9 * Math.cos(this.heading), this.position[1] + 0.9 * Math.sin(this.heading)] : this.position;
        const travel = (nav.route(this.position, center) ?? []).map((to) => ({ to, clean: false }));
        const from = travel.at(-1)?.to ?? this.position;
        this.startJob({ kind: 'spot' }, [...travel, ...nav.spotSpiral(from).map((to) => ({ to, clean: true }))]);
        break;
      }
      case 'set_fan_speed': {
        const speed = String(data.fan_speed);
        if (!FAN_SPEEDS.includes(speed)) throw new ServiceError('ha_error', `Unknown fan speed: ${speed}`);
        this.fanSpeed = speed;
        break;
      }
      case 'clean_area':
        this.startJob({ kind: 'rooms', rooms: this.roomsForAreas(data.cleaning_area_id) });
        break;
      case 'send_command':
        this.sendCommand(data);
        break;
      default:
        throw new ServiceError('ha_error', `Action vacuum.${service} is not supported`);
    }
    this.render();
  }

  segments(): VacuumSegment[] {
    return DEMO_SEGMENTS.map(({ id, name }) => ({ id, name }));
  }

  /** Response of roborock.get_maps: one map, named after the floor it cleans. */
  maps(): unknown {
    return {
      [VACUUM_ID]: {
        maps: [{ flag: 0, name: this.nav?.floor.name ?? 'Home', rooms: Object.fromEntries(DEMO_SEGMENTS.map((s) => [String(s.id), s.name])) }],
      },
    };
  }

  /** Response of roborock.get_vacuum_current_position (vacuum map units, millimetres). */
  currentPosition(): unknown {
    return { [VACUUM_ID]: { x: Math.round(25_500 + this.position[0] * 1000), y: Math.round(25_500 + this.position[1] * 1000) } };
  }

  tick(dt: number): void {
    switch (this.state) {
      case 'docked':
        if (this.battery < 100) {
          this.battery = Math.min(100, this.battery + CHARGE_PER_S * dt);
          this.render();
        }
        return;
      case 'cleaning':
      case 'returning': {
        const cleaned = this.drive(dt);
        if (this.state === 'cleaning') {
          this.seconds += dt;
          this.area += cleaned * LANE_SPACING;
          this.cleanedLength += cleaned;
          this.battery = Math.max(0, this.battery - DRAIN_PER_S * dt);
        }
        if (this.route.length === 0) this.finishLeg();
        else if (this.state === 'cleaning' && this.battery < LOW_BATTERY) this.returnToDock();
        this.render();
        return;
      }
      default:
        return;
    }
  }

  // --- internals ---------------------------------------------------------------------

  /** The floor it cleans: the one with its rooms, else the main floor. */
  private pickFloor(): PlanFloor | undefined {
    const first = DEMO_SEGMENTS.map((s) => s.room).find((room) => findRoom(this.plan, room));
    return floorOfRoom(this.plan, first) ?? mainFloor(this.plan);
  }

  /** Builds where it can drive on the floor and places the dock. */
  private layOut(floor = this.pickFloor()): void {
    this.nav = floor ? new FloorNav(floor) : null;
    this.dock = this.nav?.findDock(DOCK_HINT, DEMO_SEGMENTS.map((s) => s.room)) ?? null;
    // "Clean everything": the rooms it knows on its floor, or every room it can reach when the plan has none of them.
    const reachable = this.nav && this.dock ? this.nav.reachableRooms(this.dock.point) : [];
    const known = DEMO_SEGMENTS.map((s) => s.room).filter((room) => reachable.includes(room));
    this.everything = known.length ? known : reachable;
  }

  private parkInDock(): void {
    this.route = [];
    this.job = null;
    if (this.dock) {
      this.position = this.dock.point;
      this.heading = this.dock.heading;
    }
    this.setState('docked');
  }

  private requireNav(): FloorNav {
    if (!this.nav || !this.dock) throw new ServiceError('ha_error', 'The robot has no map yet: draw the floor plan first');
    return this.nav;
  }

  private allRooms(): string[] {
    this.requireNav();
    return [...this.everything];
  }

  private startJob(job: Job, route?: RouteStep[]): void {
    const nav = this.requireNav();
    if (this.battery < MIN_START_BATTERY) {
      throw new ServiceError('ha_error', 'Battery too low to start; let the robot charge first');
    }
    this.route = route ?? nav.planCleaning(this.position, job.kind === 'rooms' ? job.rooms : [], 1);
    if (!this.route.length) throw new ServiceError('ha_error', 'The robot cannot reach these rooms');
    this.job = job;
    this.area = 0;
    this.seconds = 0;
    this.cleanedLength = 0;
    let from = this.position;
    this.toClean = 0;
    for (const step of this.route) {
      if (step.clean) this.toClean += Math.hypot(step.to[0] - from[0], step.to[1] - from[1]);
      from = step.to;
    }
    this.lastStart = new Date(this.world.now()).toISOString();
    this.setState('cleaning');
  }

  private returnToDock(): void {
    if (!this.nav || !this.dock) return this.parkInDock();
    this.route = this.nav.planReturn(this.position, this.dock.point);
    this.job = { kind: 'return' };
    this.setState('returning');
  }

  private finishLeg(): void {
    if (this.job?.kind === 'return') {
      this.parkInDock();
      return;
    }
    if (this.job?.kind === 'rooms') {
      this.lastCleaned = this.job.rooms;
      this.mapUpdated = new Date(this.world.now()).toISOString();
    }
    this.runs += 1;
    this.totalSeconds += this.seconds;
    this.totalArea += this.area;
    this.lastEnd = new Date(this.world.now()).toISOString();
    this.returnToDock();
  }

  /** Moves along the route for dt seconds; returns metres driven while cleaning. */
  private drive(dt: number): number {
    let time = dt;
    let cleaned = 0;
    while (time > 0 && this.route.length) {
      const step = this.route[0]!;
      const dx = step.to[0] - this.position[0];
      const dy = step.to[1] - this.position[1];
      const length = Math.hypot(dx, dy);
      const speed = step.clean ? SPEED.clean : SPEED.travel;
      const reach = speed * time;
      if (length > 1e-9) this.heading = Math.atan2(dy, dx);
      if (length <= reach) {
        this.position = step.to;
        this.route.shift();
        time -= length / speed;
        if (step.clean) cleaned += length;
      } else {
        this.position = [this.position[0] + (dx / length) * reach, this.position[1] + (dy / length) * reach];
        time = 0;
        if (step.clean) cleaned += reach;
      }
    }
    this.emitPose();
    return cleaned;
  }

  private setState(state: VacuumState): void {
    this.state = state;
    this.emitPose();
  }

  /** Where the robot is, for the app; null while the plan gives it nowhere to be. */
  private emitPose(): void {
    const round = (v: number) => Math.round(v * 1000) / 1000 || 0;
    const { nav, dock } = this;
    this.currentPose =
      nav && dock
        ? {
            x: round(this.position[0]),
            y: round(this.position[1]),
            heading: round(this.heading),
            // In a doorway (between outlines) it is still in the room it came from.
            room: nav.roomAt(this.position) ?? this.currentPose?.room ?? null,
            floorId: nav.floor.id,
            docked: this.state === 'docked',
            dock: { x: round(dock.point[0]), y: round(dock.point[1]), heading: round(dock.heading) },
            simulated: true,
            updatedAt: new Date(this.world.now()).toISOString(),
          }
        : null;
    this.onPose(this.currentPose);
  }

  /** The plan room of a segment, when the robot's floor has it. */
  private roomOf(segment: (typeof DEMO_SEGMENTS)[number]): string {
    if (!this.requireNav().hasRoom(segment.room)) throw new ServiceError('ha_error', `${segment.name} is not on the robot's map`);
    return segment.room;
  }

  private roomsForAreas(value: unknown): string[] {
    const ids = Array.isArray(value) ? value : [value];
    return ids.map((id) => {
      const segment = DEMO_SEGMENTS.find((s) => s.areaId === id);
      if (!segment) throw new ServiceError('ha_error', `Area ${String(id)} is not linked to the vacuum`);
      return this.roomOf(segment);
    });
  }

  private sendCommand(data: Record<string, unknown>): void {
    if (data.command !== 'app_segment_clean') {
      throw new ServiceError('ha_error', `Unknown command: ${String(data.command)}`);
    }
    // Roborock accepts [{segments, repeat}] or a bare list of segment ids.
    const params = Array.isArray(data.params) ? data.params : [];
    const first = params[0] as { segments?: unknown; repeat?: unknown } | number | undefined;
    const ids = typeof first === 'object' && first ? first.segments : params;
    const repeat = typeof first === 'object' && first && Number.isInteger(first.repeat) ? Number(first.repeat) : 1;
    const rooms = (Array.isArray(ids) ? ids : []).map((id) => {
      const segment = DEMO_SEGMENTS.find((s) => s.id === Number(id));
      if (!segment) throw new ServiceError('ha_error', `Unknown segment: ${String(id)}`);
      return this.roomOf(segment);
    });
    if (rooms.length === 0) throw new ServiceError('ha_error', 'No segments given');
    this.startJob({ kind: 'rooms', rooms }, this.requireNav().planCleaning(this.position, rooms, Math.min(3, Math.max(1, repeat))));
  }

  /** As Roborock reports it: enum keys, which the app translates. */
  private statusText(): string {
    switch (this.state) {
      case 'docked':
        return this.battery < 100 ? 'charging' : 'charging_complete';
      case 'cleaning':
        if (this.job?.kind === 'spot') return 'spot_cleaning';
        return this.job?.kind === 'rooms' && this.job.rooms.length < this.everything.length ? 'segment_cleaning' : 'cleaning';
      case 'returning':
        return 'returning_home';
      case 'paused':
        return 'paused';
      case 'idle':
        return 'idle';
    }
  }

  private progress(): number {
    if (this.state === 'docked' || !this.toClean) return this.job ? 100 : 0;
    return Math.min(100, Math.round((this.cleanedLength / this.toClean) * 100));
  }

  private render(): void {
    const { world } = this;
    const charging = this.state === 'docked' && this.battery < 100;
    world.set(VACUUM_ID, this.state, {
      fan_speed_list: FAN_SPEEDS,
      fan_speed: this.fanSpeed,
      friendly_name: NAME,
      supported_features: FEATURES,
    });
    world.set(`sensor.${PREFIX}_battery`, String(Math.round(this.battery)), {
      state_class: 'measurement',
      unit_of_measurement: '%',
      device_class: 'battery',
      friendly_name: `${NAME} Battery`,
    });
    world.set(`sensor.${PREFIX}_status`, this.statusText(), { device_class: 'enum', friendly_name: `${NAME} Status` });
    world.set(`sensor.${PREFIX}_vacuum_error`, 'none', { device_class: 'enum', friendly_name: `${NAME} Vacuum error` });
    world.set(`sensor.${PREFIX}_cleaning_progress`, String(this.progress()), {
      unit_of_measurement: '%',
      friendly_name: `${NAME} Cleaning progress`,
    });
    const room = this.state === 'docked' ? null : this.currentPose?.room;
    const roomName = room ? (DEMO_SEGMENTS.find((s) => s.room === room)?.name ?? this.nav?.rooms.find((r) => r.id === room)?.name) : undefined;
    world.set(`sensor.${PREFIX}_current_room`, roomName ?? 'unknown', {
      device_class: 'enum',
      friendly_name: `${NAME} Current room`,
    });
    world.set(CLEANING_MODE_ID, this.cleaningMode, { options: CLEANING_MODES, friendly_name: `${NAME} Cleaning mode` });
    world.set(MOP_INTENSITY_ID, this.mopIntensity, { options: MOP_INTENSITIES, friendly_name: `${NAME} Mop intensity` });
    const hours = (h: number, name: string, id: string) =>
      world.set(`sensor.${PREFIX}_${id}`, String(h), { unit_of_measurement: 'h', device_class: 'duration', friendly_name: `${NAME} ${name}` });
    hours(241.2, 'Main brush time left', 'main_brush_time_left');
    hours(152.7, 'Side brush time left', 'side_brush_time_left');
    hours(-3.4, 'Sensor time left', 'sensor_time_left');
    world.set(`sensor.${PREFIX}_total_cleaning_count`, String(this.runs), { state_class: 'total_increasing', friendly_name: `${NAME} Total cleaning count` });
    world.set(`sensor.${PREFIX}_total_cleaning_time`, String(Math.round((this.totalSeconds / 3600) * 10) / 10), {
      unit_of_measurement: 'h',
      device_class: 'duration',
      friendly_name: `${NAME} Total cleaning time`,
    });
    world.set(`sensor.${PREFIX}_total_cleaning_area`, String(Math.round(this.totalArea * 10) / 10), {
      unit_of_measurement: 'm²',
      friendly_name: `${NAME} Total cleaning area`,
    });
    world.set(`sensor.${PREFIX}_last_clean_start`, this.lastStart, { device_class: 'timestamp', friendly_name: `${NAME} Last clean begin` });
    world.set(`sensor.${PREFIX}_last_clean_end`, this.lastEnd, { device_class: 'timestamp', friendly_name: `${NAME} Last clean end` });
    const problem = (id: string, name: string, on: boolean, deviceClass = 'problem') =>
      world.set(`binary_sensor.${PREFIX}_${id}`, on ? 'on' : 'off', { device_class: deviceClass, friendly_name: `${NAME} ${name}` });
    problem('dock_clean_water_box_empty', 'Dock clean water box empty', false);
    problem('dock_dirty_water_box_full', 'Dock dirty water box full', false);
    problem('water_shortage', 'Water shortage', false);
    problem('mop_attached', 'Mop attached', this.cleaningMode !== 'vacuum', 'connectivity');
    world.set(`sensor.${PREFIX}_dock_error`, 'ok', { device_class: 'enum', friendly_name: `${NAME} Dock error` });
    world.set(`sensor.${PREFIX}_cleaning_area`, String(Math.round(this.area)), {
      state_class: 'measurement',
      unit_of_measurement: 'm²',
      friendly_name: `${NAME} Cleaning area`,
    });
    world.set(`sensor.${PREFIX}_cleaning_time`, String(Math.floor(this.seconds / 60)), {
      unit_of_measurement: 'min',
      device_class: 'duration',
      friendly_name: `${NAME} Cleaning time`,
    });
    world.set(`sensor.${PREFIX}_filter_time_left`, '112', {
      unit_of_measurement: 'h',
      device_class: 'duration',
      friendly_name: `${NAME} Filter time left`,
    });
    world.set(`binary_sensor.${PREFIX}_charging`, charging ? 'on' : 'off', {
      device_class: 'battery_charging',
      friendly_name: `${NAME} Charging`,
    });
    world.set(MAP_ENTITY_ID, this.mapUpdated, {
      access_token: this.mapToken,
      entity_picture: `/api/image_proxy/${MAP_ENTITY_ID}?token=${this.mapToken}`,
      friendly_name: `${NAME} Map`,
    });
  }
}
