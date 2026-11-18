/**
 * What follows the pointer: the wall or box being drawn, snap marks and
 * guides, the opening about to be placed, hover highlights and the tracing
 * calibration. The only part of the canvas that renders on pointer moves.
 */
import { PLAN_DEFAULTS, wallNormal, type PlanFloor, type PlanWall, type Point } from '@thuis/shared';
import { dist, normalize, sub } from '../model/geometry';
import { parseLength } from '../model/format';
import { boxCorners } from '../model/edit';
import { linePath, openingLinesPath, openingSymbol, polygonPath, stretchOutline } from '../model/render';
import { useDraft, useEditor, wallThickness } from '../store';
import { Dimension } from './layers';

function SnapMark({ kind, at, scale }: { kind: string; at: Point; scale: number }) {
  const r = 7 / scale;
  if (kind === 'corner') return <circle cx={at[0]} cy={-at[1]} r={r} className="pl-snap pl-snap--corner" />;
  if (kind === 'wall') {
    const d = `M${at[0]} ${-at[1] - r}L${at[0] + r} ${-at[1]}L${at[0]} ${-at[1] + r}L${at[0] - r} ${-at[1]}Z`;
    return <path d={d} className="pl-snap pl-snap--wall" />;
  }
  return <circle cx={at[0]} cy={-at[1]} r={3.5 / scale} className="pl-snap pl-snap--point" />;
}

function PreviewWall({ a, b, thickness, scale, locale }: { a: Point; b: Point; thickness: number; scale: number; locale: string }) {
  if (dist(a, b) < 1e-3) return null;
  const wall: PlanWall = { id: 'preview', a, b, thickness };
  const outline = stretchOutline(wall, 0, dist(a, b));
  return (
    <g>
      <path d={polygonPath(outline)} className="pl-preview-wall" />
      <path d={linePath(a, b)} className="pl-preview-axis" />
      <Dimension a={a} b={b} side={wallNormal(wall)} offset={thickness / 2 + 20 / scale} scale={scale} locale={locale} />
    </g>
  );
}

