/**
 * The offline half of the `thuis` command line tool: checking, previewing and
 * analysing plan files without a server. Built on the same code the server
 * (validation) and the floor plan editor (geometry, room detection, drawing)
 * use, so what passes here passes there.
 */
import {
  floorBounds,
  floorStyleOf,
  labelAnchor,
  planRooms,
  pointInPolygon,
  polygonArea,
  sortedFloors,
  wallDirection,
  wallLength,
  wallNormal,
  pointAlong,
  type DiscoveryResult,
  type EntityRole,
  type FloorStyle,
  type HomePlan,
  type Mapping,
  type PlanFloor,
  type Point,
} from '@thuis/shared';
import { parseMapping } from '../../apps/server/src/mapping/schema';
import { parsePlan } from '../../apps/server/src/plan/schema';
import { simplifyPolygon, projectOnSegment, dist } from '../../apps/web/src/features/planner/model/geometry';
import { enclosedFaces } from '../../apps/web/src/features/planner/model/graph';
import { openingLinesPath, openingSymbol, polygonPath, wallsPath } from '../../apps/web/src/features/planner/model/render';
import { floorWarnings } from '../../apps/web/src/features/planner/model/warnings';

const mm = (n: number) => Math.round(n * 1000) / 1000;
const roundPoint = ([x, y]: Point): Point => [mm(x), mm(y)];

// --- validation ---------------------------------------------------------------------

export interface PlanReport {
  /** Errors the server would refuse the plan for. */
  errors: string[];
  /** Things that are allowed but probably not what was meant. */
  warnings: string[];
  /** The plan as the server would store it (rounded, unknown keys dropped); null with errors. */
  plan: HomePlan | null;
  summary: Array<{ floor: string; name: string; elevation: number; walls: number; openings: number; rooms: number; indoorArea: number }>;
}

/** Wall ends further than this from anything count as free ends; closer than `NEAR` but not joined is a likely gap. */
const JOINED = 0.011;
const NEAR = 0.25;

/**
 * Wall ends that almost meet another wall without touching it: the corner
 * then doesn't close, rooms can't be detected and 3D shows a slit. Free
 * standing wall ends (a half wall) are fine and not reported.
 */
export function looseEnds(floor: PlanFloor): Array<{ wallId: string; end: 'a' | 'b'; near: string; gap: number }> {
  const out: Array<{ wallId: string; end: 'a' | 'b'; near: string; gap: number }> = [];
  for (const w of floor.walls) {
    for (const end of ['a', 'b'] as const) {
      const p = w[end];
      let joined = false;
      let nearest: { id: string; d: number } | null = null;
      for (const o of floor.walls) {
        if (o.id === w.id) continue;
        const d = Math.min(dist(p, o.a), dist(p, o.b), projectOnSegment(p, o.a, o.b).distance);
        if (d <= JOINED) {
          joined = true;
          break;
        }
        if (d <= NEAR && (!nearest || d < nearest.d)) nearest = { id: o.id, d };
      }
      if (!joined && nearest) out.push({ wallId: w.id, end, near: nearest.id, gap: mm(nearest.d) });
    }
  }
  return out;
}

/** Enclosed spaces (by the walls) that no room covers yet, per floor: candidates for rooms. */
export function findRooms(plan: HomePlan): Array<{ floorId: string; polygon: Point[]; area: number; anchor: Point }> {
  const out: Array<{ floorId: string; polygon: Point[]; area: number; anchor: Point }> = [];
  for (const floor of sortedFloors(plan)) {
    const covered = floor.rooms.filter((r) => r.polygon.length >= 3);
    for (const face of enclosedFaces(floor.walls)) {
      const polygon = simplifyPolygon(face.polygon).map(roundPoint);
      const anchor = roundPoint(labelAnchor(polygon));
      if (covered.some((r) => pointInPolygon(anchor, r.polygon))) continue;
      out.push({ floorId: floor.id, polygon, area: mm(polygonArea(polygon)), anchor });
    }
  }
  return out;
}

