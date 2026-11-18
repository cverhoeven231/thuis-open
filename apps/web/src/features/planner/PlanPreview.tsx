/**
 * A small read-only drawing of the plan's floors side by side (walls, doors,
 * windows and rooms), for Settings. Same symbols as the editor, and one scale
 * and frame for every floor so the floors line up.
 */
import { floorBounds, floorStyleOf, sortedFloors, type HomePlan, type PlanFloor, type Rect } from '@thuis/shared';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import { openingLinesPath, openingSymbol, polygonPath, wallsPath } from './model/render';

function FloorDrawing({ floor, frame }: { floor: PlanFloor; frame: Rect }) {
  const t = useT();
  const drawing = useMemo(() => {
    const walls = new Map(floor.walls.map((w) => [w.id, w]));
    return {
      walls: wallsPath(floor),
      openings: floor.openings.flatMap((o) => {
        const w = walls.get(o.wallId);
        return w ? [openingSymbol(w, o)] : [];
      }),
    };
  }, [floor]);
  const [x0, y0, x1, y1] = frame;
  return (
    <figure className="plp-floor">
      <svg viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`} role="img" aria-label={t('planner.settings.preview', { name: floor.name })} style={{ aspectRatio: String((x1 - x0) / (y1 - y0)) }}>
        {floor.rooms
          .filter((r) => r.polygon.length >= 3)
          .map((r) => (
            <path key={r.id} d={polygonPath(r.polygon)} className={`pl-room pl-room--${floorStyleOf(r)}`} />
          ))}
        <path d={drawing.walls} className="pl-walls" />
        {drawing.openings.map((s) => (
          <g key={s.id} className={`pl-opening pl-opening--${s.type}`}>
            <path d={polygonPath(s.box)} className="pl-opening__gap" />
            {s.panes.map((p, i) => (
              <path key={i} d={polygonPath(p)} className="pl-opening__pane" />
            ))}
            <path d={openingLinesPath(s)} className="pl-opening__lines" />
          </g>
        ))}
      </svg>
      <figcaption>{floor.name}</figcaption>
    </figure>
  );
}

export function PlanPreview({ plan, max = 3 }: { plan: HomePlan; max?: number }) {
  const floors = useMemo(
    () =>
      sortedFloors(plan)
        .filter((f) => floorBounds(f))
        .slice(0, max),
    [plan, max],
  );
  const frame = useMemo<Rect | null>(() => {
    const rects = floors.map((f) => floorBounds(f)!);
    if (!rects.length) return null;
    const pad = 0.6;
    return [
      Math.min(...rects.map((r) => r[0])) - pad,
      Math.min(...rects.map((r) => r[1])) - pad,
      Math.max(...rects.map((r) => r[2])) + pad,
      Math.max(...rects.map((r) => r[3])) + pad,
    ];
  }, [floors]);
  if (!frame) return null;
  return (
    <div className="plp">
      {floors.map((f) => (
        <FloorDrawing key={f.id} floor={f} frame={frame} />
      ))}
    </div>
  );
}
