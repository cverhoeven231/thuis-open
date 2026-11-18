/**
 * Small hand-made SVG charts for the Insights screen. One y-axis per chart,
 * thin marks (2px lines, bars at most 24px with a rounded data end, 2px
 * surface gaps), a recessive grid, text in ink colours (never the series
 * colour), a crosshair tooltip on lines and a tooltip per bar, cell or dot.
 * Every chart has a table twin (ChartCard).
 */
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { formatNumber, weekdayNames } from '../../lib/format';
import { toCsv, type LinearFit } from './analysis';

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round-number ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max - min < 1e-9) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

const fmtValue = (v: number, digits: number) => formatNumber(v, digits === 0 ? 0 : 1);

// --- tooltip ----------------------------------------------------------------------

interface TipRow {
  color?: string;
  label: string;
  value: string;
  dashed?: boolean;
}

function Tooltip({ x, y, width, title, rows, footer }: { x: number; y: number; width: number; title: string; rows: TipRow[]; footer?: string }) {
  const right = x > width / 2;
  return (
    <div className="viz-tip" style={{ left: right ? undefined : x + 14, right: right ? width - x + 14 : undefined, top: Math.max(0, y) }} role="presentation">
      <div className="viz-tip__title">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="viz-tip__row">
          {r.color && <span className={`viz-swatch viz-swatch--line${r.dashed ? ' is-dashed' : ''}`} style={{ color: r.color }} />}
          <span className="viz-tip__label">{r.label}</span>
          <span className="viz-tip__value">{r.value}</span>
        </div>
      ))}
      {footer && <div className="viz-tip__footer">{footer}</div>}
    </div>
  );
}

// --- legend ------------------------------------------------------------------------

