/**
 * Follows the robot on its own map. Home Assistant redraws the Roborock map
 * about every 30 seconds while it cleans (and when its state changes); each
 * new map arrives as a state change of the image entity, so this needs no
 * polling. The robot icon gives the position and heading, the newly drawn
 * route the way it drove, and a calibration places it all on a floor of the
 * home's plan: the calibration's floor, else the floor of the rooms the vacuum
 * cleans, else the main floor.
 */
import {
  findFloor,
  floorOfRoom,
  mainFloor,
  mapToPlan,
  roomAtPoint,
  type HassEntity,
  type HomePlan,
  type PlanFloor,
  type Point,
  type RobotPose,
  type VacuumMapCalibration,
  type VacuumMapStatus,
} from '@thuis/shared';
import type { Logger } from '../logger';
import type { ImageData } from '../providers/types';
import { proxiedPicture } from '../relay/sanitize';
import { AUTO_FIT_MIN, AUTO_MARGIN_MIN, autoCalibrate, findRobot, newRoute, robotOnPlan, type AutoFit, type RobotOnMap } from './mapImage';
import { decodePng, isPng, type RgbaImage } from './png';
import type { VacuumMapFile, VacuumMapStore } from './store';

export interface RobotTrackerOptions {
  store: VacuumMapStore;
  fetchImage: (source: string) => Promise<ImageData>;
  logger: Logger;
  onPose: (pose: RobotPose | null) => void;
  /** The home's current floor plan. */
  plan: () => HomePlan;
  /** Rooms the vacuum is set up to clean (the mapping's vacuum rooms): their floor is the robot's. */
  vacuumRooms?: () => readonly string[];
  now?: () => Date;
}

export const PROBLEMS = {
  noMap: 'No map of the robot is linked',
  noPlan: 'Draw the floor plan first: the robot is shown on it',
  unreadable: 'The robot’s map could not be read',
  notPng: 'The robot’s map is not an image Thuis can read',
  changed: 'The robot’s map has changed; check that it still lines up with the floor plan',
  noFit: 'The robot’s map doesn’t line up with the floor plan by itself; align it in Settings',
} as const;

interface Analysis {
  /** Map entity state (its last update time) and picture this analysis is of. */
  key: string;
  image: RgbaImage;
  robot: RobotOnMap | null;
  auto: AutoFit | null | undefined;
}

/** Docks stand against a wall: a heading this close to a quarter turn is taken as one. */
const SNAP = (20 * Math.PI) / 180;