/** Checks a plan like the server does, then adds drawing hints (gaps, overlaps, spaces without a room). */
export function validatePlan(input: unknown): PlanReport {
  const parsed = parsePlan(input);
  if (!parsed.ok) return { errors: parsed.errors, warnings: [], plan: null, summary: [] };
  const plan = parsed.plan;
  const warnings: string[] = [];
  const floors = sortedFloors(plan);
  floors.forEach((floor, i) => {
    const at = `floor ${floor.id}`;
    const below = floors[i - 1];
    if (below && floor.elevation < below.elevation + below.height - 0.01) {
      warnings.push(`${at}: elevation ${floor.elevation} m is inside ${below.id} (${below.elevation} + ${below.height} m); a floor above usually starts at ${mm(below.elevation + below.height + 0.3)} m`);
    }
    for (const w of floor.walls) if (wallLength(w) < 0.05) warnings.push(`${at}: wall ${w.id} is only ${mm(wallLength(w))} m long`);
    for (const e of looseEnds(floor)) {
      warnings.push(`${at}: end ${e.end} of wall ${e.wallId} stops ${e.gap} m from wall ${e.near}; make them share the exact end point (or end on the wall) so the corner closes`);
    }
    for (const warn of floorWarnings(floor)) {
      if (warn.kind === 'openingsOverlap') warnings.push(`${at}: openings ${warn.ids[0]} and ${warn.ids[1]} overlap`);
      else if (warn.kind === 'openingTooWide') warnings.push(`${at}: opening ${warn.id} is wider than its wall`);
      else warnings.push(`${at}: rooms ${warn.ids[0]} and ${warn.ids[1]} overlap`);
    }
    for (const r of floor.rooms) if (r.polygon.length === 0) warnings.push(`${at}: room ${r.id} has no outline yet (it works for devices, but not in 3D)`);
  });
  for (const space of findRooms(plan)) {
    warnings.push(`floor ${space.floorId}: an enclosed space of ${space.area} m² around [${space.anchor.join(', ')}] has no room (see \`plan find-rooms\`)`);
  }
  const summary = floors.map((f) => ({
    floor: f.id,
    name: f.name,
    elevation: f.elevation,
    walls: f.walls.length,
    openings: f.openings.length,
    rooms: f.rooms.length,
    indoorArea: mm(f.rooms.filter((r) => r.kind === 'indoor').reduce((n, r) => n + polygonArea(r.polygon), 0)),
  }));
  return { errors: [], warnings, plan, summary };
}

// --- preview ---------------------------------------------------------------------

