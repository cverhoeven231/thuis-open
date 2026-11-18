/**
 * The categories of the Insights screen: an overview with the key numbers and
 * observations, then climate, heating, light, music, the vacuum, the weather
 * and the devices themselves (batteries, reachability).
 */
import type { HistoryInsights, InsightActivity, InsightNumber } from '@thuis/shared';
import { Icon, type IconName } from '../../components/Icon';
import { t as translate, useT, type TKey } from '../../i18n';
import { clockOptions, dateFormat, formatNumber, formatTemp, weekdayNames } from '../../lib/format';
import { conditionLabel, isWeatherCondition } from '../../lib/weather';
import {
  activityOf,
  byRoom,
  change,
  deviceName,
  extremes,
  formatChange,
  heatingVsOutdoor,
  hoursText,
  indoorMean,
  kindNoun,
  linearFit,
  meanOf,
  observations,
  OUTDOOR_COLOR,
  peaks,
  perStep,
  roomColor,
  roomHumidity,
  roomName,
  roomTemperatures,
  slotColor,
  totals,
  weatherSeries,
  weekPattern,
} from './analysis';
import { BarChart, BarList, ChartCard, Heatmap, Legend, LineChart, Scatter, StatTile, useHidden, type BarStack, type LineSeries } from './charts';
import { axisTicks, comparedWith, stepLabel, stepTitle, type Period } from './period';

export interface ViewProps {
  data: HistoryInsights;
  previous: HistoryInsights | null;
  period: Period;
  /** Show the previous period in the charts too. */
  compare: boolean;
}

// --- shared helpers ------------------------------------------------------------------

const shortHours = (h: number) =>
  h === 0
    ? '0'
    : h < 1
      ? translate('time.minutesShort', { n: Math.round(h * 60) })
      : translate('time.hoursShort', { n: formatNumber(h, h < 10 && !Number.isInteger(h) ? 1 : 0) });
const dateTime = { format: (d: Date) => dateFormat({ weekday: 'short', day: 'numeric', month: 'short', ...clockOptions() }).format(d) };
const minutesText = (n: number) => translate('time.minutes', { n });
const squareMetres = (n: number) => `${formatNumber(n, 0)} m²`;

function axesOf(data: HistoryInsights, period: Period) {
  return {
    ticks: axisTicks(period, data.points),
    pointTitle: (i: number) => stepTitle(data.resolution, data.points[i]!, data.points[i + 1]!),
    bucketTitle: (i: number) => stepTitle(data.bucket, data.buckets[i]!, data.buckets[i + 1]!),
    bucketLabels: data.buckets.slice(0, -1).map((b) => stepLabel(data.bucket, b, period.kind)),
    buckets: data.buckets.length - 1,
  };
}

/** The same series in the previous period, index by index. */
function previousOf(prev: HistoryInsights | null, n: InsightNumber, length: number): Array<number | null> | null {
  const match = prev?.numbers.find((p) => p.entityId === n.entityId && p.field === n.field);
  if (!match) return null;
  return Array.from({ length }, (_, i) => match.mean[i] ?? null);
}

function deltaOf(current: number | null, previous: number | null | undefined, mode: 'relative' | 'absolute', unit = '', period: Period) {
  const c = change(current, previous);
  if (!c) return null;
  const text = formatChange(c, mode, unit);
  return { text: translate('insights.delta', { change: text, against: comparedWith(period) }), direction: (Math.abs(c.abs) < 1e-9 ? 'flat' : c.abs > 0 ? 'up' : 'down') as 'up' | 'down' | 'flat' };
}

function Empty({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <div className="insight-empty">
      <Icon name={icon} size={22} />
      <p>{children}</p>
    </div>
  );
}

/** A line chart with toggleable series, a legend, and (when comparing) the previous period dashed. */
function SeriesChart({
  title,
  subtitle,
  data,
  previous,
  period,
  compare,
  series,
  unit,
  digits = 1,
  band,
  zero,
  height,
  wide = true,
}: ViewProps & {
  title: string;
  subtitle?: string;
  series: Array<{ key: string; label: string; color: string; number: InsightNumber }>;
  unit: string;
  digits?: number;
  band?: { from: number; to: number; label: string };
  zero?: boolean;
  height?: number;
  wide?: boolean;
}) {
  const t = useT();
  const [hidden, toggle] = useHidden();
  const { ticks, pointTitle } = axesOf(data, period);
  const n = data.points.length - 1;
  const visible = series.filter((s) => !hidden.has(s.key));
  const lines: LineSeries[] = visible.map((s) => ({ key: s.key, label: s.label, color: s.color, values: s.number.mean, min: s.number.min, max: s.number.max }));
  if (compare && previous)
    for (const s of visible) {
      const values = previousOf(previous, s.number, n);
      if (values) lines.push({ key: `${s.key}-prev`, label: `${s.label}, ${comparedWith(period)}`, color: s.color, values, dashed: true });
    }
  const keys = series.map((s) => s.key);
  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      wide={wide}
      legend={
        series.length > 1 || compare ? (
          <Legend
            items={[
              ...series.map((s) => ({ key: s.key, label: s.label, color: s.color })),
              ...(compare && previous ? [{ key: '__prev', label: comparedWith(period).replace(/^./, (c) => c.toUpperCase()), color: 'var(--ink-3)', dashed: true }] : []),
            ]}
            hidden={hidden}
            onToggle={(key) => key !== '__prev' && toggle(key, keys)}
          />
        ) : undefined
      }
      table={{
        columns: [
          { label: t('insights.table.period') },
          ...series.flatMap((s) => [
            { label: t('insights.table.avgOf', { label: s.label }), numeric: true },
            { label: t('insights.table.min'), numeric: true },
            { label: t('insights.table.max'), numeric: true },
          ]),
        ],
        rows: Array.from({ length: n }, (_, i) => [pointTitle(i), ...series.flatMap((s) => [s.number.mean[i] ?? null, s.number.min[i] ?? null, s.number.max[i] ?? null])]).filter((row) =>
          row.slice(1).some((v) => v !== null),
        ),
        format: (v) => formatNumber(v, digits === 0 ? 0 : 1),
      }}
    >
      <LineChart
        edges={data.points}
        series={lines}
        unit={unit}
        digits={digits}
        ticks={ticks}
        title={pointTitle}
        band={band}
        showRange={visible.length === 1}
        zero={zero}
        height={height}
        label={`${title}: ${series.map((s) => s.label).join(', ')}`}
      />
    </ChartCard>
  );
}

