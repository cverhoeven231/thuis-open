import type { EnergyPeriod, EnergyReport } from '@thuis/shared';
import { Icon } from '../../components/Icon';
import { Notice, Section, Segmented } from '../../components/ui';
import { useT } from '../../i18n';
import { numberFormat } from '../../lib/format';
import { BarChart, BarList, ChartCard, Legend, type BarStack } from '../insights/charts';
import { canShift, PERIOD_OPTIONS, periodRange, periodTitle, shiftPeriod, stepLabel, stepTitle, type Period } from '../insights/period';
import { formatGas, formatKwh, formatMoney, formatVolume, netCosts, totalOf, usageOf } from './model';

interface Props {
  report: EnergyReport;
  period: Period;
  loading: boolean;
  onKind: (kind: EnergyPeriod) => void;
  onAnchor: (date: Date) => void;
}

/** What Home Assistant's Energy dashboard knows about a period: totals, charts, costs and devices. Read-only. */
export function EnergyOverview({ report, period, loading, onKind, onAnchor }: Props) {
  const t = useT();
  const { flows, costs, currency } = report;
  const usage = usageOf(report);
  const net = netCosts(report);
  const zeros = (values: Array<number | null>) => values.map((v) => Math.max(0, v ?? 0));

  const facts: Array<{ label: string; value: string }> = [
    ...(usage ? [{ label: t('energy.used'), value: formatKwh(usage.total) }] : []),
    ...(flows.solar ? [{ label: t('energy.produced'), value: formatKwh(totalOf(flows.solar)) }] : []),
    ...(flows.gridIn ? [{ label: t('energy.gridIn'), value: formatKwh(totalOf(flows.gridIn)) }] : []),
    ...(flows.gridOut ? [{ label: t('energy.gridOut'), value: formatKwh(totalOf(flows.gridOut)) }] : []),
    ...(flows.batteryIn ? [{ label: t('energy.batteryIn'), value: formatKwh(totalOf(flows.batteryIn)) }] : []),
    ...(flows.batteryOut ? [{ label: t('energy.batteryOut'), value: formatKwh(totalOf(flows.batteryOut)) }] : []),
    ...(flows.gas ? [{ label: t('energy.gas'), value: formatGas(totalOf(flows.gas), report.gasUnit) }] : []),
    ...(flows.water ? [{ label: t('energy.water'), value: formatVolume(totalOf(flows.water), true) }] : []),
  ];
  const costRows = (['gridIn', 'gas', 'water', 'gridOut'] as const).filter((key) => costs[key] !== undefined);

  const chart = (title: string, unit: string, stacks: BarStack[], format: (v: number) => string) => (
    <EnergyChart title={title} unit={unit} stacks={stacks} format={format} report={report} period={period} />
  );

  return (
    <>
      <div className="energy-period">
        <Segmented
          label={t('insights.periodLabel')}
          size="sm"
          value={period.kind as EnergyPeriod}
          options={PERIOD_OPTIONS.filter((o) => o.value !== 'all').map((o) => ({ value: o.value as EnergyPeriod, label: t(o.labelKey) }))}
          onChange={onKind}
        />
        <div className="insights-period">
          <button type="button" className="insights-period__step" aria-label={t('insights.previousPeriod')} onClick={() => onAnchor(shiftPeriod(period, -1, null).from)}>
            <Icon name="chevronLeft" size={18} />
          </button>
          <div className="insights-period__label" aria-live="polite">
            <strong>{periodTitle(period)}</strong>
            <span>{periodRange(period, null)}</span>
          </div>
          <button
            type="button"
            className="insights-period__step"
            aria-label={t('insights.nextPeriod')}
            disabled={!canShift(period, 1, null)}
            onClick={() => onAnchor(shiftPeriod(period, 1, null).from)}
          >
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>

      <div className={`energy-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
        {facts.length > 0 && (
          <dl className="energy-facts energy-facts--pairs">
            {facts.map((f) => (
              <div key={f.label} className="energy-card">
                <dt>{f.label}</dt>
                <dd className="tabular">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {period.current && <p className="section__description">{t('energy.delay')}</p>}
        {!usage && (
          <Notice icon="plug" title={t('energy.noMeter.title')}>
            {t('energy.noMeter.body')}
          </Notice>
        )}
        {usage &&
          chart(
            t('energy.usedChart'),
            'kWh',
            [
              ...(flows.solar ? [{ key: 'solar', label: t('energy.fromSolar'), color: 'var(--viz-4)', values: usage.solar }] : []),
              ...(flows.batteryOut ? [{ key: 'battery', label: t('energy.fromBattery'), color: 'var(--viz-3)', values: usage.battery }] : []),
              { key: 'grid', label: t('energy.fromGrid'), color: 'var(--viz-1)', values: usage.grid },
            ],
            formatKwh,
          )}
        {flows.solar && chart(t('energy.producedChart'), 'kWh', [{ key: 'solar', label: t('energy.produced'), color: 'var(--viz-4)', values: zeros(flows.solar) }], formatKwh)}
        {flows.gas && chart(t('energy.gas'), report.gasUnit, [{ key: 'gas', label: t('energy.gas'), color: 'var(--viz-2)', values: zeros(flows.gas) }], (v) => formatGas(v, report.gasUnit))}
        {flows.water && chart(t('energy.water'), 'm³', [{ key: 'water', label: t('energy.water'), color: 'var(--viz-7)', values: zeros(flows.water) }], (v) => formatVolume(v, true))}
        {net !== null && (
          <Section title={t('energy.costs.title')}>
            <dl className="energy-card energy-costs">
              {costRows.map((key) => (
                <div key={key}>
                  <dt>{t(`energy.costs.${key}`)}</dt>
                  <dd className="tabular">{formatMoney(key === 'gridOut' ? -costs[key]! : costs[key]!, currency)}</dd>
                </div>
              ))}
              {costRows.length > 1 && (
                <div className="energy-costs__total">
                  <dt>{t('energy.costs.total')}</dt>
                  <dd className="tabular">{formatMoney(net, currency)}</dd>
                </div>
              )}
            </dl>
          </Section>
        )}
        {report.devices.length > 0 && (
          <ChartCard title={t('energy.devices')}>
            <BarList label={t('energy.devices')} items={report.devices.map((d, i) => ({ key: `${i}-${d.name}`, label: d.name, value: Math.max(0, d.kwh) }))} format={formatKwh} />
          </ChartCard>
        )}
      </div>
    </>
  );
}

function EnergyChart({ title, unit, stacks, format, report, period }: { title: string; unit: string; stacks: BarStack[]; format: (v: number) => string; report: EnergyReport; period: Period }) {
  const t = useT();
  const { edges, step } = report;
  const steps = edges.slice(0, -1);
  const stepName = (i: number) => stepTitle(step, edges[i]!, edges[i + 1]!);
  return (
    <ChartCard
      title={title}
      subtitle={t('energy.perStep', { unit, step: t(`insights.per.${step}`) })}
      legend={stacks.length > 1 ? <Legend shape="square" items={stacks.map((s) => ({ key: s.key, label: s.label, color: s.color }))} /> : undefined}
      table={{
        columns: [{ label: t('insights.table.period') }, ...stacks.map((s) => ({ label: s.label, numeric: true }))],
        rows: steps.map((_, i) => [stepName(i), ...stacks.map((s) => Math.round(s.values[i]! * 1000) / 1000)]),
        format,
      }}
    >
      <BarChart
        edges={edges}
        stacks={stacks}
        format={format}
        axisFormat={(v) => numberFormat({ maximumFractionDigits: 3 }).format(v)}
        labels={steps.map((ts) => stepLabel(step, ts, period.kind))}
        title={stepName}
        height={180}
        label={title}
      />
    </ChartCard>
  );
}