const FILL: Record<FloorStyle, string> = { dry: '#f4efe6', wet: '#e3eef3', utility: '#ececec', outdoor: '#e2eedf' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const f2 = (n: number) => String(Math.round(n * 100) / 100);

export interface PreviewOptions {
  /** Wall lengths along every wall (default on): handy to check against a drawing. */
  dimensions?: boolean;
  /** Pixels per metre. */
  scale?: number;
}

/**
 * The plan as one SVG: every floor side by side, with a 1 m grid and its
 * coordinates, walls with their openings and door swings, rooms (name, id,
 * area), wall lengths and a north arrow. Made for checking a plan by eye,
 * by a person or an agent that can look at images.
 */
export function previewSvg(plan: HomePlan, options: PreviewOptions = {}): string {
  const dimensions = options.dimensions ?? true;
  const scale = options.scale ?? 64;
  const pad = 1.4;
  const titleH = 1.1;
  const floors = sortedFloors(plan).filter((f) => floorBounds(f) !== null);
  if (!floors.length) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120" viewBox="0 0 480 120"><rect width="100%" height="100%" fill="#fff"/><text x="24" y="66" font-family="system-ui, sans-serif" font-size="18">This plan has nothing drawn yet.</text></svg>\n`;
  }
  const panels: string[] = [];
  let cursor = 0;
  let maxH = 0;
  for (const floor of floors) {
    const [x0, y0, x1, y1] = floorBounds(floor)!;
    const gx0 = Math.floor(x0) - 1;
    const gy0 = Math.floor(y0) - 1;
    const gx1 = Math.ceil(x1) + 1;
    const gy1 = Math.ceil(y1) + 1;
    const w = gx1 - gx0 + pad;
    const h = gy1 - gy0 + titleH + pad;
    maxH = Math.max(maxH, h);
    // Plan coordinates → panel: render.ts already flips y (svg y = −plan y).
    const tx = cursor + pad / 2 - gx0;
    const ty = titleH + pad / 2 + gy1;
    const parts: string[] = [];
    const step = gx1 - gx0 > 30 || gy1 - gy0 > 30 ? 5 : 1;
    for (let x = gx0; x <= gx1; x++) {
      const major = x % step === 0;
      parts.push(`<line x1="${x}" y1="${-gy0}" x2="${x}" y2="${-gy1}" stroke="${x === 0 ? '#c9c4bb' : '#ebe7e0'}" stroke-width="${major ? 0.02 : 0.01}"/>`);
      if (major) parts.push(`<text x="${x}" y="${-gy0 + 0.42}" class="axis" text-anchor="middle">${x}</text>`);
    }
    for (let y = gy0; y <= gy1; y++) {
      const major = y % step === 0;
      parts.push(`<line x1="${gx0}" y1="${-y}" x2="${gx1}" y2="${-y}" stroke="${y === 0 ? '#c9c4bb' : '#ebe7e0'}" stroke-width="${major ? 0.02 : 0.01}"/>`);
      if (major) parts.push(`<text x="${gx0 - 0.15}" y="${-y + 0.1}" class="axis" text-anchor="end">${y}</text>`);
    }
    for (const r of floor.rooms) {
      if (r.polygon.length < 3) continue;
      parts.push(`<path d="${polygonPath(r.polygon)}" fill="${FILL[floorStyleOf(r)]}" stroke="#d8d1c4" stroke-width="0.015"/>`);
    }
    parts.push(`<path d="${wallsPath(floor)}" fill="#2b2b2e"/>`);
    const walls = new Map(floor.walls.map((wl) => [wl.id, wl]));
    for (const o of floor.openings) {
      const wall = walls.get(o.wallId);
      if (!wall) continue;
      const symbol = openingSymbol(wall, o);
      parts.push(`<path d="${openingLinesPath(symbol)}" fill="none" stroke="#6b6b70" stroke-width="0.02"/>`);
      for (const pane of symbol.panes) parts.push(`<path d="${polygonPath(pane)}" fill="#9ab4c4"/>`);
    }
    if (dimensions) {
      for (const wl of floor.walls) {
        const len = wallLength(wl);
        if (len < 0.6) continue;
        const [nx, ny] = wallNormal(wl);
        const mid = pointAlong(wl, len / 2);
        const off = wl.thickness / 2 + 0.16;
        const p: Point = [mid[0] + nx * off, mid[1] + ny * off];
        const [dx, dy] = wallDirection(wl);
        // Text reads left to right or upwards, never upside down.
        let angle = (Math.atan2(-dy, dx) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        parts.push(`<text x="${f2(p[0])}" y="${f2(-p[1])}" class="dim" text-anchor="middle" dominant-baseline="middle" transform="rotate(${f2(angle)} ${f2(p[0])} ${f2(-p[1])})">${f2(len)}</text>`);
      }
    }
    for (const r of floor.rooms) {
      if (r.polygon.length < 3) continue;
      const [ax, ay] = labelAnchor(r.polygon);
      parts.push(
        `<text x="${f2(ax)}" y="${f2(-ay - 0.08)}" class="room" text-anchor="middle">${esc(r.name)}</text>` +
          `<text x="${f2(ax)}" y="${f2(-ay + 0.3)}" class="meta" text-anchor="middle">${esc(r.id)} · ${f2(polygonArea(r.polygon))} m²</text>`,
      );
    }
    const title = `${esc(floor.name)} <tspan class="meta">(${esc(floor.id)} · level ${f2(floor.elevation)} m · ceiling ${f2(floor.height)} m)</tspan>`;
    panels.push(
      `<g transform="translate(${f2(tx)} ${f2(ty)})">` +
        `<text x="${gx0}" y="${-gy1 - 0.45}" class="title">${title}</text>${parts.join('')}</g>`,
    );
    cursor += w;
  }
  // North: plan +y has bearing B, so north is B degrees counter-clockwise from +y.
  const b = (plan.northBearing * Math.PI) / 180;
  const nx = -Math.sin(b);
  const ny = Math.cos(b);
  const cx = cursor - 0.6;
  const cy = 0.75;
  const tip: Point = [cx + nx * 0.42, cy - ny * 0.42];
  const tail: Point = [cx - nx * 0.42, cy + ny * 0.42];
  const north =
    `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="0.5" fill="#fff" stroke="#c9c4bb" stroke-width="0.02"/>` +
    `<line x1="${f2(tail[0])}" y1="${f2(tail[1])}" x2="${f2(tip[0])}" y2="${f2(tip[1])}" stroke="#c0392b" stroke-width="0.06" marker-end="url(#arrow)"/>` +
    `<text x="${f2(cx)}" y="${f2(cy + 0.85)}" class="meta" text-anchor="middle">→ north</text>` +
    `<text x="${f2(cx)}" y="${f2(cy + 1.1)}" class="meta" text-anchor="middle">up = ${f2(plan.northBearing)}°</text>`;
  const W = cursor;
  const H = maxH + 0.7;
  const footer = `<text x="${pad / 2}" y="${f2(H - 0.25)}" class="meta">Thuis Open plan preview · grid 1 m · coordinates in metres (x right, y up) · wall lengths along centre lines · ${planRooms(plan).length} rooms</text>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * scale)}" height="${Math.round(H * scale)}" viewBox="0 0 ${f2(W)} ${f2(H)}">` +
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#c0392b"/></marker>` +
    `<style>text{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;fill:#2b2b2e}.title{font-size:0.36px;font-weight:650}.room{font-size:0.3px;font-weight:600}.meta{font-size:0.2px;fill:#6b6b70;font-weight:400}.axis{font-size:0.2px;fill:#9a958c}.dim{font-size:0.17px;fill:#8a5a2b}</style></defs>` +
    `<rect width="100%" height="100%" fill="#fff"/>${panels.join('')}${north}${footer}</svg>\n`
  );
}