export function Legend({
  items,
  hidden,
  onToggle,
  shape = 'line',
}: {
  items: Array<{ key: string; label: string; color: string; dashed?: boolean }>;
  hidden?: Set<string>;
  onToggle?: (key: string) => void;
  shape?: 'line' | 'square';
}) {
  return (
    <ul className="viz-legend">
      {items.map((item) => {
        const off = hidden?.has(item.key);
        const content = (
          <>
            <span className={`viz-swatch viz-swatch--${shape}${item.dashed ? ' is-dashed' : ''}`} style={{ color: item.color }} />
            {item.label}
          </>
        );
        return (
          <li key={item.key}>
            {onToggle ? (
              <button type="button" className={`viz-legend__item${off ? ' is-off' : ''}`} aria-pressed={!off} onClick={() => onToggle(item.key)}>
                {content}
              </button>
            ) : (
              <span className="viz-legend__item">{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Legend state: which series are switched off (never all of them). */
export function useHidden() {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (key: string, all: string[]) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(key)) next.delete(key);
      else if (all.filter((k) => !next.has(k)).length > 1) next.add(key);
      return next;
    });
  return [hidden, toggle] as const;
}

// --- line chart -----------------------------------------------------------------------

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: Array<number | null>;
  min?: Array<number | null>;
  max?: Array<number | null>;
  /** The previous period: dashed, same colour. */
  dashed?: boolean;
}

interface LineChartProps {
  /** Point edges (unix seconds): value i covers [edges[i], edges[i + 1]). */
  edges: number[];
  series: LineSeries[];
  unit: string;
  digits?: number;
  height?: number;
  ticks: Array<{ at: number; label: string }>;
  title: (i: number) => string;
  /** A reference range, e.g. the usual advice for humidity. */
  band?: { from: number; to: number; label: string };
  /** Show the min–max band of each series (only sensible for one or two). */
  showRange?: boolean;
  /** Start the y-axis at zero (amounts, percentages). */
  zero?: boolean;
  label: string;
}

const M = { top: 10, right: 12, bottom: 24, left: 40 };

export function LineChart({ edges, series, unit, digits = 1, height = 220, ticks, title, band, showRange, zero, label }: LineChartProps) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const clip = useId();
  const n = edges.length - 1;
  const x0 = edges[0] ?? 0;
  const x1 = edges.at(-1) ?? 1;
  const innerW = Math.max(10, width - M.left - M.right);
  const innerH = height - M.top - M.bottom;

  const all: number[] = [];
  for (const s of series) {
    for (const v of s.values) if (v !== null) all.push(v);
    if (showRange) {
      for (const v of s.min ?? []) if (v !== null) all.push(v);
      for (const v of s.max ?? []) if (v !== null) all.push(v);
    }
  }
  if (band) all.push(band.from, band.to);
  if (zero) all.push(0);
  const ticksY = niceTicks(all.length ? Math.min(...all) : 0, all.length ? Math.max(...all) : 1);
  const y0 = ticksY[0]!;
  const y1 = ticksY.at(-1)!;
  const sx = (ts: number) => M.left + ((ts - x0) / (x1 - x0)) * innerW;
  const sy = (v: number) => M.top + innerH - ((v - y0) / (y1 - y0)) * innerH;
  const cx = (i: number) => sx((edges[i]! + edges[i + 1]!) / 2);

  const path = (values: Array<number | null>) => {
    let d = '';
    let open = false;
    values.forEach((v, i) => {
      if (v === null) {
        open = false;
        return;
      }
      d += `${open ? 'L' : 'M'}${cx(i).toFixed(1)},${sy(v).toFixed(1)}`;
      open = true;
    });
    return d;
  };
  /** Lone points (a value between two gaps) get a dot, or they'd be invisible. */
  const lone = (values: Array<number | null>) => values.map((v, i) => (v !== null && values[i - 1] == null && values[i + 1] == null ? i : -1)).filter((i) => i >= 0);
  const area = (lo: Array<number | null>, hi: Array<number | null>) => {
    let d = '';
    let run: number[] = [];
    const flush = () => {
      if (run.length > 1) {
        d += `M${run.map((i) => `${cx(i).toFixed(1)},${sy(hi[i]!).toFixed(1)}`).join('L')}`;
        d += `L${[...run]
          .reverse()
          .map((i) => `${cx(i).toFixed(1)},${sy(lo[i]!).toFixed(1)}`)
          .join('L')}Z`;
      }
      run = [];
    };
    lo.forEach((v, i) => {
      if (v === null || hi[i] === null || hi[i] === undefined) flush();
      else run.push(i);
    });
    flush();
    return d;
  };

  const hasValue = (i: number) => series.some((s) => s.values[i] !== null && s.values[i] !== undefined);
  /** The nearest point that has a value (the crosshair skips gaps and the future). */
  const indexAt = (clientX: number, rect: DOMRect) => {
    const ts = x0 + ((clientX - rect.left - M.left) / innerW) * (x1 - x0);
    let best: number | null = null;
    let distance = Infinity;
    for (let i = 0; i < n; i++) {
      if (!hasValue(i)) continue;
      const d = Math.abs((edges[i]! + edges[i + 1]!) / 2 - ts);
      if (d < distance) [best, distance] = [i, d];
    }
    return best;
  };
  const onPointer = (e: PointerEvent<SVGRectElement>) => setActive(indexAt(e.clientX, e.currentTarget.ownerSVGElement!.getBoundingClientRect()));
  const lastWithValue = () => {
    for (let i = n - 1; i >= 0; i--) if (hasValue(i)) return i;
    return null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const by = e.key === 'ArrowLeft' ? -1 : 1;
      setActive((i) => {
        let next = (i ?? lastWithValue() ?? 0) + by;
        while (next >= 0 && next < n && !hasValue(next)) next += by;
        return next >= 0 && next < n ? next : i;
      });
    } else if (e.key === 'Escape') setActive(null);
  };

  const now = Date.now() / 1000;
  const tipRows: TipRow[] =
    active === null
      ? []
      : series
          .filter((s) => s.values[active] !== null && s.values[active] !== undefined)
          .map((s) => {
            const v = s.values[active]!;
            const range = showRange && s.min?.[active] != null && s.max?.[active] != null ? ` (${fmtValue(s.min[active]!, digits)}–${fmtValue(s.max[active]!, digits)})` : '';
            return { color: s.color, label: s.label, value: `${fmtValue(v, digits)}${unit}${range}`, dashed: s.dashed };
          });

  return (
    <div className="viz" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKey}
          onFocus={() => setActive(lastWithValue())}
          onBlur={() => setActive(null)}
        >
          <defs>
            <clipPath id={clip}>
              <rect x={M.left} y={M.top - 4} width={innerW} height={innerH + 8} />
            </clipPath>
          </defs>
          {band && (
            <g>
              <rect className="viz-band" x={M.left} width={innerW} y={sy(band.to)} height={Math.max(0, sy(band.from) - sy(band.to))} />
              <text className="viz-band__label" x={M.left + innerW - 4} y={sy(band.to) + 12} textAnchor="end">
                {band.label}
              </text>
            </g>
          )}
          {ticksY.map((t) => (
            <g key={t}>
              <line className="viz-grid" x1={M.left} x2={M.left + innerW} y1={sy(t)} y2={sy(t)} />
              <text className="viz-axis-label" x={M.left - 8} y={sy(t)} dy="0.32em" textAnchor="end">
                {fmtValue(t, Number.isInteger(t) ? 0 : 1)}
                {unit === '°' ? '°' : ''}
              </text>
            </g>
          ))}
          <line className="viz-baseline" x1={M.left} x2={M.left + innerW} y1={M.top + innerH} y2={M.top + innerH} />
          {ticks.map((t) => (
            <text key={t.at} className="viz-axis-label" x={sx(t.at)} y={height - 6} textAnchor={sx(t.at) < M.left + 20 ? 'start' : sx(t.at) > M.left + innerW - 20 ? 'end' : 'middle'}>
              {t.label}
            </text>
          ))}
          {now > x0 && now < x1 && <line className="viz-now" x1={sx(now)} x2={sx(now)} y1={M.top} y2={M.top + innerH} />}
          <g clipPath={`url(#${clip})`}>
            {showRange &&
              series.map((s) =>
                s.min && s.max && !s.dashed ? <path key={`r-${s.key}`} d={area(s.min, s.max)} fill={s.color} className="viz-range" /> : null,
              )}
            {series.map((s) => (
              <g key={s.key} style={{ color: s.color }}>
                <path d={path(s.values)} className={`viz-line${s.dashed ? ' is-dashed' : ''}`} />
                {lone(s.values).map((i) => (
                  <circle key={i} cx={cx(i)} cy={sy(s.values[i]!)} r={2.5} fill="currentColor" />
                ))}
              </g>
            ))}
          </g>
          {active !== null && (
            <g>
              <line className="viz-crosshair" x1={cx(active)} x2={cx(active)} y1={M.top} y2={M.top + innerH} />
              {series.map((s) =>
                s.values[active] !== null && s.values[active] !== undefined ? (
                  <circle key={s.key} className="viz-marker" cx={cx(active)} cy={sy(s.values[active]!)} r={4.5} fill={s.dashed ? 'var(--viz-surface)' : s.color} stroke={s.dashed ? s.color : undefined} />
                ) : null,
              )}
            </g>
          )}
          <rect
            x={M.left}
            y={0}
            width={innerW}
            height={height}
            fill="transparent"
            className="viz-hit"
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
          />
        </svg>
      )}
      {active !== null && width > 0 && (
        <Tooltip x={cx(active)} y={M.top} width={width} title={title(active)} rows={tipRows.length ? tipRows : [{ label: t('insights.chart.noData'), value: '' }]} />
      )}
    </div>
  );
}