/** Stacked hours per bucket (devices grouped per room), with the previous period's totals as marks. */
function HoursByRoom({ title, subtitle, list, data, previous, period, compare }: ViewProps & { title: string; subtitle?: string; list: InsightActivity[] }) {
  const t = useT();
  const totalAgainst = t('insights.chart.totalAgainst', { against: comparedWith(period) });
  const { bucketLabels, bucketTitle, buckets } = axesOf(data, period);
  const groups = byRoom(list, buckets);
  const stacks: BarStack[] = groups.map((g) => ({ key: g.room ?? 'none', label: roomName(g.room), color: roomColor(g.room), values: g.hours }));
  const before = compare && previous ? totals(activityOf(previous, list[0]!.kind), previous.buckets.length - 1).perBucket : null;
  const prevTotals = before ? Array.from({ length: buckets }, (_, i) => before[i] ?? 0) : null;
  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      wide
      legend={
        <Legend
          shape="square"
          items={[
            ...stacks.map((s) => ({ key: s.key, label: s.label, color: s.color })),
            ...(prevTotals ? [{ key: 'prev', label: totalAgainst, color: 'var(--ink-2)' }] : []),
          ]}
        />
      }
      table={{
        columns: [{ label: t('insights.table.period') }, ...stacks.map((s) => ({ label: s.label, numeric: true })), { label: t('insights.chart.total'), numeric: true }],
        rows: Array.from({ length: buckets }, (_, i) => [bucketTitle(i), ...stacks.map((s) => s.values[i] ?? 0), stacks.reduce((a, s) => a + (s.values[i] ?? 0), 0)]),
        format: (v) => formatNumber(v, 1),
      }}
    >
      <BarChart
        edges={data.buckets}
        stacks={stacks}
        format={hoursText}
        axisFormat={shortHours}
        labels={bucketLabels}
        title={bucketTitle}
        previous={prevTotals}
        previousLabel={totalAgainst}
        label={title}
      />
    </ChartCard>
  );
}

/**
 * When devices are on, per weekday and hour. `units` is a plural text with {n}
 * ("{n} lights"), `legend` what the colour stands for when there are several.
 */
function WeekPattern({ title, subtitle, list, data, units, legend }: { title: string; subtitle: string; list: InsightActivity[]; data: HistoryInsights; units?: TKey; legend?: string }) {
  const t = useT();
  const pattern = weekPattern(list, data.weekHours);
  const format = (v: number) =>
    list.length === 1 || !units ? t('insights.shareOfTime', { pct: Math.round(v * 100) }) : t(units, { count: v, n: formatNumber(v, 1) });
  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      table={{
        columns: [{ label: t('insights.table.day') }, ...Array.from({ length: 24 }, (_, h) => ({ label: `${h}`, numeric: true }))],
        rows: weekdayNames('long').map((d, w) => [d, ...pattern.slice(w * 24, w * 24 + 24).map((v) => Math.round(v * 100) / 100)]),
        format: (v) => formatNumber(v, 1),
      }}
    >
      <Heatmap values={pattern} format={format} label={title} legend={list.length === 1 || !legend ? t('insights.on') : legend} />
    </ChartCard>
  );
}

/** Values up to the bucket still running (half a day would look like a drop in a sparkline). */
function settled(values: number[], data: HistoryInsights): number[] {
  const now = Date.now() / 1000;
  const running = data.buckets.findIndex((start, i) => i < data.buckets.length - 1 && start <= now && now < data.buckets[i + 1]!);
  return running === -1 ? values : values.slice(0, running);
}

function Tiles({ children }: { children: React.ReactNode }) {
  return <div className="stat-tiles">{children}</div>;
}

// --- Overzicht ------------------------------------------------------------------------