// --- device mapping ----------------------------------------------------------------

/** Roles that belong in a room: without one they still work, but don't show in any room or in 3D. */
export const ROOM_ROLES: ReadonlySet<EntityRole> = new Set(['thermostat', 'temperature', 'humidity', 'light', 'media_player']);

export interface MappingReview {
  /** What the server would refuse. */
  errors: string[];
  /** Allowed, but worth a look before saving. */
  warnings: string[];
}

/**
 * Checks a mapping against the plan's rooms and what Home Assistant has (the
 * discovery): what the server would refuse, and what is probably unintended
 * (room-type devices without a room, Home Assistant areas no room matches,
 * devices that could be shown but aren't).
 */
export function reviewMapping(input: unknown, context: { plan: HomePlan; discovery: DiscoveryResult }): MappingReview {
  const parsed = parseMapping(input);
  if (!parsed.ok) return { errors: parsed.errors, warnings: [] };
  const mapping = parsed.mapping;
  const rooms = new Set(planRooms(context.plan).map((r) => r.id));
  const known = new Map(context.discovery.entities.map((e) => [e.entityId, e]));
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const e of mapping.entities) {
    const found = known.get(e.entityId);
    if (!found) errors.push(`${e.entityId}: not in Home Assistant (renamed or removed?)`);
    else if (!found.allowedRoles.includes(e.role)) errors.push(`${e.entityId}: role ${e.role} doesn't fit; allowed: ${found.allowedRoles.join(', ') || 'none'}`);
    if (e.room !== null && !rooms.has(e.room)) errors.push(`${e.entityId}: room ${e.room} is not in the floor plan`);
    if (e.room === null && ROOM_ROLES.has(e.role)) {
      warnings.push(`${e.entityId} (${e.role}) has no room${found?.areaName ? `; its Home Assistant area is "${found.areaName}"` : ''}`);
    }
  }
  for (const t of mapping.vacuumRooms ?? []) if (!rooms.has(t.room)) errors.push(`vacuumRooms: room ${t.room} is not in the floor plan`);
  const roomNames = new Set(planRooms(context.plan).map((r) => r.name.toLowerCase()));
  const chosen = new Set(mapping.entities.map((e) => e.entityId));
  const unmatchedAreas = new Set<string>();
  for (const e of context.discovery.entities) {
    if (chosen.has(e.entityId) && e.areaName && !roomNames.has(e.areaName.toLowerCase())) unmatchedAreas.add(e.areaName);
  }
  for (const area of unmatchedAreas) warnings.push(`Home Assistant area "${area}" has no room with that name in the plan (rooms are matched by name or type)`);
  const left = context.discovery.entities.filter((e) => !chosen.has(e.entityId) && !e.suggestedRole && e.allowedRoles.length > 0 && e.state !== 'unavailable');
  if (left.length) {
    const shown = left.slice(0, 12).map((e) => `${e.entityId} (${e.allowedRoles.join('/')})`);
    warnings.push(`${left.length} entities have no suggestion and aren't chosen; add any you want by hand: ${shown.join(', ')}${left.length > shown.length ? ', …' : ''}`);
  }
  return { errors, warnings };
}

/** Mapped devices (and vacuum rooms) whose room a new plan no longer has: they would lose their room on push. */
export function roomsLost(mapping: Mapping, next: HomePlan): { entities: Array<{ entityId: string; room: string }>; vacuumRooms: string[] } {
  const rooms = new Set(planRooms(next).map((r) => r.id));
  return {
    entities: mapping.entities.filter((e) => e.room !== null && !rooms.has(e.room)).map((e) => ({ entityId: e.entityId, room: e.room! })),
    vacuumRooms: (mapping.vacuumRooms ?? []).filter((t) => !rooms.has(t.room)).map((t) => t.room),
  };
}