// --- bar chart (stacked) ---------------------------------------------------------------

export interface BarStack {
  key: string;
  label: string;
  color: string;
  values: number[];
}

interface BarChartProps {
  edges: number[];
  stacks: BarStack[];
  /** Formats a value for the axis and tooltip ("3.5 hours"). */
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  labels: string[];
  title: (i: number) => string;
  height?: number;
  /** Totals of the previous period, drawn as a short line per bar. */
  previous?: number[] | null;
  previousLabel?: string;
  label: string;
}

const BAR = { top: 12, right: 8, bottom: 24, left: 40 };

export function BarChart({ edges, stacks, format, axisFormat = format, labels, title, height = 220, previous, previousLabel, label }: BarChartProps) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = edges.length - 1;
  const innerW = Math.max(10, width - BAR.left - BAR.right);
  const innerH = height - BAR.top - BAR.bottom;
  const totalsPer = Array.from({ length: n }, (_, i) => stacks.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const top = Math.max(0, ...totalsPer, ...(previous ?? []));
  const ticksY = niceTicks(0, top || 1, 4);
  const yMax = ticksY.at(-1)!;
  const sy = (v: number) => BAR.top + innerH - (v / yMax) * innerH;
  const slot = innerW / Math.max(1, n);
  const barW = Math.max(2, Math.min(24, slot * 0.64));
  const bx = (i: number) => BAR.left + slot * i + (slot - barW) / 2;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 34))));

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setActive((i) => Math.max(0, Math.min(n - 1, (i ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
    } else if (e.key === 'Escape') setActive(null);
  };

  /** A segment; the top one of a bar gets the 4px rounded data end. */
  const segment = (x: number, yTop: number, h: number, rounded: boolean) => {
    if (h <= 0) return '';
    const r = rounded ? Math.min(4, barW / 2, h) : 0;
    return `M${x},${yTop + h}V${yTop + r}${r ? `Q${x},${yTop} ${x + r},${yTop}` : ''}H${x + barW - r}${r ? `Q${x + barW},${yTop} ${x + barW},${yTop + r}` : ''}V${yTop + h}Z`;
  };

  return (
    <div className="viz" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} onKeyDown={onKey} onBlur={() => setActive(null)}>
          {ticksY.map((t) => (
            <g key={t}>
              <line className="viz-grid" x1={BAR.left} x2={BAR.left + innerW} y1={sy(t)} y2={sy(t)} />
              <text className="viz-axis-label" x={BAR.left - 8} y={sy(t)} dy="0.32em" textAnchor="end">
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {Array.from({ length: n }, (_, i) => {
            let cum = 0;
            const visible = stacks.map((s) => s.values[i] ?? 0);
            const lastNonZero = visible.reduce((last, v, k) => (v > 0 ? k : last), -1);
            return (
              <g key={i} className={active !== null && active !== i ? 'viz-dim' : undefined}>
                {stacks.map((s, k) => {
                  const v = visible[k]!;
                  if (v <= 0) return null;
                  const yBottom = sy(cum);
                  cum += v;
                  const yTop = sy(cum);
                  // 2px of surface between stacked segments.
                  const h = yBottom - yTop - (k > 0 && cum - v > 0 ? 2 : 0);
                  return <path key={s.key} d={segment(bx(i), yTop, h, k === lastNonZero)} fill={s.color} />;
                })}
                {previous && previous[i] !== undefined && previous[i]! > 0 && (
                  <line className="viz-previous" x1={bx(i) - 3} x2={bx(i) + barW + 3} y1={sy(previous[i]!)} y2={sy(previous[i]!)} />
                )}
              </g>
            );
          })}
          <line className="viz-baseline" x1={BAR.left} x2={BAR.left + innerW} y1={BAR.top + innerH} y2={BAR.top + innerH} />
          {labels.map((l, i) =>
            i % every === 0 ? (
              <text key={i} className="viz-axis-label" x={bx(i) + barW / 2} y={height - 6} textAnchor="middle">
                {l}
              </text>
            ) : null,
          )}
          {Array.from({ length: n }, (_, i) => (
            <rect
              key={i}
              className="viz-hit"
              x={BAR.left + slot * i}
              y={0}
              width={slot}
              height={height}
              fill="transparent"
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
            />
          ))}
        </svg>
      )}
      {active !== null && width > 0 && (
        <Tooltip
          x={bx(active) + barW / 2}
          y={BAR.top}
          width={width}
          title={title(active)}
          rows={[
            ...stacks
              .filter((s) => (s.values[active] ?? 0) > 0)
              .reverse()
              .map((s) => ({ color: s.color, label: s.label, value: format(s.values[active]!) })),
            ...(stacks.length > 1 ? [{ label: t('insights.chart.total'), value: format(totalsPer[active]!) }] : []),
            ...(previous && previous[active] !== undefined
              ? [{ label: previousLabel ?? t('insights.chart.previousPeriod'), value: format(previous[active]!) }]
              : []),
          ]}
          footer={totalsPer[active] === 0 ? t('insights.chart.nothing') : undefined}
        />
      )}
    </div>
  );
}

// --- heatmap (weekday × hour) ----------------------------------------------------------

const RAMP = 6;

export function Heatmap({ values, format, label, legend }: { values: number[]; format: (v: number) => string; label: string; legend: string }) {
  const t = useT();
  const shortDays = weekdayNames('short');
  const longDays = weekdayNames('long');
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const left = 28;
  const gap = 2;
  const cell = Math.max(6, Math.floor((width - left - gap * 23) / 24));
  const rowH = Math.min(22, Math.max(12, cell));
  const height = 7 * (rowH + gap) + 20;
  const max = Math.max(0, ...values);
  const step = (v: number) => (v <= 0 || max <= 0 ? 0 : Math.min(RAMP, Math.ceil((v / max) * RAMP)));
  const x = (h: number) => left + h * (cell + gap);
  const y = (d: number) => d * (rowH + gap);

  return (
    <div className="viz viz--heatmap" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label}>
          {shortDays.map((d, i) => (
            <text key={i} className="viz-axis-label" x={0} y={y(i) + rowH / 2} dy="0.32em">
              {d}
            </text>
          ))}
          {values.map((v, i) => {
            const d = Math.floor(i / 24);
            const h = i % 24;
            return (
              <rect
                key={i}
                x={x(h)}
                y={y(d)}
                width={cell}
                height={rowH}
                rx={3}
                fill={`var(--seq-${step(v)})`}
                className={active === i ? 'viz-cell is-active' : 'viz-cell'}
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
              />
            );
          })}
          {[0, 6, 12, 18].map((h) => (
            <text key={h} className="viz-axis-label" x={x(h)} y={height - 4}>
              {String(h).padStart(2, '0')}:00
            </text>
          ))}
        </svg>
      )}
      {active !== null && width > 0 && (
        <Tooltip
          x={x(active % 24) + cell / 2}
          y={y(Math.floor(active / 24)) + rowH + 4}
          width={width}
          title={`${longDays[Math.floor(active / 24)]!.replace(/^./, (c) => c.toUpperCase())} ${String(active % 24).padStart(2, '0')}:00–${String(((active % 24) + 1) % 24).padStart(2, '0')}:00`}
          rows={[{ label: legend, value: format(values[active]!) }]}
        />
      )}
      <div className="viz-ramp" aria-hidden="true">
        <span>{t('insights.chart.less')}</span>
        {Array.from({ length: RAMP + 1 }, (_, i) => (
          <i key={i} style={{ background: `var(--seq-${i})` }} />
        ))}
        <span>{t('insights.chart.more')}</span>
        <span className="viz-ramp__max">{t('insights.chart.max', { value: format(max) })}</span>
      </div>
    </div>
  );
}

