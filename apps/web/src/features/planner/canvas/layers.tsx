/**
 * The drawing, in layers. Each layer is memoised on the data it shows (not on
 * the view), so panning only changes the SVG viewBox and zooming re-renders
 * just the few things drawn at screen size (labels, handles).
 */
import {
  floorStyleOf,
  labelAnchor,
  pointAlong,
  polygonArea,
  polygonBounds,
  wallLength,
  wallNormal,
  type PlanBackground,
  type PlanFloor,
  type PlanRoom,
  type PlanWall,
  type Point,
} from '@thuis/shared';
import { memo, useMemo } from 'react';
import { planImageUrl } from '../api';
import { add, mul } from '../model/geometry';
import { formatArea, formatLength } from '../model/format';
import { linePath, openingLinesPath, openingSymbol, polygonPath, stretchOutline, svgPoint, wallsGhostPath, wallsPath } from '../model/render';

export const TracingImage = memo(function TracingImage({ background }: { background: PlanBackground }) {
  const { origin, scale, width, height, rotation, opacity, imageId } = background;
  return (
    <image
      href={planImageUrl(imageId)}
      x={origin[0]}
      y={-origin[1]}
      width={width * scale}
      height={height * scale}
      opacity={opacity}
      preserveAspectRatio="none"
      transform={rotation ? `rotate(${-rotation} ${origin[0]} ${-origin[1]})` : undefined}
      className="pl-image"
    />
  );
});

export const GhostLayer = memo(function GhostLayer({ floor }: { floor: PlanFloor }) {
  const d = useMemo(() => wallsGhostPath(floor.walls), [floor.walls]);
  return <path d={d} className="pl-ghost" />;
});

const roomClass = (room: PlanRoom) => `pl-room pl-room--${floorStyleOf(room)}`;

export const RoomsLayer = memo(function RoomsLayer({ rooms }: { rooms: PlanRoom[] }) {
  return (
    <g>
      {rooms
        .filter((r) => r.polygon.length >= 3)
        .map((r) => (
          <path key={r.id} d={polygonPath(r.polygon)} className={roomClass(r)} />
        ))}
    </g>
  );
});

export const WallsLayer = memo(function WallsLayer({ floor }: { floor: Pick<PlanFloor, 'walls' | 'openings'> }) {
  const d = useMemo(() => wallsPath(floor), [floor]);
  return <path d={d} className="pl-walls" />;
});

export const OpeningsLayer = memo(function OpeningsLayer({ walls, openings }: Pick<PlanFloor, 'walls' | 'openings'>) {
  const symbols = useMemo(() => {
    const byId = new Map(walls.map((w) => [w.id, w]));
    return openings.flatMap((o) => {
      const w = byId.get(o.wallId);
      return w ? [openingSymbol(w, o)] : [];
    });
  }, [walls, openings]);
  return (
    <g>
      {symbols.map((s) => (
        <g key={s.id} className={`pl-opening pl-opening--${s.type}`}>
          <path d={polygonPath(s.box)} className="pl-opening__gap" />
          {s.panes.map((p, i) => (
            <path key={i} d={polygonPath(p)} className="pl-opening__pane" />
          ))}
          <path d={openingLinesPath(s)} className="pl-opening__lines" />
        </g>
      ))}
    </g>
  );
});

interface LabelProps {
  rooms: PlanRoom[];
  scale: number;
  locale: string;
  selectedId: string | null;
}

