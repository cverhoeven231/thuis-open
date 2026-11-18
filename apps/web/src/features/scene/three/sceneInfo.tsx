import { floorBounds, planBounds, sortedFloors, type HomePlan, type PlanFloor, type Point, type Rect } from '@thuis/shared';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { buildPlan, type FloorBuild } from '../model/build';
import { floorRole, lowestDrawnFloor, PLINTH, type FloorRole } from '../model/floors';
import { outlineBounds } from '../model/footprint';

/*
 * What the 3D view derives from the plan, computed once per plan (and active
 * floor) and shared by everything in the canvas: the floors as built pieces,
 * which floor is shown, and the bounds the camera, the sun and the clouds use.
 */

export interface SceneInfo {
  plan: HomePlan;
  builds: FloorBuild[];
  /** The floor shown with the cutaway. */
  active: PlanFloor;
  roles: Map<string, FloorRole>;
  /** Everything drawn on the active floor (falls back to the whole plan). */
  activeBounds: Rect;
  /** Everything drawn on every floor. */
  planBounds: Rect;
  /** Top of the active floor's walls (elevation + ceiling height). */
  activeTop: number;
  /**
   * What the home stands on, under the lowest floor: its outline and where its top is.
   * `grounded`: the lowest floor is at ground level (a house), so it stands on a plot of
   * land; otherwise (a flat higher up) the building continues below it.
   */
  base: { loops: Point[][]; top: number; bounds: Rect; grounded: boolean };
}

/** A lowest floor below this elevation (metres) stands on the ground rather than on more storeys. */
const GROUND_LEVEL = 1;

const SceneContext = createContext<SceneInfo | null>(null);

export function deriveSceneInfo(plan: HomePlan, builds: FloorBuild[], active: PlanFloor): SceneInfo {
  const all = planBounds(plan) ?? [-2, -2, 2, 2];
  const lowest = lowestDrawnFloor(plan) ?? active;
  const lowestBuild = builds.find((b) => b.floor.id === lowest.id);
  const loops = lowestBuild?.outline ?? [];
  return {
    plan,
    builds,
    active,
    roles: new Map(sortedFloors(plan).map((f) => [f.id, floorRole(f, active)])),
    activeBounds: floorBounds(active) ?? all,
    planBounds: all,
    activeTop: active.elevation + active.height,
    base: { loops, top: lowest.elevation - PLINTH, bounds: outlineBounds(loops) ?? all, grounded: lowest.elevation < GROUND_LEVEL },
  };
}

export function SceneInfoProvider({ plan, active, children }: { plan: HomePlan; active: PlanFloor; children: ReactNode }) {
  const builds = useMemo(() => buildPlan(plan), [plan]);
  const info = useMemo(() => deriveSceneInfo(plan, builds, active), [plan, builds, active]);
  return <SceneContext.Provider value={info}>{children}</SceneContext.Provider>;
}

export function useSceneInfo(): SceneInfo {
  const info = useContext(SceneContext);
  if (!info) throw new Error('useSceneInfo outside SceneInfoProvider');
  return info;
}