// --- scatter with a trend line ---------------------------------------------------------

export function Scatter({
  points,
  fit,
  xLabel,
  yLabel,
  formatX,
  formatY,
  title,
  color,
  label,
  height = 240,
}: {
  points: Array<{ x: number; y: number; i: number }>;
  fit: LinearFit | null;
  xLabel: string;
  yLabel: string;
  formatX: (v: number) => string;
  formatY: (v: number) => string;
  title: (i: number) => string;
  color: string;
  label: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const m = { top: 12, right: 12, bottom: 40, left: 44 };
  const innerW = Math.max(10, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const xs = niceTicks(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)), 5);
  const ys = niceTicks(0, Math.max(1, ...points.map((p) => p.y)), 4);
  const sx = (v: number) => m.left + ((v - xs[0]!) / (xs.at(-1)! - xs[0]!)) * innerW;
  const sy = (v: number) => m.top + innerH - ((v - ys[0]!) / (ys.at(-1)! - ys[0]!)) * innerH;
  const clamp = (v: number) => Math.max(ys[0]!, Math.min(ys.at(-1)!, v));

  return (
    <div className="viz" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label}>
          {ys.map((t) => (
            <g key={t}>
              <line className="viz-grid" x1={m.left} x2={m.left + innerW} y1={sy(t)} y2={sy(t)} />
              <text className="viz-axis-label" x={m.left - 8} y={sy(t)} dy="0.32em" textAnchor="end">
                {formatY(t)}
              </text>
            </g>
          ))}
          {xs.map((t) => (
            <text key={t} className="viz-axis-label" x={sx(t)} y={m.top + innerH + 16} textAnchor="middle">
              {formatX(t)}
            </text>
          ))}
          <text className="viz-axis-title" x={m.left + innerW / 2} y={height - 4} textAnchor="middle">
            {xLabel}
          </text>
          <text className="viz-axis-title" x={-(m.top + innerH / 2)} y={12} transform="rotate(-90)" textAnchor="middle">
            {yLabel}
          </text>
          <line className="viz-baseline" x1={m.left} x2={m.left + innerW} y1={m.top + innerH} y2={m.top + innerH} />
          {fit && (
            <line
              className="viz-fit"
              x1={sx(xs[0]!)}
              x2={sx(xs.at(-1)!)}
              y1={sy(clamp(fit.intercept + fit.slope * xs[0]!))}
              y2={sy(clamp(fit.intercept + fit.slope * xs.at(-1)!))}
            />
          )}
          {points.map((p, k) => (
            <circle
              key={k}
              className={`viz-dot${active === k ? ' is-active' : ''}`}
              cx={sx(p.x)}
              cy={sy(p.y)}
              r={active === k ? 6 : 4.5}
              fill={color}
              onPointerEnter={() => setActive(k)}
              onPointerDown={() => setActive(k)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
            />
          ))}
        </svg>
      )}
      {active !== null && points[active] && width > 0 && (
        <Tooltip
          x={sx(points[active]!.x)}
          y={Math.max(0, sy(points[active]!.y) - 30)}
          width={width}
          title={title(points[active]!.i)}
          rows={[
            { label: xLabel, value: formatX(points[active]!.x) },
            { label: yLabel, value: formatY(points[active]!.y) },
          ]}
        />
      )}
    </div>
  );
}

