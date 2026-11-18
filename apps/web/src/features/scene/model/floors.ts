import {
  floorBounds,
  floorOfRoom,
  mainFloor,
  sortedFloors,
  type HomePlan,
  type PlanFloor,
  type VacuumRoomTarget,
} from '@thuis/shared';

/*
 * Which floors the 3D view shows. The active floor is cut open (the
 * cutaway), with its rooms, badges and lamps. Floors below it stand at full
 * height under it, so it rests on a building instead of floating; they are
 * only scenery (no badges, no tapping). Floors above it are hidden.
 */

export type FloorRole = 'active' | 'below' | 'hidden';

export function floorRole(floor: PlanFloor, active: PlanFloor | undefined): FloorRole {
  if (!active) return 'hidden';
  if (floor.id === active.id) return 'active';
  return floor.elevation < active.elevation - 1e-6 ? 'below' : 'hidden';
}

export function floorRoles(plan: HomePlan, activeId: string | null | undefined): Map<string, FloorRole> {
  const active = plan.floors.find((f) => f.id === activeId);
  return new Map(plan.floors.map((f) => [f.id, floorRole(f, active)]));
}

/** Thickness of the base under the lowest floor (above the building's base that fades into the sky). */
export const PLINTH = 0.15;

/**
 * The slab a floor stands on: from the ceiling of the floor below up to this
 * floor (within sensible limits); the plinth for the lowest floor.
 */
export function slabThickness(plan: HomePlan, floor: PlanFloor): number {
  const below = sortedFloors(plan).filter((f) => f.elevation < floor.elevation - 1e-6);
  const under = below[below.length - 1];
  if (!under) return PLINTH;
  const gap = floor.elevation - (under.elevation + under.height);
  return gap > 0.02 ? Math.min(0.6, Math.max(0.12, gap)) : 0.2;
}

/** The lowest floor with something drawn (the building's base goes under it). */
export function lowestDrawnFloor(plan: HomePlan): PlanFloor | undefined {
  return sortedFloors(plan).find((f) => floorBounds(f) !== null);
}

/**
 * The floor the robot vacuum drives on: the one set in its map calibration,
 * else the floor of the room it reports, else the floor of the rooms it
 * cleans, else the main floor.
 */
export function robotFloor(
  plan: HomePlan,
  options: { calibrationFloorId?: string | null; poseRoom?: string | null; vacuumRooms?: readonly VacuumRoomTarget[] },
): PlanFloor | undefined {
  const set = options.calibrationFloorId ? plan.floors.find((f) => f.id === options.calibrationFloorId) : undefined;
  if (set) return set;
  const ofPose = floorOfRoom(plan, options.poseRoom);
  if (ofPose) return ofPose;
  for (const target of options.vacuumRooms ?? []) {
    const f = floorOfRoom(plan, target.room);
    if (f) return f;
  }
  return mainFloor(plan);
}
