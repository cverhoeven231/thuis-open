import type { EnergyPeriod } from '@thuis/shared';
import { useMemo, useState } from 'react';
import { Button, EmptyState, Notice, Segmented } from '../../components/ui';
import { useT } from '../../i18n';
import { useMappedEntities } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { periodAt } from '../insights/period';
import { PanelTitle } from '../shell/PanelTitle';
import { SolarSections } from '../solar/SolarSections';
import { EnergyOverview } from './EnergyOverview';
import { useEnergy } from './useEnergy';

type View = 'overview' | 'solar';

/**
 * The Energy section: Home Assistant's Energy dashboard for a period, and the
 * solar panels' own meters. Which of the two there is depends on what is set
 * up; with both, a switch at the top.
 */
export function EnergyPanel() {
  const t = useT();
  const setSection = useUi((s) => s.setSection);
  const hasSolar = useMappedEntities({ role: ['solar_power', 'solar_energy', 'solar_panel'] }).length > 0;
  const [view, setView] = useState<View>('overview');
  const [kind, setKind] = useState<EnergyPeriod>('day');
  const [anchor, setAnchor] = useState(() => new Date());
  const period = useMemo(() => periodAt(kind, anchor, null), [kind, anchor]);
  const { report, loading, error } = useEnergy(kind, period.from);
  const configured = !!report?.configured;
  // Until the first answer there is nothing to choose between.
  const waiting = !report && !error;

  return (
    <div className="section-panel">
      <PanelTitle title={t('energy.title')} />
      {configured && hasSolar && (
        <Segmented
          label={t('energy.view.label')}
          value={view}
          options={[
            { value: 'overview', label: t('energy.view.overview') },
            { value: 'solar', label: t('energy.view.solar') },
          ]}
          onChange={setView}
        />
      )}
      {waiting && <p className="section__description">{t('energy.loading')}</p>}
      {error && (!configured || view === 'overview') && (
        <Notice tone="warn" icon="warning" title={t('energy.failed')}>
          {error}
        </Notice>
      )}
      {configured && (view === 'overview' || !hasSolar) && (
        <EnergyOverview
          report={report}
          period={period}
          loading={loading}
          onKind={(k) => {
            setKind(k);
            setAnchor(new Date());
          }}
          onAnchor={setAnchor}
        />
      )}
      {!waiting && hasSolar && (!configured || view === 'solar') && <SolarSections />}
      {report && !configured && hasSolar && (
        <Notice icon="bolt" title={t('energy.setup.title')}>
          {t('energy.setup.body')}
        </Notice>
      )}
      {report && !configured && !hasSolar && (
        <EmptyState icon="bolt" title={t('energy.empty.title')} action={<Button onClick={() => setSection('settings')}>{t('energy.empty.action')}</Button>}>
          {t('energy.empty.body')}
        </EmptyState>
      )}
    </div>
  );
}