// --- horizontal bar list -----------------------------------------------------------------

export function BarList({
  items,
  format,
  color = 'var(--viz-1)',
  label,
}: {
  items: Array<{ key: string; label: string; value: number; sub?: string; color?: string }>;
  format: (v: number) => string;
  color?: string;
  label: string;
}) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul className="viz-barlist" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className="viz-barlist__row">
          <span className="viz-barlist__label">
            {item.label}
            {item.sub && <small>{item.sub}</small>}
          </span>
          <span className="viz-barlist__track" aria-hidden="true">
            <span className="viz-barlist__bar" style={{ width: `${max > 0 ? Math.max(1.5, (item.value / max) * 100) : 0}%`, background: item.color ?? color }} />
          </span>
          <span className="viz-barlist__value">{format(item.value)}</span>
        </li>
      ))}
    </ul>
  );
}

// --- sparkline and stat tile ----------------------------------------------------------------

export function Sparkline({ values, color = 'var(--viz-1)' }: { values: Array<number | null>; color?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = 30;
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return <div className="viz-spark" ref={ref} style={{ height }} />;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const sx = (i: number) => 1 + (i / Math.max(1, values.length - 1)) * (width - 2);
  const sy = (v: number) => (max === min ? height / 2 : 2 + (1 - (v - min) / (max - min)) * (height - 4));
  let d = '';
  let open = false;
  values.forEach((v, i) => {
    if (v === null) {
      open = false;
      return;
    }
    d += `${open ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
    open = true;
  });
  return (
    <div className="viz-spark" ref={ref} style={{ height }} aria-hidden="true">
      {width > 0 && (
        <svg width={width} height={height}>
          <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
}

export function StatTile({
  label,
  value,
  unit,
  delta,
  spark,
  icon,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  delta?: { text: string; direction: 'up' | 'down' | 'flat' } | null;
  spark?: Array<number | null>;
  icon?: Parameters<typeof Icon>[0]['name'];
  note?: string;
}) {
  return (
    <div className="stat-tile">
      <div className="stat-tile__label">
        {icon && <Icon name={icon} size={16} />}
        {label}
      </div>
      <div className="stat-tile__value">
        {value}
        {unit && <span className="stat-tile__unit">{unit}</span>}
      </div>
      {delta ? (
        <div className="stat-tile__delta">
          <Icon name={delta.direction === 'up' ? 'trendUp' : delta.direction === 'down' ? 'trendDown' : 'trendFlat'} size={14} />
          {delta.text}
        </div>
      ) : (
        note && <div className="stat-tile__delta">{note}</div>
      )}
      {spark && <Sparkline values={spark} />}
    </div>
  );
}

// --- card with a table twin ------------------------------------------------------------------

export interface TableColumn {
  label: string;
  numeric?: boolean;
}

export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  children,
  wide,
  filename,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: ReactNode;
  table?: { columns: TableColumn[]; rows: Array<Array<string | number | null>>; format?: (v: number, column: number) => string };
  children: ReactNode;
  wide?: boolean;
  filename?: string;
}) {
  const t = useT();
  const [asTable, setAsTable] = useState(false);
  const download = () => {
    if (!table) return;
    const blob = new Blob(['﻿', toCsv(table.columns, table.rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className={`insight-card${wide ? ' insight-card--wide' : ''}`}>
      <header className="insight-card__header">
        <div>
          <h3 className="insight-card__title">{title}</h3>
          {subtitle && <p className="insight-card__subtitle">{subtitle}</p>}
        </div>
        {table && (
          <div className="insight-card__actions">
            {asTable && (
              <button type="button" className="viz-action" onClick={download} aria-label={t('insights.chart.downloadLabel', { title })} title={t('insights.chart.download')}>
                <Icon name="download" size={16} />
              </button>
            )}
            <button
              type="button"
              className={`viz-action${asTable ? ' is-on' : ''}`}
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
              title={asTable ? t('insights.chart.showChart') : t('insights.chart.showTable')}
            >
              <Icon name={asTable ? 'chart' : 'table'} size={16} />
              <span>{asTable ? t('insights.chart.chart') : t('insights.chart.table')}</span>
            </button>
          </div>
        )}
      </header>
      {asTable && table ? (
        <div className="viz-table-wrap">
          <table className="viz-table">
            <thead>
              <tr>
                {table.columns.map((c, i) => (
                  <th key={i} className={c.numeric ? 'is-num' : undefined} scope="col">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((v, i) => (
                    <td key={i} className={table.columns[i]?.numeric ? 'is-num' : undefined}>
                      {v === null ? '–' : typeof v === 'number' ? (table.format ? table.format(v, i) : formatNumber(v)) : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {legend}
          {children}
        </>
      )}
    </section>
  );
}