export function OverviewView(props: ViewProps) {
  const t = useT();
  const { data, previous, period } = props;
  const { buckets } = axesOf(data, period);
  const indoor = indoorMean(data.numbers);
  const indoorPrev = previous ? indoorMean(previous.numbers) : [];
  const outdoor = weatherSeries(data.numbers, 'temperature');
  const outdoorPrev = previous ? weatherSeries(previous.numbers, 'temperature') : undefined;
  const sumOf = (d: HistoryInsights | null, kind: InsightActivity['kind']) => (d ? totals(activityOf(d, kind), d.buckets.length - 1) : null);
  const heating = sumOf(data, 'heating')!;
  const lights = sumOf(data, 'light')!;
  const music = sumOf(data, 'music')!;
  const cleaning = sumOf(data, 'cleaning')!;
  const notes = observations(data, previous, period);
  const rooms = roomTemperatures(data.numbers);
  const humidity = roomHumidity(data.numbers);

  const tableRooms = [...new Set([...rooms.map((r) => r.room), ...humidity.map((h) => h.room), ...data.activity.map((a) => a.room).filter((r) => r !== null)])];
  const roomHours = (kind: InsightActivity['kind'], room: string) => {
    const list = activityOf(data, kind).filter((a) => a.room === room);
    return list.length ? list.reduce((a, b) => a + b.totalHours, 0) : null;
  };

  return (
    <div className="insight-grid">
      <Tiles>
        {indoor.length > 0 && (
          <StatTile
            icon="home"
            label={t('insights.overview.indoor')}
            value={formatTemp(meanOf(indoor))}
            delta={deltaOf(meanOf(indoor), meanOf(indoorPrev), 'absolute', '°', period)}
            spark={indoor}
          />
        )}
        {outdoor && (
          <StatTile
            icon="cloudSun"
            label={t('insights.overview.outdoor')}
            value={formatTemp(meanOf(outdoor.mean))}
            delta={deltaOf(meanOf(outdoor.mean), outdoorPrev ? meanOf(outdoorPrev.mean) : null, 'absolute', '°', period)}
            spark={outdoor.mean}
          />
        )}
        {activityOf(data, 'heating').length > 0 && (
          <StatTile
            icon="flame"
            label={t('insights.overview.heating')}
            value={hoursText(heating.hours)}
            delta={deltaOf(heating.hours, sumOf(previous, 'heating')?.hours, 'relative', t('insights.unitHours'), period)}
            spark={settled(heating.perBucket, data)}
          />
        )}
        {activityOf(data, 'light').length > 0 && (
          <StatTile
            icon="bulb"
            label={t('insights.lights.hours')}
            value={hoursText(lights.hours)}
            delta={deltaOf(lights.hours, sumOf(previous, 'light')?.hours, 'relative', t('insights.unitHours'), period)}
            spark={settled(lights.perBucket, data)}
          />
        )}
        {activityOf(data, 'music').length > 0 && (
          <StatTile
            icon="music"
            label={t('insights.overview.music')}
            value={hoursText(music.hours)}
            delta={deltaOf(music.hours, sumOf(previous, 'music')?.hours, 'relative', t('insights.unitHours'), period)}
            spark={settled(music.perBucket, data)}
          />
        )}
        {data.vacuum && (
          <StatTile
            icon="vacuum"
            label={t('insights.vacuum.runs')}
            value={String(data.vacuum.runs.length)}
            delta={deltaOf(data.vacuum.runs.length, previous?.vacuum?.runs.length, 'absolute', '', period)}
            spark={settled(cleaning.perBucket, data)}
          />
        )}
      </Tiles>

      <section className="insight-card insight-card--wide insight-notes">
        <header className="insight-card__header">
          <h3 className="insight-card__title">{t('insights.overview.notes')}</h3>
        </header>
        {notes.length ? (
          <ul className="insight-notes__list">
            {notes.map((n, i) => (
              <li key={i}>
                <Icon name={n.icon} size={18} />
                <span>{n.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="insight-card__subtitle">{t('insights.overview.notEnough')}</p>
        )}
      </section>

      {(rooms.length > 0 || outdoor) && (
        <SeriesChart
          {...props}
          title={t('insights.overview.temperature')}
          subtitle={t('insights.overview.temperatureSubtitle')}
          unit="°"
          series={[
            ...rooms.map((r) => ({ key: r.room, label: roomName(r.room), color: roomColor(r.room), number: r.series })),
            ...(outdoor ? [{ key: 'buiten', label: t('insights.outside'), color: OUTDOOR_COLOR, number: outdoor }] : []),
          ]}
        />
      )}

      {tableRooms.length > 0 && (
        <ChartCard title={t('insights.overview.perRoom')} subtitle={t('insights.overview.perRoomSubtitle')} wide>
          <div className="viz-table-wrap">
            <table className="viz-table">
              <thead>
                <tr>
                  <th scope="col">{t('common.room')}</th>
                  <th scope="col" className="is-num">
                    {t('insights.table.temperature')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.table.humidity')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.table.heated')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.table.lightsOn')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.overview.music')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {tableRooms.map((room) => {
                  const t = rooms.find((r) => r.room === room);
                  const h = humidity.find((x) => x.room === room);
                  const cell = (v: number | null) => (v === null ? '–' : hoursText(v));
                  return (
                    <tr key={room}>
                      <td>
                        <span className="viz-swatch viz-swatch--square" style={{ color: roomColor(room) }} /> {roomName(room)}
                      </td>
                      <td className="is-num">{t ? formatTemp(meanOf(t.series.mean)) : '–'}</td>
                      <td className="is-num">{h ? `${formatNumber(meanOf(h.series.mean) ?? 0, 0)}%` : '–'}</td>
                      <td className="is-num">{cell(roomHours('heating', room))}</td>
                      <td className="is-num">{cell(roomHours('light', room))}</td>
                      <td className="is-num">{cell(roomHours('music', room))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}
      {buckets === 0 && <Empty icon="chart">{t('insights.overview.empty')}</Empty>}
    </div>
  );
}

// --- Klimaat --------------------------------------------------------------------------

export function ClimateView(props: ViewProps) {
  const t = useT();
  const { data } = props;
  const rooms = roomTemperatures(data.numbers);
  const humidity = roomHumidity(data.numbers);
  const [hidden, toggle] = useHidden();
  if (!rooms.length && !humidity.length) return <Empty icon="thermo">{t('insights.climate.empty')}</Empty>;
  const hourEdges = Array.from({ length: 25 }, (_, h) => h * 3600);
  const hourTicks = [0, 6, 12, 18, 24].map((h) => ({ at: h * 3600, label: `${String(h % 24).padStart(2, '0')}:00` }));
  const visible = rooms.filter((r) => !hidden.has(r.room));

  return (
    <div className="insight-grid">
      {rooms.length > 0 && (
        <SeriesChart
          {...props}
          title={t('insights.climate.temperature')}
          subtitle={
            rooms.some((r) => r.source === 'thermostat')
              ? `${t('insights.climate.temperatureSubtitle')}. ${t('insights.climate.byThermostat', {
                  rooms: rooms
                    .filter((r) => r.source === 'thermostat')
                    .map((r) => roomName(r.room))
                    .join(', '),
                })}`
              : t('insights.climate.temperatureSubtitle')
          }
          unit="°"
          series={rooms.map((r) => ({ key: r.room, label: roomName(r.room), color: roomColor(r.room), number: r.series }))}
        />
      )}
      {humidity.length > 0 && (
        <SeriesChart
          {...props}
          title={t('insights.climate.humidity')}
          subtitle={t('insights.climate.humiditySubtitle')}
          unit="%"
          digits={0}
          band={{ from: 40, to: 60, label: '40–60%' }}
          series={humidity.map((h) => ({ key: h.room, label: roomName(h.room), color: roomColor(h.room), number: h.series }))}
        />
      )}
      {rooms.length > 0 && (
        <ChartCard
          title={t('insights.climate.daily')}
          subtitle={t('insights.climate.dailySubtitle')}
          wide
          legend={
            rooms.length > 1 ? (
              <Legend
                items={rooms.map((r) => ({ key: r.room, label: roomName(r.room), color: roomColor(r.room) }))}
                hidden={hidden}
                onToggle={(k) => toggle(k, rooms.map((r) => r.room))}
              />
            ) : undefined
          }
          table={{
            columns: [{ label: t('insights.table.hour') }, ...rooms.map((r) => ({ label: roomName(r.room), numeric: true }))],
            rows: Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, '0')}:00`, ...rooms.map((r) => r.series.byHour[h] ?? null)]),
          }}
        >
          <LineChart
            edges={hourEdges}
            series={visible.map((r) => ({ key: r.room, label: roomName(r.room), color: roomColor(r.room), values: r.series.byHour }))}
            unit="°"
            ticks={hourTicks}
            title={(h) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`}
            label={t('insights.climate.dailyLabel')}
          />
        </ChartCard>
      )}
      <ChartCard title={t('insights.climate.compared')} subtitle={t('insights.wholePeriod')} wide>
        <div className="viz-table-wrap">
          <table className="viz-table">
            <thead>
              <tr>
                <th scope="col">{t('common.room')}</th>
                <th scope="col" className="is-num">
                  {t('insights.table.average')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.lowest')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.highest')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.humidityAvg')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.humidityMax')}
                </th>
              </tr>
            </thead>
            <tbody>
              {[...new Set([...rooms.map((r) => r.room), ...humidity.map((h) => h.room)])].map((room) => {
                const t = rooms.find((r) => r.room === room)?.series;
                const h = humidity.find((x) => x.room === room)?.series;
                const lo = t ? extremes(t.min) : null;
                const hi = t ? extremes(t.max) : null;
                const hum = h ? extremes(h.max) : null;
                return (
                  <tr key={room}>
                    <td>
                      <span className="viz-swatch viz-swatch--square" style={{ color: roomColor(room) }} /> {roomName(room)}
                    </td>
                    <td className="is-num">{t ? formatTemp(meanOf(t.mean)) : '–'}</td>
                    <td className="is-num">{lo ? formatTemp(lo.min) : '–'}</td>
                    <td className="is-num">{hi ? formatTemp(hi.max) : '–'}</td>
                    <td className="is-num">{h ? `${formatNumber(meanOf(h.mean) ?? 0, 0)}%` : '–'}</td>
                    <td className="is-num">{hum ? `${formatNumber(hum.max, 0)}%` : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}

// --- Verwarming -----------------------------------------------------------------------

export function HeatingView(props: ViewProps) {
  const t = useT();
  const { data, previous, period } = props;
  const list = activityOf(data, 'heating');
  if (!list.length) return <Empty icon="flame">{t('insights.heating.empty')}</Empty>;
  const { buckets, bucketTitle } = axesOf(data, period);
  const total = totals(list, buckets);
  const before = previous ? totals(activityOf(previous, 'heating'), previous.buckets.length - 1) : null;
  const points = heatingVsOutdoor(data);
  const fit = linearFit(points);
  const per = perStep(data.bucket);
  const periodHours = data.weekHours.reduce((a, b) => a + b, 0);
  const thermostats = data.numbers.filter((n) => n.role === 'thermostat' && n.field === 'current_temperature');
  const rooms = roomTemperatures(data.numbers);

  return (
    <div className="insight-grid">
      <Tiles>
        <StatTile
          icon="flame"
          label={t('insights.heating.total')}
          value={hoursText(total.hours)}
          delta={deltaOf(total.hours, before?.hours, 'relative', t('insights.unitHours'), period)}
          spark={settled(total.perBucket, data)}
        />
        <StatTile icon="refresh" label={t('insights.timesStarted')} value={String(total.starts)} delta={deltaOf(total.starts, before?.starts, 'relative', '', period)} />
        <StatTile
          icon="target"
          label={t('insights.averagePerTime')}
          value={total.starts ? hoursText(total.hours / total.starts) : '–'}
          note={t('insights.heating.perTimeNote')}
        />
        {periodHours > 0 && (
          <StatTile
            icon="grid"
            label={t('insights.table.share')}
            value={`${formatNumber((total.hours / list.length / periodHours) * 100, 0)}%`}
            note={t('insights.heating.shareNote')}
          />
        )}
      </Tiles>
      <HoursByRoom {...props} title={t('insights.heating.hours')} subtitle={t('insights.heating.hoursSubtitle')} list={list} />
      <WeekPattern
        title={t('insights.heating.when')}
        subtitle={t('insights.perWeekdayHourWhole')}
        list={list}
        data={data}
        units="insights.units.thermostats"
        legend={t('insights.heating.legend')}
      />
      {points.length >= 4 && (
        <ChartCard
          title={t('insights.heating.weather')}
          subtitle={
            fit
              ? fit.slope < 0
                ? t('insights.heating.fit', { hours: hoursText(Math.abs(fit.slope)), per, pct: Math.round(fit.r2 * 100) })
                : t('insights.heating.noFit', { pct: Math.round(fit.r2 * 100) })
              : t('insights.heating.noSpread')
          }
          table={{
            columns: [
              { label: t('insights.table.period') },
              { label: t('insights.heating.outdoorColumn'), numeric: true },
              { label: t('insights.heating.heatedColumn'), numeric: true },
            ],
            rows: points.map((p) => [bucketTitle(p.i), Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]),
          }}
        >
          <Scatter
            points={points}
            fit={fit}
            xLabel={t('insights.overview.outdoor')}
            yLabel={t('insights.heating.hoursPer', { per })}
            formatX={(v) => `${formatNumber(v, Number.isInteger(v) ? 0 : 1)}°`}
            formatY={shortHours}
            title={bucketTitle}
            color="var(--viz-2)"
            label={t('insights.heating.scatterLabel')}
          />
        </ChartCard>
      )}
      {thermostats.map((th) => {
        const target = data.numbers.find((n) => n.entityId === th.entityId && n.field === 'target_temperature');
        const room = rooms.find((r) => r.room === th.room && r.source === 'sensor');
        const measured = room?.series ?? th;
        return (
          <SeriesChart
            key={th.entityId}
            {...props}
            compare={false}
            wide={false}
            height={180}
            title={t('insights.heating.measuredAndTarget', { room: roomName(th.room) })}
            subtitle={`${room ? t('insights.heating.byRoomSensor') : t('insights.heating.byThermostat')}${data.resolution === 'hour' ? '' : t(`insights.heating.averages.${data.resolution}` as TKey)}`}
            unit="°"
            series={[
              { key: 'gemeten', label: t('insights.heating.measured'), color: roomColor(th.room), number: measured },
              ...(target ? [{ key: 'doel', label: t('insights.heating.target'), color: OUTDOOR_COLOR, number: target }] : []),
            ]}
          />
        );
      })}
      <ChartCard title={t('insights.heating.perThermostat')} wide>
        <div className="viz-table-wrap">
          <table className="viz-table">
            <thead>
              <tr>
                <th scope="col">{t('insights.kind.heating')}</th>
                <th scope="col" className="is-num">
                  {t('insights.table.heated')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.times')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.avgPerTime')}
                </th>
                <th scope="col" className="is-num">
                  {t('insights.table.share')}
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.entityId}>
                  <td>
                    <span className="viz-swatch viz-swatch--square" style={{ color: roomColor(a.room) }} /> {roomName(a.room)}
                  </td>
                  <td className="is-num">{hoursText(a.totalHours)}</td>
                  <td className="is-num">{a.totalStarts}</td>
                  <td className="is-num">{a.totalStarts ? hoursText(a.totalHours / a.totalStarts) : '–'}</td>
                  <td className="is-num">{periodHours ? `${formatNumber((a.totalHours / periodHours) * 100, 0)}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="insight-card__footnote">{t('insights.heating.footnote')}</p>
      </ChartCard>
    </div>
  );
}

// --- Licht ----------------------------------------------------------------------------

export function LightsView(props: ViewProps) {
  const t = useT();
  const { data, previous, period } = props;
  const list = activityOf(data, 'light');
  if (!list.length) return <Empty icon="bulb">{t('insights.lights.empty')}</Empty>;
  const { buckets } = axesOf(data, period);
  const total = totals(list, buckets);
  const before = previous ? totals(activityOf(previous, 'light'), previous.buckets.length - 1) : null;
  const ranked = [...list].sort((a, b) => b.totalHours - a.totalHours);
  const { hour } = peaks(weekPattern(list, data.weekHours));

  return (
    <div className="insight-grid">
      <Tiles>
        <StatTile
          icon="bulb"
          label={t('insights.lights.hours')}
          value={hoursText(total.hours)}
          delta={deltaOf(total.hours, before?.hours, 'relative', t('insights.unitHours'), period)}
          spark={settled(total.perBucket, data)}
        />
        <StatTile icon="power" label={t('insights.lights.switchedOn')} value={String(total.starts)} delta={deltaOf(total.starts, before?.starts, 'relative', '', period)} />
        {ranked[0] && ranked[0].totalHours > 0 && <StatTile icon="star" label={t('insights.lights.mostOn')} value={deviceName(ranked[0])} note={hoursText(ranked[0].totalHours)} />}
        {hour !== null && <StatTile icon="moon" label={t('insights.lights.busiestHour')} value={`${String(hour).padStart(2, '0')}:00`} note={t('insights.lights.busiestHourNote')} />}
      </Tiles>
      <HoursByRoom {...props} title={t('insights.lights.hours')} subtitle={t('insights.lights.hoursSubtitle')} list={list} />
      <WeekPattern
        title={t('insights.lights.when')}
        subtitle={t('insights.lights.whenSubtitle')}
        list={list}
        data={data}
        units="insights.units.lights"
        legend={t('insights.lights.legend')}
      />
      <ChartCard
        title={t('insights.lights.perLight')}
        subtitle={t('insights.lights.perLightSubtitle')}
        table={{
          columns: [
            { label: t('insights.kind.light') },
            { label: t('common.room') },
            { label: t('insights.lights.hoursOn'), numeric: true },
            { label: t('insights.lights.timesOn'), numeric: true },
          ],
          rows: ranked.map((a) => [deviceName(a), roomName(a.room), a.totalHours, a.totalStarts]),
        }}
      >
        <BarList
          label={t('insights.lights.perLightLabel')}
          items={ranked.map((a) => ({
            key: a.entityId,
            label: deviceName(a),
            sub: t('insights.lights.sub', { room: roomName(a.room), count: a.totalStarts }),
            value: a.totalHours,
            color: roomColor(a.room),
          }))}
          format={hoursText}
        />
      </ChartCard>
      {data.scenes.length > 0 && (
        <ChartCard
          title={t('insights.scenes.title')}
          subtitle={t('insights.scenes.subtitle')}
          table={{
            columns: [{ label: t('insights.scenes.scene') }, { label: t('common.room') }, { label: t('insights.table.times'), numeric: true }, { label: t('insights.table.last') }],
            rows: data.scenes.map((s) => [deviceName(s), roomName(s.room), s.count, s.last ? dateTime.format(new Date(s.last)) : null]),
            format: (v) => String(v),
          }}
        >
          <BarList
            label={t('insights.scenes.label')}
            items={data.scenes.map((s) => ({
              key: s.entityId,
              label: deviceName(s),
              sub: s.last ? t('insights.scenes.last', { date: dateTime.format(new Date(s.last)) }) : undefined,
              value: s.count,
              color: roomColor(s.room),
            }))}
            format={(v) => `${v}×`}
          />
        </ChartCard>
      )}
    </div>
  );
}

// --- Muziek ---------------------------------------------------------------------------

export function MusicView(props: ViewProps) {
  const t = useT();
  const { data, previous, period } = props;
  const list = activityOf(data, 'music');
  if (!list.length) return <Empty icon="music">{t('insights.music.empty')}</Empty>;
  const { buckets } = axesOf(data, period);
  const total = totals(list, buckets);
  const before = previous ? totals(activityOf(previous, 'music'), previous.buckets.length - 1) : null;
  const ranked = [...list].sort((a, b) => b.totalHours - a.totalHours);

  return (
    <div className="insight-grid">
      <Tiles>
        <StatTile
          icon="music"
          label={t('insights.music.played')}
          value={hoursText(total.hours)}
          delta={deltaOf(total.hours, before?.hours, 'relative', t('insights.unitHours'), period)}
          spark={settled(total.perBucket, data)}
        />
        <StatTile icon="play" label={t('insights.timesStarted')} value={String(total.starts)} delta={deltaOf(total.starts, before?.starts, 'relative', '', period)} />
        <StatTile icon="target" label={t('insights.averagePerTime')} value={total.starts ? hoursText(total.hours / total.starts) : '–'} />
        {ranked[0] && ranked[0].totalHours > 0 && (
          <StatTile icon="speaker" label={t('insights.music.mostUsed')} value={roomName(ranked[0].room)} note={hoursText(ranked[0].totalHours)} />
        )}
      </Tiles>
      {total.hours > 0 ? (
        <>
          <HoursByRoom {...props} title={t('insights.music.hours')} subtitle={t('insights.music.hoursSubtitle')} list={list} />
          <WeekPattern
            title={t('insights.music.when')}
            subtitle={t('insights.perWeekdayHourWhole')}
            list={list}
            data={data}
            units="insights.units.speakers"
            legend={t('insights.music.legend')}
          />
        </>
      ) : (
        <Empty icon="music">{t('insights.music.none')}</Empty>
      )}
      {data.music.artists.length > 0 && (
        <ChartCard
          title={t('insights.music.artists')}
          subtitle={t('insights.music.artistsSubtitle')}
          table={{
            columns: [{ label: t('insights.music.artist') }, { label: t('insights.music.tracks'), numeric: true }],
            rows: data.music.artists.map((a) => [a.name, a.tracks]),
            format: (v) => String(v),
          }}
        >
          <BarList label={t('insights.music.artistsLabel')} items={data.music.artists.map((a) => ({ key: a.name, label: a.name, value: a.tracks }))} format={(v) => String(v)} />
        </ChartCard>
      )}
      {data.music.titles.length > 0 && (
        <ChartCard
          title={t('insights.music.titles')}
          table={{
            columns: [{ label: t('insights.music.track') }, { label: t('insights.music.artist') }, { label: t('insights.table.times'), numeric: true }],
            rows: data.music.titles.map((t) => [t.title, t.artist, t.plays]),
            format: (v) => String(v),
          }}
        >
          <BarList
            label={t('insights.music.titlesLabel')}
            items={data.music.titles.map((t, i) => ({ key: `${t.title}-${i}`, label: t.title, sub: t.artist ?? undefined, value: t.plays }))}
            format={(v) => `${v}×`}
          />
        </ChartCard>
      )}
    </div>
  );
}

// --- Stofzuiger -------------------------------------------------------------------------

/** How a run ended, for the states that have a text; others show as they are. */
const ENDED = new Set(['docked', 'returning', 'error', 'idle', 'paused']);

export function VacuumView(props: ViewProps) {
  const t = useT();
  const { data, previous, period } = props;
  const vacuum = data.vacuum;
  const list = activityOf(data, 'cleaning');
  if (!vacuum || !list.length) return <Empty icon="vacuum">{t('insights.vacuum.empty')}</Empty>;
  const { buckets, bucketLabels, bucketTitle } = axesOf(data, period);
  const runs = vacuum.runs;
  const minutes = runs.reduce((a, r) => a + r.minutes, 0);
  const areas = runs.map((r) => r.area).filter((a): a is number => a !== null);
  const perBucket = totals(list, buckets).perBucket.map((h) => Math.round(h * 60));
  const prefix = `sensor.${list[0]!.entityId.split('.')[1]}`;
  // The battery, not another percentage of the robot (cleaning progress).
  const battery =
    data.numbers.find((n) => n.entityId === list[0]!.entityId && n.field === 'battery_level') ??
    data.numbers.find((n) => n.role === 'battery' && n.unit === '%' && n.entityId.startsWith(prefix)) ??
    data.numbers.find((n) => n.role === 'vacuum_detail' && n.unit === '%' && /batter/.test(n.entityId) && n.entityId.startsWith(prefix));
  const name = deviceName(list[0]!);

  return (
    <div className="insight-grid">
      <Tiles>
        <StatTile
          icon="vacuum"
          label={t('insights.vacuum.runs')}
          value={String(runs.length)}
          delta={deltaOf(runs.length, previous?.vacuum?.runs.length, 'absolute', '', period)}
          spark={settled(perBucket, data)}
        />
        <StatTile icon="refresh" label={t('insights.vacuum.time')} value={hoursText(minutes / 60)} />
        <StatTile icon="target" label={t('insights.vacuum.perRun')} value={runs.length ? minutesText(Math.round(minutes / runs.length)) : '–'} />
        {areas.length > 0 && <StatTile icon="grid" label={t('insights.vacuum.area')} value={squareMetres(meanOf(areas)!)} />}
        <StatTile icon="warning" label={t('insights.vacuum.errors')} value={String(vacuum.errors.length)} />
      </Tiles>
      <ChartCard
        title={t('insights.vacuum.minutes')}
        subtitle={name}
        wide
        table={{
          columns: [{ label: t('insights.table.period') }, { label: t('insights.vacuum.minutesColumn'), numeric: true }],
          rows: perBucket.map((m, i) => [bucketTitle(i), m]),
          format: (v) => String(v),
        }}
      >
        <BarChart
          edges={data.buckets}
          stacks={[{ key: 'clean', label: t('insights.vacuum.cleaning'), color: 'var(--viz-3)', values: perBucket }]}
          format={(v) => minutesText(Math.round(v))}
          axisFormat={(v) => String(Math.round(v))}
          labels={bucketLabels}
          title={bucketTitle}
          label={t('insights.vacuum.minutesLabel')}
        />
      </ChartCard>
      <WeekPattern title={t('insights.vacuum.when', { name })} subtitle={t('insights.perWeekdayHour')} list={list} data={data} />
      {battery && (
        <SeriesChart
          {...props}
          wide={false}
          height={180}
          title={t('insights.vacuum.battery')}
          unit="%"
          digits={0}
          zero
          series={[{ key: 'batterij', label: t('insights.vacuum.battery'), color: 'var(--viz-3)', number: battery }]}
        />
      )}
      <ChartCard title={t('insights.vacuum.runsTable')} subtitle={runs.length > 100 ? t('insights.vacuum.last100') : undefined} wide>
        {runs.length ? (
          <div className="viz-table-wrap viz-table-wrap--scroll">
            <table className="viz-table">
              <thead>
                <tr>
                  <th scope="col">{t('insights.vacuum.started')}</th>
                  <th scope="col" className="is-num">
                    {t('insights.vacuum.duration')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.vacuum.areaColumn')}
                  </th>
                  <th scope="col">{t('insights.vacuum.end')}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.start}>
                    <td>{dateTime.format(new Date(r.start))}</td>
                    <td className="is-num">{minutesText(r.minutes)}</td>
                    <td className="is-num">{r.area === null ? '–' : squareMetres(r.area)}</td>
                    <td>
                      {r.ended === 'error' && <Icon name="warning" size={14} className="viz-inline-icon" />}
                      {r.ended ? (ENDED.has(r.ended) ? t(`insights.vacuum.ended.${r.ended}` as TKey) : r.ended) : t('insights.vacuum.running')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="insight-card__subtitle">{t('insights.vacuum.noRuns')}</p>
        )}
      </ChartCard>
      {vacuum.errors.length > 0 && (
        <ChartCard title={t('insights.vacuum.errorReports')} wide>
          <ul className="insight-errors">
            {vacuum.errors.map((e, i) => (
              <li key={i}>
                <Icon name="warning" size={16} />
                <span>{e.value === 'error' ? t('insights.vacuum.stoppedWithError') : e.value.replace(/_/g, ' ')}</span>
                <time dateTime={e.at}>{dateTime.format(new Date(e.at))}</time>
              </li>
            ))}
          </ul>
        </ChartCard>
      )}
    </div>
  );
}

// --- Weer -----------------------------------------------------------------------------

export function WeatherView(props: ViewProps) {
  const t = useT();
  const { data, period } = props;
  const temp = weatherSeries(data.numbers, 'temperature');
  const humidity = weatherSeries(data.numbers, 'humidity');
  const wind = weatherSeries(data.numbers, 'wind_speed');
  if (!temp && !data.conditions.length) return <Empty icon="cloud">{t('insights.weather.empty')}</Empty>;
  const totalHours = data.conditions.reduce((a, c) => a + c.hours, 0);
  const ex = temp ? { lo: extremes(temp.min), hi: extremes(temp.max) } : null;
  const { pointTitle } = axesOf(data, period);
  const label = (c: string) => (c === 'clear-night' ? t('insights.weather.clearNight') : isWeatherCondition(c) ? conditionLabel(c) : c);

  return (
    <div className="insight-grid">
      {temp && ex && (
        <Tiles>
          <StatTile icon="thermo" label={t('insights.overview.outdoor')} value={formatTemp(meanOf(temp.mean))} />
          {ex.lo && <StatTile icon="trendDown" label={t('insights.weather.coldest')} value={formatTemp(ex.lo.min)} note={pointTitle(ex.lo.minAt)} />}
          {ex.hi && <StatTile icon="trendUp" label={t('insights.weather.warmest')} value={formatTemp(ex.hi.max)} note={pointTitle(ex.hi.maxAt)} />}
          {data.conditions[0] && totalHours > 0 && (
            <StatTile
              icon="cloudSun"
              label={t('insights.weather.mostly')}
              value={label(data.conditions[0].condition)}
              note={t('insights.shareOfTime', { pct: Math.round((data.conditions[0].hours / totalHours) * 100) })}
            />
          )}
        </Tiles>
      )}
      {temp && (
        <SeriesChart
          {...props}
          title={t('insights.weather.temperature')}
          subtitle={t('insights.weather.temperatureSubtitle')}
          unit="°"
          series={[{ key: 'buiten', label: t('insights.outside'), color: 'var(--viz-1)', number: temp }]}
        />
      )}
      {data.conditions.length > 0 && (
        <ChartCard
          title={t('insights.weather.conditions')}
          subtitle={t('insights.weather.conditionsSubtitle')}
          table={{
            columns: [{ label: t('insights.weather.condition') }, { label: t('insights.table.hours'), numeric: true }],
            rows: data.conditions.map((c) => [label(c.condition), c.hours]),
          }}
        >
          <BarList
            label={t('insights.weather.conditionsSubtitle')}
            items={data.conditions.map((c) => ({
              key: c.condition,
              label: label(c.condition),
              sub: totalHours ? `${Math.round((c.hours / totalHours) * 100)}%` : undefined,
              value: c.hours,
            }))}
            format={hoursText}
          />
        </ChartCard>
      )}
      {humidity && (
        <SeriesChart
          {...props}
          wide={false}
          height={180}
          title={t('insights.weather.humidity')}
          unit="%"
          digits={0}
          series={[{ key: 'vocht', label: t('insights.table.humidity'), color: 'var(--viz-1)', number: humidity }]}
        />
      )}
      {wind && (
        <SeriesChart
          {...props}
          wide={false}
          height={180}
          title={t('insights.weather.wind')}
          subtitle={wind.unit ?? undefined}
          unit=""
          zero
          series={[{ key: 'wind', label: `${t('insights.weather.wind')}${wind.unit ? ` (${wind.unit})` : ''}`, color: 'var(--viz-1)', number: wind }]}
        />
      )}
    </div>
  );
}

// --- Apparaten ----------------------------------------------------------------------------

export function DevicesView(props: ViewProps) {
  const t = useT();
  const { data } = props;
  const sensors = data.numbers.filter((n) => n.role === 'battery');
  // The vacuum's own battery level, unless its battery sensor is already there.
  const vacuumLevels = data.numbers.filter(
    (n) => n.role === 'vacuum' && n.field === 'battery_level' && !sensors.some((s) => s.entityId.startsWith(`sensor.${n.entityId.split('.')[1]}`)),
  );
  const batteries = [...sensors, ...vacuumLevels].sort((a, b) => a.entityId.localeCompare(b.entityId));
  const batteryName = (n: InsightNumber) => deviceName(n).replace(/\s+(batterij|battery)$/i, '');
  const reach = data.activity.filter((a) => a.offlineHours > 0).sort((a, b) => b.offlineHours - a.offlineHours);
  const periodHours = data.weekHours.reduce((a, b) => a + b, 0);
  if (!batteries.length && !data.activity.length) return <Empty icon="device">{t('insights.devices.empty')}</Empty>;
  const last = (n: InsightNumber) => [...n.mean].reverse().find((v) => v !== null) ?? null;
  const first = (n: InsightNumber) => n.mean.find((v) => v !== null) ?? null;

  return (
    <div className="insight-grid">
      {batteries.length > 0 && (
        <SeriesChart
          {...props}
          compare={false}
          title={t('insights.devices.batteries')}
          subtitle={t('insights.devices.batteriesSubtitle')}
          unit="%"
          digits={0}
          zero
          series={batteries.map((b, i) => ({ key: b.entityId, label: batteryName(b), color: slotColor(i), number: b }))}
        />
      )}
      {batteries.length > 0 && (
        <ChartCard title={t('insights.devices.batteriesNow')} wide>
          <div className="viz-table-wrap">
            <table className="viz-table">
              <thead>
                <tr>
                  <th scope="col">{t('insights.devices.device')}</th>
                  <th scope="col">{t('common.room')}</th>
                  <th scope="col" className="is-num">
                    {t('insights.devices.periodStart')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.table.last')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {batteries.map((b, i) => {
                  const now = last(b);
                  return (
                    <tr key={b.entityId}>
                      <td>
                        <span className="viz-swatch viz-swatch--square" style={{ color: slotColor(i) }} /> {batteryName(b)}
                      </td>
                      <td>{b.room ? roomName(b.room) : '–'}</td>
                      <td className="is-num">{first(b) === null ? '–' : `${formatNumber(first(b)!, 0)}%`}</td>
                      <td className="is-num">
                        {now === null ? '–' : `${formatNumber(now, 0)}%`}
                        {now !== null && now <= 15 && <Icon name="warning" size={14} className="viz-inline-icon" aria-label={t('insights.devices.almostEmpty')} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}
      <ChartCard title={t('insights.devices.reach')} subtitle={t('insights.devices.reachSubtitle')} wide>
        {reach.length ? (
          <div className="viz-table-wrap">
            <table className="viz-table">
              <thead>
                <tr>
                  <th scope="col">{t('insights.devices.device')}</th>
                  <th scope="col">{t('insights.devices.kind')}</th>
                  <th scope="col">{t('common.room')}</th>
                  <th scope="col" className="is-num">
                    {t('insights.devices.unreachable')}
                  </th>
                  <th scope="col" className="is-num">
                    {t('insights.table.share')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {reach.map((a) => (
                  <tr key={a.entityId}>
                    <td>{deviceName(a)}</td>
                    <td>{kindNoun(a.kind)}</td>
                    <td>{a.room ? roomName(a.room) : '–'}</td>
                    <td className="is-num">{hoursText(a.offlineHours)}</td>
                    <td className="is-num">{periodHours ? `${formatNumber(Math.max(0.1, (a.offlineHours / periodHours) * 100), 1)}%` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="insight-card__subtitle">
            <Icon name="check" size={16} className="viz-inline-icon" /> {t('insights.devices.allReachable')}
          </p>
        )}
      </ChartCard>
    </div>
  );
}
