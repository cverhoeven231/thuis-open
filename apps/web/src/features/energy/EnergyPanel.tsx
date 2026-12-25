import { Button, EmptyState } from '../../components/ui';
import { useT } from '../../i18n';
import { useMappedEntities } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { PanelTitle } from '../shell/PanelTitle';
import { SolarSections } from '../solar/SolarSections';

/**
 * The Energy section: one group of meters per source. Only the solar panels
 * for now; what the home uses (a smart meter) can come as its own group here.
 */
export function EnergyPanel() {
  const t = useT();
  const setSection = useUi((s) => s.setSection);
  const solar = useMappedEntities({ role: ['solar_power', 'solar_energy', 'solar_panel'] });
  return (
    <div className="section-panel">
      <PanelTitle title={t('energy.title')} />
      {solar.length > 0 ? (
        <SolarSections />
      ) : (
        <EmptyState icon="bolt" title={t('energy.empty.title')} action={<Button onClick={() => setSection('settings')}>{t('energy.empty.action')}</Button>}>
          {t('energy.empty.body')}
        </EmptyState>
      )}
    </div>
  );
}
