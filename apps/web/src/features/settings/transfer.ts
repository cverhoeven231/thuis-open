/**
 * The floor plan and the chosen devices as a file: to take them to another
 * Thuis (a new server, your own version), or to keep a copy. The file holds
 * what `GET /api/plan` and `GET /api/mapping` give, together or one of the
 * two, so files saved from an older Thuis can be loaded too. The server
 * checks everything when it is saved.
 */
import type { HomePlan, Mapping } from '@thuis/shared';
import { planImageUrl, savePlan } from '../planner/api';
import { api, ApiError } from './api';

export interface Transfer {
  plan: HomePlan | null;
  mapping: Mapping | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** What is in the chosen files together; null when none of them is a Thuis file. */
export function readTransfer(texts: string[]): Transfer | null {
  const found: Transfer = { plan: null, mapping: null };
  const look = (v: unknown) => {
    if (!isObject(v)) return;
    if (Array.isArray(v.floors)) found.plan = v as unknown as HomePlan;
    else if (Array.isArray(v.entities)) found.mapping = v as unknown as Mapping;
  };
  for (const text of texts) {
    try {
      const data: unknown = JSON.parse(text);
      look(data);
      if (isObject(data)) [data.plan, data.mapping].forEach(look);
    } catch {
      // Not JSON: the other files may still be fine.
    }
  }
  return found.plan || found.mapping ? found : null;
}

/** Drawings to trace over aren't in the file: leave out the ones this server doesn't have. */
async function withoutLostImages(plan: HomePlan): Promise<HomePlan> {
  const floors = await Promise.all(
    plan.floors.map(async (floor) => {
      if (!floor.background) return floor;
      const res = await fetch(planImageUrl(floor.background.imageId), { credentials: 'same-origin' }).catch(() => null);
      if (res?.ok) return floor;
      const { background: _lost, ...rest } = floor;
      return rest;
    }),
  );
  return { ...plan, floors };
}

/**
 * Saves the plan first, then the devices (their rooms must exist). Devices
 * Home Assistant no longer has are left out; returns how many those were.
 */
export async function applyTransfer({ plan, mapping }: Transfer): Promise<{ missing: number }> {
  if (plan) await savePlan(await withoutLostImages(plan));
  if (!mapping) return { missing: 0 };
  try {
    await api.saveMapping(mapping);
    return { missing: 0 };
  } catch (error) {
    const unknown = error instanceof ApiError && isObject(error.details) && Array.isArray(error.details.unknown) ? new Set(error.details.unknown) : null;
    if (!unknown?.size) throw error;
    await api.saveMapping({ ...mapping, entities: mapping.entities.filter((e) => !unknown.has(e.entityId)) });
    return { missing: unknown.size };
  }
}
