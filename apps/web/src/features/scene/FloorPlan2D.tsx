import { labelAnchor, polygonArea, type Point } from '@thuis/shared';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { rgbCss } from '../../lib/color';
import { formatTemp } from '../../lib/format';
import { useActiveFloor, usePlan, useRoomSummaries } from '../../state/hooks';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { roomAriaLabel } from '../overview/rooms';
import { robotFloor } from './model/floors';
import { floorOutline } from './model/footprint';
import { doorSwings, flatWallPieces, orientationFor, paddedBounds, projector, type Orientation } from './planGeometry';
import { temperatureTint } from './sceneColors';
import { useScene } from './three/sceneStore';

/**
 * Flat plan of the shown floor, only as a fallback when WebGL is unavailable
 * or the 3D view fails. Every room is a keyboard-focusable button. (The "2D"
 * button is the 3D model seen from above.)
 */
export function FloorPlan2D() {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1);
  const plan = usePlan();
  const floor = useActiveFloor();
  const rooms = useRoomSummaries();
  const selected = useUi((s) => s.selectedRoom);
  const section = useUi((s) => s.section);
  const selectRoom = useUi((s) => s.selectRoom);
  const pose = useApp((s) => s.robotPose);
  const vacuumRooms = useApp((s) => s.mapping.vacuumRooms);
  // In the part of the screen the glass leaves free, like the 3D view.
  const insets = useScene((s) => s.insets);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setAspect(width / Math.max(1, height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bounds = useMemo(() => paddedBounds(floor), [floor]);
  const orientation: Orientation = orientationFor(bounds, aspect);
  const p = useMemo(() => projector(bounds, orientation), [bounds, orientation]);
  const drawing = useMemo(
    () =>
      floor
        ? {
            outline: floorOutline(floor),
            walls: flatWallPieces(floor),
            doors: doorSwings(floor),
            rooms: floor.rooms
              .filter((r) => r.polygon.length >= 3)
              .map((r) => ({ room: r, anchor: labelAnchor(r.polygon), area: polygonArea(r.polygon) })),
          }
        : null,
    [floor],
  );
  const robotHere = pose && floor && robotFloor(plan, { calibrationFloorId: pose.floorId, poseRoom: pose.room, vacuumRooms })?.id === floor.id;
  if (!floor || !drawing) return null;
  const pad = 0.6;
  const toggle = (id: string, isSel: boolean) => selectRoom(isSel ? null : id);

  return (
    <div ref={ref} className="plan2d" style={{ top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left }}>
      <svg
        viewBox={`${-pad} ${-pad} ${p.width + pad * 2} ${p.height + pad * 2}`}
        className="plan2d__svg"
        role="group"
        aria-label={t('scene.plan2d.label', { floor: floor.name })}
      >
        {drawing.outline.map((loop, i) => (
          <polygon key={i} points={p.points(loop)} className="plan2d__porch" />
        ))}
        {drawing.rooms.map(({ room }) => {
          const summary = rooms.find((r) => r.id === room.id);
          if (!summary) return null;
          const pts = p.points(room.polygon);
          const isSel = selected === room.id;
          // Blended into the floor colour (as in 3D), so it stays calm in the dark theme too.
          const tint =
            section === 'climate' && summary.temperature
              ? `color-mix(in srgb, ${temperatureTint(summary.temperature.value)} var(--plan2d-tint), var(--surface-solid))`
              : null;
          return (
            <g key={room.id} className={`plan2d__room${isSel ? ' is-selected' : ''}${room.kind === 'outdoor' ? ' is-outdoor' : ''}`}>
              <polygon
                points={pts}
                className="plan2d__floor"
                style={tint ? { fill: tint } : undefined}
                role="button"
                tabIndex={0}
                aria-label={roomAriaLabel(summary)}
                aria-pressed={isSel}
                onClick={() => toggle(room.id, isSel)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle(room.id, isSel);
                  }
                }}
              />
              {summary.glow && (
                <motion.polygon
                  points={pts}
                  className="plan2d__glow"
                  style={{ fill: rgbCss(summary.glow) }}
                  initial={false}
                  animate={{ opacity: 0.12 + summary.brightness * 0.35 }}
                  transition={{ duration: 0.6 }}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}
        {drawing.doors.map((d, i) => {
          const h = p.project(d.hinge);
          const o = p.project(d.open);
          const c = p.project(d.closed);
          const sweep = (o[0] - h[0]) * (c[1] - h[1]) - (o[1] - h[1]) * (c[0] - h[0]) > 0 ? 1 : 0;
          return (
            <path
              key={i}
              className="plan2d__door"
              d={`M ${h.join(' ')} L ${o.join(' ')} A ${d.radius} ${d.radius} 0 0 ${sweep} ${c.join(' ')}`}
              pointerEvents="none"
            />
          );
        })}
        {drawing.walls.map((piece, i) => (
          <polygon
            key={i}
            points={p.points(piece.points)}
            className={piece.kind === 'glass' ? 'plan2d__glass' : piece.exterior ? 'plan2d__wall plan2d__wall--ext' : 'plan2d__wall'}
          />
        ))}
        {drawing.rooms.map(({ room, anchor, area }) => {
          const summary = rooms.find((r) => r.id === room.id);
          const [x, y] = p.project(anchor);
          const small = area < 4;
          return (
            <g key={`label-${room.id}`} className="plan2d__label" transform={`translate(${x} ${y})`} pointerEvents="none" aria-hidden="true">
              <text className="plan2d__name" y={summary?.temperature ? -0.12 : 0.08} fontSize={small ? 0.24 : 0.3}>
                {room.name}
              </text>
              {summary?.temperature && (
                <text className="plan2d__temp" y={0.36} fontSize={small ? 0.3 : 0.42}>
                  {formatTemp(summary.temperature.value)}
                </text>
              )}
            </g>
          );
        })}
        {robotHere && pose && <Robot at={p.project([pose.x, pose.y])} simulated={pose.simulated} />}
      </svg>
    </div>
  );
}

function Robot({ at: [x, y], simulated }: { at: Point; simulated: boolean }) {
  const t = useT();
  return (
    <g
      className="plan2d__robot"
      transform={`translate(${x} ${y})`}
      role="img"
      aria-label={simulated ? t('scene.robot.simulatedPosition') : t('scene.robot.position')}
    >
      <circle r={0.18} />
      {simulated && (
        <text y={-0.3} fontSize={0.2}>
          {t('common.simulated')}
        </text>
      )}
    </g>
  );
}
