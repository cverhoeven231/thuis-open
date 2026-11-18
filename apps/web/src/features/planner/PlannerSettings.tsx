import { hasDrawing, planRooms, polygonArea } from '@thuis/shared';
import { useMemo } from 'react';
import { Button, Notice, Section } from '../../components/ui';
import { currentLocale, useLang, useT } from '../../i18n';
import { usePlan, useRemote } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { formatArea } from './model/format';
import { PlanPreview } from './PlanPreview';

/**
 * Settings → Floor plan: a small drawing of the floors, what the plan holds
 * (floors, rooms, indoor area), and the button that opens the editor. From
 * outside the home the plan can be looked at but not changed.
 */
export function PlannerSettings() {
  const t = useT();
  const locale = currentLocale(useLang());
  const plan = usePlan();
  const remote = useRemote();
  const openPlanner = useUi((s) => s.openPlanner);
  const drawn = hasDrawing(plan);
  const stats = useMemo(() => {
    const rooms = planRooms(plan);
    const area = rooms.filter((r) => r.kind === 'indoor' && r.polygon.length >= 3).reduce((sum, r) => sum + polygonArea(r.polygon), 0);
    return { rooms: rooms.length, undrawn: rooms.filter((r) => r.polygon.length < 3).length, area };
  }, [plan]);

  return (
    <Section anchor="plattegrond">
      <div className="plp-card">
        {drawn ? (
          <PlanPreview plan={plan} />
        ) : (
          <p className="plp-card__empty">{t('planner.settings.empty')}</p>
        )}
        {plan.floors.length > 0 && (
          <p className="plp-card__meta tabular">
            {[
              t('planner.settings.floors', { count: plan.floors.length }),
              t('planner.settings.rooms', { count: stats.rooms }),
              stats.area > 0 ? t('planner.settings.area', { area: formatArea(stats.area, locale) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {stats.undrawn > 0 && <p className="plp-card__note">{t('planner.settings.undrawn', { count: stats.undrawn })}</p>}
      </div>
      {remote ? (
        <Notice tone="info" icon="globe" title={t('planner.settings.remote')} />
      ) : (
        <div>
          <Button variant="primary" icon="plan" onClick={() => openPlanner()}>
            {drawn ? t('planner.settings.edit') : t('planner.settings.draw')}
          </Button>
        </div>
      )}
    </Section>
  );
}
