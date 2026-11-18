import { useMemo, useRef, useState, type ReactNode } from 'react';
import { formatNumber } from '../lib/format';

interface TickDialProps {
  value: number | null;
  min: number;
  max: number;
  step: number;
  /** Measured temperature, shown as a marker on the ring. */
  current?: number | null;
  /** Range drawn on the ring; values outside it are still reachable with the buttons. */
  displayMin?: number;
  displayMax?: number;
  active?: boolean;
  disabled?: boolean;
  pending?: boolean;
  label: string;
  caption?: ReactNode;
  status?: ReactNode;
  /** Called while dragging, so the parent can show the value being chosen. */
  onPreview?: (value: number) => void;
  /** The gesture ended on a new value. */
  onCommit: (value: number) => void;
  /** The gesture ended without a change (or was cancelled): drop any preview. */
  onCancel?: () => void;
}

const SIZE = 280;
const C = SIZE / 2;
const START = 135; // degrees, measured clockwise from 3 o'clock
const SWEEP = 270;

function polar(angleDeg: number, r: number) {
  const a = (angleDeg * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
}

function lerpColor(a: [number, number, number], b: [number, number, number], t: number) {
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * t)).join(' ')})`;
}

const WARM_A: [number, number, number] = [240, 190, 120];
const WARM_B: [number, number, number] = [217, 99, 58];

/**
 * Radiator target dial: a ring of ticks from the display minimum to the
 * target, warmed from amber to terracotta. Drag along the ring or use the
 * keyboard; changes are committed when the gesture ends.
 */
export function TickDial({
  value,
  min,
  max,
  step,
  current,
  displayMin = Math.max(min, 10),
  displayMax = Math.min(max, 28),
  active = true,
  disabled,
  pending,
  label,
  caption,
  status,
  onPreview,
  onCommit,
  onCancel,
}: TickDialProps) {
  const [drag, setDrag] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  // The value when the gesture started. `value` itself follows the preview while dragging,
  // so it can't tell whether anything changed.
  const startValue = useRef<number | null>(null);
  const shown = drag ?? value;
  const lo = Math.min(displayMin, displayMax - step);
  const hi = displayMax;
  const tickStep = step >= 0.5 ? 0.5 : step;
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let t = lo; t <= hi + 1e-6; t += tickStep) out.push(Math.round(t * 100) / 100);
    return out;
  }, [lo, hi, tickStep]);

  const angleOf = (v: number) => START + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * SWEEP;

  const valueFromPointer = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * SIZE - C;
    const y = ((clientY - rect.top) / rect.height) * SIZE - C;
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    let rel = deg - START;
    if (rel < 0) rel += 360;
    if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP; // dead zone at the bottom snaps to nearest end
    const raw = lo + (rel / SWEEP) * (hi - lo);
    return clamp(Math.round(raw / step) * step);
  };

  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100));

  const isNearRing = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * SIZE - C;
    const y = ((clientY - rect.top) / rect.height) * SIZE - C;
    return Math.hypot(x, y) > 78;
  };

  const target = shown ?? lo;

  return (
    <div className={`dial${active ? ' is-active' : ''}${pending ? ' is-pending' : ''}${disabled ? ' is-disabled' : ''}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="dial__svg"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown ?? undefined}
        aria-valuetext={shown === null ? 'onbekend' : `${formatNumber(shown)} graden`}
        aria-disabled={disabled || undefined}
        onPointerDown={(e) => {
          if (disabled || value === null || !isNearRing(e.clientX, e.clientY)) return;
          dragging.current = true;
          startValue.current = value;
          e.currentTarget.setPointerCapture(e.pointerId);
          const v = valueFromPointer(e.clientX, e.clientY);
          setDrag(v);
          onPreview?.(v);
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const v = valueFromPointer(e.clientX, e.clientY);
          if (v !== drag) {
            setDrag(v);
            onPreview?.(v);
          }
        }}
        onPointerUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          if (drag !== null && drag !== startValue.current) onCommit(drag);
          else onCancel?.();
          startValue.current = null;
          setDrag(null);
        }}
        onPointerCancel={() => {
          dragging.current = false;
          startValue.current = null;
          setDrag(null);
          onCancel?.();
        }}
        onKeyDown={(e) => {
          if (disabled || value === null) return;
          const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? step : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -step : 0;
          if (!d) return;
          e.preventDefault();
          onCommit(clamp(value + d));
        }}
      >
        {ticks.map((t) => {
          const angle = angleOf(t);
          const major = Math.abs(t - Math.round(t)) < 1e-6 && Math.round(t) % 2 === 0;
          const [x1, y1] = polar(angle, major ? 104 : 109);
          const [x2, y2] = polar(angle, 126);
          const lit = active && shown !== null && t <= target + 1e-6;
          const k = (t - lo) / Math.max(0.0001, target - lo);
          return (
            <line
              key={t}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className={`dial__tick${lit ? ' is-lit' : ''}${major ? ' is-major' : ''}`}
              style={lit ? { stroke: lerpColor(WARM_A, WARM_B, Math.min(1, Math.max(0, k))) } : undefined}
            />
          );
        })}
        {typeof current === 'number' && (
          <g className="dial__current" aria-hidden="true">
            {(() => {
              const [x, y] = polar(angleOf(current), 138);
              return <circle cx={x} cy={y} r={5} />;
            })()}
          </g>
        )}
        {shown !== null && (
          <g className="dial__knob" aria-hidden="true">
            {(() => {
              const [x, y] = polar(angleOf(target), 115);
              return <circle cx={x} cy={y} r={drag !== null ? 15 : 12} />;
            })()}
          </g>
        )}
        <text x={polar(START, 146)[0]} y={polar(START, 146)[1] + 16} className="dial__end" textAnchor="middle">
          {formatNumber(lo, 0)}°
        </text>
        <text x={polar(START + SWEEP, 146)[0]} y={polar(START + SWEEP, 146)[1] + 16} className="dial__end" textAnchor="middle">
          {formatNumber(hi, 0)}°
        </text>
      </svg>
      <div className="dial__center" aria-hidden="true">
        {caption && <div className="dial__caption">{caption}</div>}
        <div className="dial__value tabular">
          {shown === null ? '–' : formatNumber(shown)}
          <span className="dial__unit">°</span>
        </div>
        {status && <div className="dial__status">{status}</div>}
      </div>
    </div>
  );
}