export function DraftOverlay({ floor, scale, locale }: { floor: PlanFloor; scale: number; locale: string }) {
  const { cursor, chain, box, opening, hover, typed, calibration } = useDraft();
  const tool = useEditor((s) => s.tool);
  const imageMode = useEditor((s) => s.imageMode);
  const roomMode = useEditor((s) => s.roomMode);
  const selection = useEditor((s) => s.selection);
  const thickness = useEditor(wallThickness);
  const px = 1 / scale;
  const parts: React.ReactNode[] = [];

  if (hover && (tool === 'select' || tool === 'delete')) {
    const danger = tool === 'delete' ? ' is-danger' : '';
    if (hover.kind === 'wall' && !(selection?.kind === 'wall' && selection.id === hover.id)) {
      const w = floor.walls.find((x) => x.id === hover.id);
      if (w) parts.push(<path key="hover" d={polygonPath(stretchOutline(w, 0, dist(w.a, w.b)))} className={`pl-hover${danger}`} />);
    } else if (hover.kind === 'room' && !(selection?.kind === 'room' && selection.id === hover.id)) {
      const r = floor.rooms.find((x) => x.id === hover.id);
      if (r) parts.push(<path key="hover" d={polygonPath(r.polygon)} className={`pl-hover pl-hover--room${danger}`} />);
    } else if (hover.kind === 'opening') {
      const o = floor.openings.find((x) => x.id === hover.id);
      const w = o && floor.walls.find((x) => x.id === o.wallId);
      if (o && w) parts.push(<path key="hover" d={polygonPath(openingSymbol(w, o).box)} className={`pl-hover${danger}`} />);
    } else if (hover.kind === 'corner' || hover.kind === 'roomCorner') {
      const at = hover.kind === 'corner' ? hover.point : floor.rooms.find((r) => r.id === hover.roomId)?.polygon[hover.index];
      if (at) parts.push(<circle key="hover" cx={at[0]} cy={-at[1]} r={8 * px} className="pl-hover pl-hover--corner" />);
    }
  }

  if (tool === 'wall' && !imageMode) {
    const last = chain.at(-1);
    if (chain[0] && chain.length >= 2) parts.push(<circle key="start" cx={chain[0][0]} cy={-chain[0][1]} r={9 * px} className="pl-chain-start" />);
    if (last) {
      const typedLength = parseLength(typed);
      let end = cursor?.point ?? null;
      if (typedLength !== null) {
        const dir = end && dist(end, last) > 1e-6 ? normalize(sub(end, last)) : chain.length >= 2 ? normalize(sub(last, chain.at(-2)!)) : ([1, 0] as Point);
        end = [last[0] + dir[0] * typedLength, last[1] + dir[1] * typedLength];
      }
      if (end) parts.push(<PreviewWall key="pw" a={last} b={end} thickness={thickness} scale={scale} locale={locale} />);
      parts.push(<circle key="last" cx={last[0]} cy={-last[1]} r={4 * px} className="pl-snap pl-snap--point" />);
    }
  }

  if (tool === 'box' && box && !imageMode) {
    const corners = boxCorners(box.a, box.b);
    const [c0, c1, , c3] = corners as [Point, Point, Point, Point];
    if (dist(box.a, box.b) > 1e-3) {
      const walls = corners.map((p, i) => stretchOutline({ id: 'b', a: p, b: corners[(i + 1) % 4]!, thickness }, 0, dist(p, corners[(i + 1) % 4]!), thickness / 2, thickness / 2));
      parts.push(
        <g key="box">
          <path d={polygonPath(corners)} className="pl-preview-room" />
          {walls.map((w, i) => (
            <path key={i} d={polygonPath(w)} className="pl-preview-wall" />
          ))}
          {Math.abs(c1[0] - c0[0]) > 1e-3 && <Dimension a={c0} b={c1} side={[0, -1]} offset={thickness / 2 + 22 * px} scale={scale} locale={locale} />}
          {Math.abs(c3[1] - c0[1]) > 1e-3 && <Dimension a={c0} b={c3} side={[-1, 0]} offset={thickness / 2 + 22 * px} scale={scale} locale={locale} />}
        </g>,
      );
    }
  }

  if (tool === 'room' && roomMode === 'draw' && !imageMode && (chain.length || cursor)) {
    const pts = cursor ? [...chain, cursor.point] : chain;
    if (pts.length >= 3) parts.push(<path key="rp" d={polygonPath(pts)} className="pl-preview-room" />);
    if (pts.length >= 2) parts.push(<path key="rl" d={pts.slice(1).map((p, i) => linePath(pts[i]!, p)).join('')} className="pl-preview-outline" />);
    chain.forEach((p, i) => parts.push(<circle key={`rc${i}`} cx={p[0]} cy={-p[1]} r={(i === 0 && chain.length >= 3 ? 8 : 4) * px} className={i === 0 && chain.length >= 3 ? 'pl-chain-start' : 'pl-snap pl-snap--point'} />));
  }

  if (opening && !imageMode) {
    const wall = floor.walls.find((w) => w.id === opening.wallId);
    if (wall) {
      const d = PLAN_DEFAULTS[opening.type];
      const symbol = openingSymbol(wall, { id: 'preview', wallId: wall.id, type: opening.type, offset: opening.offset, width: opening.width, sill: d.sill, head: d.head, hinge: 'start', swing: 'left' });
      parts.push(
        <g key="op" className="pl-preview-opening">
          <path d={polygonPath(symbol.box)} className="pl-preview-opening__gap" />
          {symbol.panes.map((p, i) => (
            <path key={i} d={polygonPath(p)} className="pl-preview-opening__lines" />
          ))}
          <path d={openingLinesPath(symbol)} className="pl-preview-opening__lines" />
        </g>,
      );
    }
  }

  if (imageMode === 'calibrate' && calibration.length) {
    const [p, q] = calibration;
    parts.push(
      <g key="cal" className="pl-calibrate">
        {q && <path d={linePath(p!, q)} className="pl-calibrate__line" />}
        {calibration.map((c, i) => (
          <g key={i}>
            <circle cx={c[0]} cy={-c[1]} r={9 * px} className="pl-calibrate__ring" />
            <path d={`${linePath([c[0] - 14 * px, c[1]], [c[0] + 14 * px, c[1]])}${linePath([c[0], c[1] - 14 * px], [c[0], c[1] + 14 * px])}`} className="pl-calibrate__cross" />
          </g>
        ))}
      </g>,
    );
  }

  const showCursor = cursor && !imageMode && (tool === 'wall' || tool === 'box' || (tool === 'room' && roomMode === 'draw') || tool === 'select');
  if (showCursor) {
    for (const [i, [a, b]] of cursor.guides.entries()) parts.push(<path key={`g${i}`} d={linePath(a, b)} className="pl-guide" />);
    parts.push(<SnapMark key="snap" kind={cursor.kind} at={cursor.point} scale={scale} />);
  }

  return <g className="pl-overlay">{parts}</g>;
}
