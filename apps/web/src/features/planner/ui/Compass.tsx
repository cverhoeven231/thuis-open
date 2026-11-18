/**
 * North on the drawing. The plan stores the compass bearing of its +y (up)
 * direction, so north points up on screen at 0° and turns counter-clockwise
 * as the bearing grows. Drag the needle (5° steps, Shift for 1°), use the
 * arrow keys, or type the angle.
 */
import { useRef } from 'react';
import { IconButton } from '../../../components/ui';
import { useT } from '../../../i18n';

const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

/** Where north is on screen for a bearing, at radius `r` (SVG coordinates, y down). */
function northAt(bearing: number, r: number): [number, number] {
  const a = (bearing * Math.PI) / 180;
  return [-Math.sin(a) * r, -Math.cos(a) * r];
}

export function CompassDial({ bearing, onChange, onCommit, size = 132 }: { bearing: number; onChange: (deg: number) => void; onCommit: () => void; size?: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const angleAt = (e: React.PointerEvent, fine: boolean) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    // Clockwise from up, on screen.
    const screen = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const step = fine ? 1 : 5;
    return norm(Math.round(-screen / step) * step);
  };
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);
  return (
    <div className="pl-compass">
      <IconButton icon="refresh" label={t('planner.home.turnLeft')} size="sm" className="pl-compass__turn pl-compass__turn--left" onClick={() => (onChange(norm(bearing + 15)), onCommit())} />
      <div
        ref={ref}
        className="pl-compass__dial"
        role="slider"
        tabIndex={0}
        aria-label={t('planner.home.north')}
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={norm(bearing)}
        aria-valuetext={`${norm(bearing)}°`}
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(angleAt(e, e.shiftKey));
        }}
        onPointerMove={(e) => dragging.current && onChange(angleAt(e, e.shiftKey))}
        onPointerUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          onCommit();
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 15 : 1;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') onChange(norm(bearing + step));
          else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') onChange(norm(bearing - step));
          else return;
          e.preventDefault();
        }}
        onKeyUp={(e) => e.key.startsWith('Arrow') && onCommit()}
      >
        <svg viewBox="-50 -50 100 100" width={size} height={size} aria-hidden="true">
          <circle r="47" className="pl-compass__face" />
          {ticks.map((d) => (
            <line key={d} x1="0" y1={d % 90 === 0 ? -46 : -46} x2="0" y2={d % 90 === 0 ? -39 : -42.5} transform={`rotate(${d})`} className={d % 90 === 0 ? 'pl-compass__tick is-major' : 'pl-compass__tick'} />
          ))}
          <g transform={`rotate(${-bearing})`} className="pl-compass__needle">
            <path d="M0 -26 L6 0 L0 5 L-6 0 Z" className="pl-compass__north" />
            <path d="M0 26 L6 0 L0 -5 L-6 0 Z" className="pl-compass__south" />
          </g>
          <text x={northAt(bearing, 33)[0]} y={northAt(bearing, 33)[1]} className="pl-compass__n">
            N
          </text>
          <circle r="3" className="pl-compass__pin" />
        </svg>
      </div>
      <IconButton icon="refresh" label={t('planner.home.turnRight')} size="sm" className="pl-compass__turn pl-compass__turn--right" onClick={() => (onChange(norm(bearing - 15)), onCommit())} />
    </div>
  );
}

/** A small north mark for the canvas corner: "N" in the middle, a red marker on the rim pointing north. */
export function NorthArrow({ bearing }: { bearing: number }) {
  return (
    <svg viewBox="-22 -22 44 44" width="44" height="44" className="pl-north" aria-hidden="true">
      <circle r="20" className="pl-north__face" />
      <path d="M0 -19 L5 -11 L-5 -11 Z" transform={`rotate(${-bearing})`} className="pl-north__needle" />
      <text y="4" className="pl-north__n">
        N
      </text>
    </svg>
  );
}
