import type { EntityRole } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { Notice, Segmented } from '../../components/ui';
import { useLang, useT, type TKey } from '../../i18n';
import { useReducedMotionPref, type LayoutMode } from '../../lib/environment';
import { dateFormat } from '../../lib/format';
import { ENTER, EXIT, EXIT_SURFACE, SPRING_SHEET, SPRING_SNAPPY } from '../../lib/motion';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { useHistoryStatus } from '../settings/backup';
import { canShift, PERIOD_OPTIONS, periodAt, periodRange, periodTitle, shiftPeriod, type PeriodKind } from './period';
import { useInsights } from './useInsights';
import { ClimateView, DevicesView, HeatingView, LightsView, MusicView, OverviewView, VacuumView, WeatherView, type ViewProps } from './views';

type CategoryId = 'overzicht' | 'klimaat' | 'verwarming' | 'licht' | 'muziek' | 'stofzuiger' | 'weer' | 'apparaten';

const CATEGORIES: Array<{ id: CategoryId; labelKey: TKey; icon: IconName; needs: EntityRole[]; view: (p: ViewProps) => React.ReactNode }> = [
  { id: 'overzicht', labelKey: 'insights.category.overview', icon: 'chart', needs: [], view: (p) => <OverviewView {...p} /> },
  { id: 'klimaat', labelKey: 'insights.category.climate', icon: 'thermo', needs: ['temperature', 'humidity', 'thermostat'], view: (p) => <ClimateView {...p} /> },
  { id: 'verwarming', labelKey: 'insights.category.heating', icon: 'flame', needs: ['thermostat'], view: (p) => <HeatingView {...p} /> },
  { id: 'licht', labelKey: 'insights.category.lights', icon: 'bulb', needs: ['light', 'scene'], view: (p) => <LightsView {...p} /> },
  { id: 'muziek', labelKey: 'insights.category.music', icon: 'music', needs: ['media_player'], view: (p) => <MusicView {...p} /> },
  { id: 'stofzuiger', labelKey: 'insights.category.vacuum', icon: 'vacuum', needs: ['vacuum'], view: (p) => <VacuumView {...p} /> },
  { id: 'weer', labelKey: 'insights.category.weather', icon: 'cloudSun', needs: ['weather'], view: (p) => <WeatherView {...p} /> },
  {
    id: 'apparaten',
    labelKey: 'insights.category.devices',
    icon: 'battery',
    needs: ['battery', 'light', 'thermostat', 'media_player', 'vacuum'],
    view: (p) => <DevicesView {...p} />,
  },
];

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };

/**
 * Insights: everything Thuis has recorded, as charts and overviews, fullscreen
 * over the home (like Settings). A period (day, week, month, year,
 * everything) with navigation, an optional comparison with the period before,
 * and a category per kind of device.
 */