function snapQuarter(heading: number): number {
  const quarter = Math.round(heading / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(heading - quarter) <= SNAP ? Math.atan2(Math.sin(quarter), Math.cos(quarter)) : heading;
}

const round = (v: number) => Math.round(v * 1000) / 1000 || 0;

export class RobotTracker {
  private saved: VacuumMapFile = { calibration: null, dock: null };
  private loaded: Promise<void>;
  private vacuum: HassEntity | undefined;
  private map: HassEntity | undefined;
  private current: Analysis | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private problem: string | null = null;
  private lastPose: RobotPose | null = null;
  private readonly now: () => Date;

  constructor(private readonly opts: RobotTrackerOptions) {
    this.now = opts.now ?? (() => new Date());
    this.loaded = opts.store.load().then((saved) => {
      this.saved = saved;
    });
  }

  pose(): RobotPose | null {
    return this.lastPose;
  }

  /** The mapped vacuum and its map entity, whenever either changes. */
  update(vacuum: HassEntity | undefined, map: HassEntity | undefined): void {
    const mapChanged = this.mapKey(map) !== this.mapKey(this.map);
    const dockedChanged = (vacuum?.state === 'docked') !== (this.vacuum?.state === 'docked');
    this.vacuum = vacuum;
    this.map = map;
    if (!vacuum || !map || map.state === 'unavailable') {
      this.current = null;
      this.problem = !vacuum ? null : PROBLEMS.noMap;
      this.publish(null);
      return;
    }
    if (mapChanged || !this.current) this.refresh();
    else if (dockedChanged) this.publish(this.poseFrom(this.current, null));
  }

  /** Calibration status for the settings screen; analyses the current map if that hasn't happened yet. */
  async status(): Promise<VacuumMapStatus> {
    await this.loaded;
    if (!this.current && this.map) {
      this.refresh();
      await this.running;
    }
    const analysis = this.current;
    const floor = this.floor();
    if (analysis && analysis.auto === undefined) analysis.auto = floor ? await autoCalibrate(analysis.image, floor, this.now()) : null;
    const url = this.map ? proxiedPicture(this.map) : null;
    return {
      calibration: this.calibration(),
      suggestion: analysis?.auto ? { ...analysis.auto.calibration, fit: analysis.auto.fit } : null,
      image: analysis && url ? { url, width: analysis.image.width, height: analysis.image.height } : null,
      robot: analysis?.robot ? { x: analysis.robot.x, y: analysis.robot.y, heading: analysis.robot.heading } : null,
      problem: this.vacuum && this.map && !floor ? PROBLEMS.noPlan : this.problem,
    };
  }

  /**
   * The plan was saved. A map placed automatically is placed again (rooms may
   * have moved); one aligned by hand stays as it is. The room the robot is in
   * may have changed either way.
   */
  async planChanged(): Promise<void> {
    await this.loaded;
    await this.running;
    if (this.saved.calibration?.auto) {
      this.saved = { calibration: null, dock: null };
      await this.opts.store.save(this.saved);
    }
    const analysis = this.current;
    if (!analysis) return;
    analysis.auto = undefined;
    await this.ensureCalibration(analysis);
    this.publish(this.poseFrom(analysis, null));
  }

  /** Stores a calibration set by hand, or (null) goes back to finding it automatically. */
  async setCalibration(calibration: VacuumMapCalibration | null): Promise<void> {
    await this.loaded;
    this.saved = { ...this.saved, calibration, dock: null };
    await this.opts.store.save(this.saved);
    if (this.current) {
      if (!calibration) await this.ensureCalibration(this.current);
      this.publish(this.poseFrom(this.current, null));
    }
  }

  // --- internals ---------------------------------------------------------------------

  private mapKey(map: HassEntity | undefined): string {
    return map ? `${map.state}|${String(map.attributes.entity_picture ?? '')}` : '';
  }

  private calibration(): VacuumMapCalibration | null {
    return this.saved.calibration;
  }

  /**
   * The plan floor the robot cleans, if it has rooms drawn: the calibration's
   * floor, else the floor of the vacuum's rooms, else the main floor.
   */
  private floor(): PlanFloor | null {
    const plan = this.opts.plan();
    const vacuumFloor = (this.opts.vacuumRooms?.() ?? []).map((room) => floorOfRoom(plan, room)).find(Boolean);
    const floor = findFloor(plan, this.saved.calibration?.floorId) ?? vacuumFloor ?? mainFloor(plan);
    return floor && floor.rooms.some((r) => r.kind === 'indoor' && r.polygon.length >= 3) ? floor : null;
  }

  private refresh(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.analyse()
      .catch((error: unknown) => {
        this.problem = PROBLEMS.unreadable;
        this.opts.logger.warn({ err: (error as Error).message }, 'Robot map analysis failed');
      })
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          this.refresh();
        }
      });
  }

  private async analyse(): Promise<void> {
    await this.loaded;
    const map = this.map;
    const picture = map?.attributes.entity_picture;
    if (!map || typeof picture !== 'string' || !picture) return;
    const key = this.mapKey(map);
    const { body } = await this.opts.fetchImage(picture);
    if (!isPng(body)) {
      this.problem = PROBLEMS.notPng;
      return;
    }
    const image = decodePng(body);
    const robot = findRobot(image);
    const previous = this.current;
    const analysis: Analysis = { key, image, robot, auto: undefined };
    await this.ensureCalibration(analysis);
    this.current = analysis;
    this.publish(this.poseFrom(analysis, previous));
  }

  /** Uses the stored calibration, or finds one when there is none or the map has changed size. */
  private async ensureCalibration(analysis: Analysis): Promise<void> {
    const stored = this.saved.calibration;
    const { width, height } = analysis.image;
    const floor = this.floor();
    if (!floor) {
      this.problem = PROBLEMS.noPlan;
      return;
    }
    if (stored && stored.image[0] === width && stored.image[1] === height) {
      this.problem = null;
      return;
    }
    analysis.auto ??= await autoCalibrate(analysis.image, floor, this.now());
    const auto = analysis.auto;
    if (auto && auto.fit >= AUTO_FIT_MIN && auto.margin >= AUTO_MARGIN_MIN && (!stored || stored.auto)) {
      this.saved = { calibration: auto.calibration, dock: stored ? null : this.saved.dock };
      void this.opts.store.save(this.saved);
      this.opts.logger.info({ fit: auto.fit, rotation: auto.calibration.rotation }, 'Robot map placed on the plan automatically');
      this.problem = null;
      return;
    }
    this.problem = stored ? PROBLEMS.changed : PROBLEMS.noFit;
  }

  private poseFrom(analysis: Analysis, previous: Analysis | null): RobotPose | null {
    const calibration = this.calibration();
    const floor = this.floor();
    const docked = this.vacuum?.state === 'docked';
    const dock = this.saved.dock;
    if (!floor) return null;
    if (!calibration || !analysis.robot) {
      // Not drawn (e.g. under the dock icon): in the dock we still know where it is.
      return docked && dock ? this.makePose(floor, dock.x, dock.y, dock.heading, true, undefined) : null;
    }
    const placed = robotOnPlan(calibration, analysis.robot);
    let { x, y, heading } = placed;
    if (docked) {
      heading = snapQuarter(heading);
      const next = { x: round(x), y: round(y), heading: round(heading) };
      if (!dock || Math.hypot(dock.x - next.x, dock.y - next.y) > 0.05 || Math.abs(dock.heading - next.heading) > 0.01) {
        this.saved = { ...this.saved, dock: next };
        void this.opts.store.save(this.saved);
      }
    }
    let trail: Point[] | undefined;
    if (previous?.robot && previous.image !== analysis.image) {
      const route = newRoute(previous.image, analysis.image, [previous.robot.x, previous.robot.y], [analysis.robot.x, analysis.robot.y]);
      if (route?.length) trail = route.map((p) => mapToPlan(calibration, p).map(round) as Point);
    }
    return this.makePose(floor, x, y, heading, docked, trail);
  }

  private makePose(floor: PlanFloor, x: number, y: number, heading: number, docked: boolean, trail: Point[] | undefined): RobotPose {
    return {
      x: round(x),
      y: round(y),
      heading: round(heading),
      room: roomAtPoint(floor, [x, y])?.id ?? null,
      floorId: floor.id,
      docked,
      ...(trail ? { trail } : {}),
      dock: this.saved.dock,
      simulated: false,
      updatedAt: this.now().toISOString(),
    };
  }

  private publish(pose: RobotPose | null): void {
    const same = JSON.stringify({ ...pose, updatedAt: 0 }) === JSON.stringify({ ...this.lastPose, updatedAt: 0 });
    this.lastPose = pose;
    if (!same) this.opts.onPose(pose);
  }
}
