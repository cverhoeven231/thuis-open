import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from 'react';

interface PillSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  /** Text inside the pill, e.g. "64%" */
  valueText?: string;
  /** Called continuously while dragging (callers usually throttle commands). */
  onChange?: (value: number) => void;
  /** Called once when the user lets go or uses the keyboard. */
  onCommit: (value: number) => void;
  fill?: string;
  /** CSS background for the track, e.g. a colour-temperature gradient */
  track?: string;
  icon?: ReactNode;
  disabled?: boolean;
  pending?: boolean;
  size?: 'md' | 'lg';
  /** Show a thumb line instead of a filled bar (gradient tracks). */
  variant?: 'fill' | 'thumb';
}

/**
 * Large pill slider for touch. The finger position sets the value directly;
 * dragging starts after a few pixels so vertical scrolling still works.
 */
export function PillSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  label,
  valueText,
  onChange,
  onCommit,
  fill,
  track,
  icon,
  disabled,
  pending,
  size = 'md',
  variant = 'fill',
}: PillSliderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; id: number; active: boolean } | null>(null);
  const shown = drag ?? value;
  const pct = ((Math.min(max, Math.max(min, shown)) - min) / (max - min)) * 100;

  const valueAt = useCallback(
    (clientX: number) => {
      const rect = ref.current!.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const raw = min + t * (max - min);
      return Math.round(raw / step) * step;
    },
    [min, max, step],
  );

  return (
    <div
      ref={ref}
      className={`pill-slider pill-slider--${size} pill-slider--${variant}${drag !== null ? ' is-dragging' : ''}${pending ? ' is-pending' : ''}${disabled ? ' is-disabled' : ''}`}
      style={{ '--fill': fill, '--track': track } as CSSProperties}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      aria-busy={pending || undefined}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, active: e.pointerType === 'mouse' };
        if (e.pointerType === 'mouse') {
          e.currentTarget.setPointerCapture(e.pointerId);
          const v = valueAt(e.clientX);
          setDrag(v);
          onChange?.(v);
        }
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId || disabled) return;
        if (!s.active) {
          const dx = Math.abs(e.clientX - s.x);
          const dy = Math.abs(e.clientY - s.y);
          if (dy > 10 && dy > dx) {
            start.current = null; // user is scrolling
            return;
          }
          if (dx < 6) return;
          s.active = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        const v = valueAt(e.clientX);
        setDrag(v);
        onChange?.(v);
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (!s || disabled) return;
        const v = s.active ? (drag ?? valueAt(e.clientX)) : valueAt(e.clientX);
        setDrag(null);
        onCommit(v);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const big = (max - min) / 10;
        const delta =
          e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? step
            : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
              ? -step
              : e.key === 'PageUp'
                ? big
                : e.key === 'PageDown'
                  ? -big
                  : null;
        if (delta === null && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const next = e.key === 'Home' ? min : e.key === 'End' ? max : Math.min(max, Math.max(min, value + delta!));
        onCommit(Math.round(next / step) * step);
      }}
    >
      {/* Position via transform on the elements themselves: compositor-only, no layout. */}
      <div className="pill-slider__fill" style={{ transform: `translateX(${pct - 100}%)` }} />
      {variant === 'thumb' && (
        <div className="pill-slider__thumb-track" style={{ transform: `translateX(${pct}%)` }}>
          <div className="pill-slider__thumb" />
        </div>
      )}
      <div className="pill-slider__content">
        {icon && <span className="pill-slider__icon">{icon}</span>}
        <span className="pill-slider__label">{label}</span>
        {valueText && <span className="pill-slider__value tabular">{valueText}</span>}
      </div>
    </div>
  );
}