/** Room names and areas at a constant screen size; small rooms drop the area, tiny ones the label. */
export const LabelsLayer = memo(function LabelsLayer({ rooms, scale, locale, selectedId }: LabelProps) {
  const placed = useMemo(
    () =>
      rooms
        .filter((r) => r.polygon.length >= 3)
        .map((r) => {
          const [x0, y0, x1, y1] = polygonBounds(r.polygon);
          return { room: r, at: labelAnchor(r.polygon), area: polygonArea(r.polygon), size: Math.min(x1 - x0, y1 - y0), width: x1 - x0 };
        }),
    [rooms],
  );
  const px = 1 / scale;
  return (
    <g className="pl-labels">
      {placed.map(({ room, at, area, size, width }) => {
        const screen = size * scale;
        if (screen < 26) return null;
        const showArea = screen >= 52;
        // Narrow rooms get a smaller name before it is shortened.
        const roomW = width * scale - 10;
        const font = Math.max(10, Math.min(13, roomW / (room.name.length * 0.6)));
        const maxChars = Math.max(3, Math.floor(roomW / (font * 0.6)));
        const name = room.name.length > maxChars ? `${room.name.slice(0, maxChars - 1)}…` : room.name;
        const [x, y] = [at[0], -at[1]];
        return (
          <g key={room.id} className={`pl-label${room.id === selectedId ? ' is-selected' : ''}${room.kind === 'outdoor' ? ' is-outdoor' : ''}`}>
            <text x={x} y={showArea ? y - 2 * px : y + 4.5 * px} fontSize={font * px} className="pl-label__name">
              {name}
            </text>
            {showArea && (
              <text x={x} y={y + 13 * px} fontSize={11.5 * px} className="pl-label__area">
                {formatArea(area, locale)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
});

/** A length along a line, set off to one side with end ticks, and its value in a pill. */
export function Dimension({ a, b, side, offset, scale, locale, value }: { a: Point; b: Point; side: Point; offset: number; scale: number; locale: string; value?: number }) {
  const px = 1 / scale;
  const shift = mul(side, offset);
  const p = add(a, shift);
  const q = add(b, shift);
  const tick = mul(side, 5 * px);
  const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const length = value ?? Math.hypot(b[0] - a[0], b[1] - a[1]);
  const text = formatLength(length, locale);
  const w = (text.length * 6.6 + 14) * px;
  const h = 19 * px;
  return (
    <g className="pl-dim">
      <path d={`${linePath(p, q)}${linePath(add(p, tick), add(p, mul(tick, -1)))}${linePath(add(q, tick), add(q, mul(tick, -1)))}`} className="pl-dim__line" />
      <rect x={mid[0] - w / 2} y={-mid[1] - h / 2} width={w} height={h} rx={h / 2} className="pl-dim__pill" />
      <text x={mid[0]} y={-mid[1] + 4 * px} fontSize={11.5 * px} className="pl-dim__text">
        {text}
      </text>
    </g>
  );
}

export function Handle({ at, scale, kind = 'corner' }: { at: Point; scale: number; kind?: 'corner' | 'room' }) {
  return <circle cx={at[0]} cy={-at[1]} r={(kind === 'room' ? 5.5 : 6.5) / scale} className={`pl-handle pl-handle--${kind}`} />;
}

/** Of the two sides of a wall, the one where a dimension at `offset` lands farthest from the room labels. */
export function freeSide(wall: PlanWall, offset: number, labels: readonly Point[]): Point {
  const nrm = wallNormal(wall);
  const mid = pointAlong(wall, wallLength(wall) / 2);
  const room = (side: Point) => {
    const at = add(mid, mul(side, offset));
    return labels.reduce((min, p) => Math.min(min, Math.hypot(p[0] - at[0], p[1] - at[1])), Infinity);
  };
  const other = mul(nrm, -1);
  return room(other) > room(nrm) + 0.05 ? other : nrm;
}

/** The selected wall: highlighted, its corners as handles and its length beside it. */
export function WallSelection({ wall, scale, locale, labels = [] }: { wall: PlanWall; scale: number; locale: string; labels?: readonly Point[] }) {
  const len = wallLength(wall);
  const offset = wall.thickness / 2 + 22 / scale;
  const side = freeSide(wall, offset, labels);
  return (
    <g>
      <path d={polygonPath(stretchOutline(wall, 0, len))} className="pl-selected-wall" />
      <Dimension a={wall.a} b={wall.b} side={side} offset={offset} scale={scale} locale={locale} />
      <Handle at={wall.a} scale={scale} />
      <Handle at={wall.b} scale={scale} />
    </g>
  );
}

export function OpeningSelection({ wall, openingId, floor, scale, locale }: { wall: PlanWall; openingId: string; floor: PlanFloor; scale: number; locale: string }) {
  const opening = floor.openings.find((o) => o.id === openingId);
  if (!opening) return null;
  const symbol = openingSymbol(wall, opening);
  const nrm = wallNormal(wall);
  const start = pointAlong(wall, Math.max(0, opening.offset - opening.width / 2));
  const end = pointAlong(wall, Math.min(wallLength(wall), opening.offset + opening.width / 2));
  const side = opening.type === 'door' && opening.swing !== 'right' ? mul(nrm, -1) : nrm;
  return (
    <g>
      <path d={polygonPath(symbol.box)} className="pl-selected-opening" />
      <path d={openingLinesPath(symbol)} className="pl-selected-opening__lines" />
      <Dimension a={start} b={end} side={side} offset={wall.thickness / 2 + 20 / scale} scale={scale} locale={locale} value={opening.width} />
    </g>
  );
}

export function RoomSelection({ room, scale }: { room: PlanRoom; scale: number }) {
  return (
    <g>
      <path d={polygonPath(room.polygon)} className="pl-selected-room" />
      {room.polygon.map((p, i) => (
        <Handle key={i} at={p} scale={scale} kind="room" />
      ))}
    </g>
  );
}

export { svgPoint };
