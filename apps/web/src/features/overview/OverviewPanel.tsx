import { Button, EmptyState, Notice } from '../../components/ui';
import { useT } from '../../i18n';
import { rich } from '../../i18n/rich';
import { useMode, useRemote } from '../../state/hooks';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { AgendaWidget } from '../calendar/AgendaWidget';
import { ShoppingWidget } from '../shopping/ShoppingWidget';
import { SetupCard } from '../setup/SetupCard';
import { SolarWidget } from '../solar/SolarWidget';
import { TrainsWidget } from '../trains/TrainsWidget';
import { HomeGrid } from './HomeGrid';
import type { WidgetId } from './layout';
import { BackupWarning, CalendarWidget, ClockWidget, IndoorWidget, QuickActionsWidget, RoomsWidget, VacuumWidget } from './widgets';

const WIDGETS: Record<WidgetId, () => React.ReactNode> = {
  clock: () => <ClockWidget />,
  solar: () => <SolarWidget />,
  trains: () => <TrainsWidget />,
  agenda: () => <AgendaWidget />,
  shopping: () => <ShoppingWidget />,
  indoor: () => <IndoorWidget />,
  quick: () => <QuickActionsWidget />,
  vacuum: () => <VacuumWidget />,
  month: () => <CalendarWidget />,
  rooms: () => <RoomsWidget />,
};

/**
 * Home screen: glass widgets over the 3D view (no panel behind them), in two
 * columns that can be arranged with a long press. Only the main things: time
 * and weather, the solar panels, the trains, the agenda and the shopping list (when NS routes,
 * calendars or a list are mapped), indoor climate,
 * shortcuts, the month and the rooms. Everything else is one tap away.
 * Warnings stay on top, outside the arrangement.
 */
export function OverviewPanel() {
  const t = useT();
  const mode = useMode();
  const status = useApp((s) => s.status);
  const hasMapping = useApp((s) => s.mapping.entities.length > 0);
  const hasSnapshot = useApp((s) => s.hasSnapshot);
  const setSection = useUi((s) => s.setSection);
  // Remotely the home is used, not set up: no setup prompts there.
  const remote = useRemote();

  return (
    <div className="widgets">
      {mode === 'live' && !remote && <BackupWarning />}

      {mode === 'live' && status?.ha === 'unconfigured' && (
        <div className="widget widget--notice">
          <Notice tone="warn" title={t('overview.notices.unconfiguredTitle')}>
            {t('overview.notices.unconfiguredBody')}
          </Notice>
        </div>
      )}
      {mode === 'live' && status?.ha === 'auth_failed' && (
        <div className="widget widget--notice">
          <Notice tone="danger" title={t('overview.notices.authFailedTitle')}>
            {t('overview.notices.authFailedBody')}
          </Notice>
        </div>
      )}

      {/* At home, a new live home gets the setup checklist until it's done. */}
      {mode === 'live' && !remote && hasSnapshot && <SetupCard />}

      {hasSnapshot && !hasMapping ? (
        <>
          <ClockWidget />
          {/* At home the setup card leads the way; remotely nothing can be set up. */}
          {(remote || mode !== 'live') && (
            <div className="widget">
              <EmptyState
                icon="link"
                title={t('overview.empty.title')}
                action={
                  remote ? undefined : (
                    <Button variant="primary" icon="settings" onClick={() => setSection('settings')}>
                      {t('overview.empty.action')}
                    </Button>
                  )
                }
              >
                {remote ? t('overview.empty.remote') : t('overview.empty.local')}
              </EmptyState>
            </div>
          )}
        </>
      ) : (
        <HomeGrid widgets={WIDGETS} />
      )}

      {mode === 'demo' && (
        <p className="widgets__demo">{rich(t('overview.demo'), { b: (c) => <b>{c}</b> })}</p>
      )}
    </div>
  );
}