export function InsightsScreen({ layout }: { layout: LayoutMode }) {
  const t = useT();
  const lang = useLang();
  const reduced = useReducedMotionPref();
  const setSection = useUi((s) => s.setSection);
  const previousSection = useUi((s) => s.previousSection);
  const roles = useApp((s) => s.mapping.entities.map((e) => e.role).join(','));
  const vacuumName = useApp((s) => {
    const id = s.mapping.entities.find((e) => e.role === 'vacuum')?.entityId;
    const name = id ? s.states[id]?.attributes.friendly_name : undefined;
    return typeof name === 'string' && name.length <= 14 ? name : null;
  });
  const status = useHistoryStatus();
  const since = status?.since ? new Date(status.since) : null;
  const sinceMs = since?.getTime() ?? null;

  const [kind, setKind] = useState<PeriodKind>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const [compare, setCompare] = useState(false);
  const [category, setCategory] = useState<CategoryId>('overzicht');
  const period = useMemo(() => periodAt(kind, anchor, sinceMs === null ? null : new Date(sinceMs)), [kind, anchor, sinceMs]);
  const { data, previous: before, loading, error } = useInsights(status && !status.enabled ? null : period);
  // Only compare with a period that was recorded completely (not with the days before Thuis started).
  const previous = before && sinceMs !== null && Date.parse(before.from) >= sinceMs ? before : null;
  const canCompare = kind !== 'all' && (!data || previous !== null);

  const categories = useMemo(() => {
    const mapped = new Set(roles.split(','));
    return CATEGORIES.filter((c) => !c.needs.length || c.needs.some((r) => mapped.has(r))).map((c) => ({
      ...c,
      label: c.id === 'stofzuiger' && vacuumName ? vacuumName : t(c.labelKey),
    }));
    // `t` is a new function every render, but only changes with the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roles, vacuumName, lang]);
  const active = categories.find((c) => c.id === category) ?? categories[0]!;

  const close = () => setSection(previousSection);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLElement && e.target.closest('svg'))) setSection(useUi.getState().previousSection);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSection]);

  const shift = (by: -1 | 1) => setAnchor(shiftPeriod(period, by, since).from);
  const phone = layout === 'phone';

  const periodNav = (
    <div className="insights-period">
      <button type="button" className="insights-period__step" aria-label={t('insights.previousPeriod')} disabled={!canShift(period, -1, since)} onClick={() => shift(-1)}>
        <Icon name="chevronLeft" size={18} />
      </button>
      <div className="insights-period__label" aria-live="polite">
        <strong>{periodTitle(period)}</strong>
        <span>{periodRange(period, since)}</span>
      </div>
      <button type="button" className="insights-period__step" aria-label={t('insights.nextPeriod')} disabled={!canShift(period, 1, since)} onClick={() => shift(1)}>
        <Icon name="chevronRight" size={18} />
      </button>
    </div>
  );

  const kinds = (
    <Segmented
      label={t('insights.periodLabel')}
      size="sm"
      value={kind}
      options={PERIOD_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
      onChange={(k) => {
        setKind(k);
        setAnchor(new Date());
      }}
    />
  );
  const compareToggle = kind !== 'all' && (
    <button
      type="button"
      className={`insights-compare${compare && canCompare ? ' is-on' : ''}`}
      aria-pressed={compare && canCompare}
      disabled={!canCompare}
      title={canCompare ? t('insights.compareHint') : t('insights.compareUnavailable')}
      onClick={() => setCompare((v) => !v)}
    >
      <span className="insights-compare__mark" aria-hidden="true" />
      {t('insights.compare')}
    </button>
  );

  const nav = (
    <nav className={phone ? 'insights-chips' : 'settings-nav insights-nav'} aria-label={t('insights.topics')}>
      <ul className={phone ? 'insights-chips__list' : 'settings-nav__list'}>
        {categories.map((c) => {
          const selected = c.id === active.id;
          return (
            <li key={c.id}>
              <button
                type="button"
                className={phone ? `insights-chip${selected ? ' is-active' : ''}` : `settings-nav__item${selected ? ' is-active' : ''}`}
                aria-current={selected ? 'page' : undefined}
                onClick={() => setCategory(c.id)}
              >
                {selected && !phone && <motion.span layoutId="insights-nav-active" className="settings-nav__active" transition={SPRING_SNAPPY} />}
                <span className={phone ? 'insights-chip__icon' : 'settings-nav__icon'}>
                  <Icon name={c.icon} size={phone ? 16 : 18} />
                </span>
                <span className={phone ? undefined : 'settings-nav__label'}>{c.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  const fresh = since && Date.now() - since.getTime() < 7 * 86_400_000;
  const body = (
    <div className={`insights-content${loading && data ? ' is-loading' : ''}`} aria-busy={loading}>
      {data?.simulated && (
        <Notice tone="demo" title={t('insights.simulated')}>
          {t('insights.simulatedText')}
        </Notice>
      )}
      {status && !status.enabled && (
        <Notice tone="warn" title={t('settings.data.historyOff')}>
          {status.reason}
        </Notice>
      )}
      {!data?.simulated && fresh && (
        <Notice tone="info" icon="info" title={t('insights.collectingSince', { date: dateFormat(DATE).format(since) })}>
          {t('insights.collectingText')}
        </Notice>
      )}
      {error && !data && (
        <Notice tone="danger" title={t('insights.loadFailed')}>
          {error}
        </Notice>
      )}
      {!data && !error && status?.enabled !== false && (
        <div className="insights-loading" role="status">
          <span className="scene-spinner__ring" />
          {t('insights.loading')}
        </div>
      )}
      {data && (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={active.id}
            initial={{ opacity: 0, transform: 'translateY(6px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)', transition: ENTER }}
            exit={{ opacity: 0, transition: EXIT }}
          >
            {active.view({ data, previous, period, compare: compare && canCompare })}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );

  return (
    <motion.section
      className={`settings-screen insights-screen settings-screen--${layout}`}
      aria-label={t('app.nav.insights')}
      initial={reduced ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.98)' }}
      animate={{ opacity: 1, transform: 'scale(1)', transition: reduced ? ENTER : SPRING_SHEET }}
      exit={reduced ? { opacity: 0, transition: EXIT } : { opacity: 0, transform: 'scale(0.98)', transition: EXIT_SURFACE }}
    >
      <header className="settings-screen__header insights-header">
        <h1 className="settings-screen__title">{t('app.nav.insights')}</h1>
        {!phone && periodNav}
        {!phone && (
          <div className="insights-controls">
            {kinds}
            {compareToggle}
          </div>
        )}
        <button type="button" className="settings-screen__done" onClick={close}>
          {t('common.done')}
        </button>
      </header>
      {phone ? (
        <div className="insights-phone">
          <div className="insights-phone__bar">
            {kinds}
            <div className="insights-phone__row">
              {periodNav}
              {compareToggle}
            </div>
            {nav}
          </div>
          <div className="insights-scroll">{body}</div>
        </div>
      ) : (
        <div className="settings-screen__body insights-body">
          <div className="settings-screen__nav">{nav}</div>
          <div className="settings-screen__detail">
            <div className="insights-scroll">{body}</div>
          </div>
        </div>
      )}
    </motion.section>
  );
}
