import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useLang, useT } from '../../i18n';
import { useReducedMotionPref, type LayoutMode } from '../../lib/environment';
import { ENTER, EXIT, EXIT_DRAWER, EXIT_SURFACE, SPRING_SHEET, SPRING_SNAPPY } from '../../lib/motion';
import { useRemote } from '../../state/hooks';
import { usePrefs, useUi } from '../../state/ui';
import { StaleBanner } from '../shell/ConnectionPill';
import { ALL_GROUPS, searchSettings, visibleSettings, type GroupId, type SearchEntry } from './groups';

/**
 * Settings as a fullscreen glass layer over the home: grouped
 * navigation with search on the left (or as the first screen on phones),
 * the selected group on the right.
 */
export function SettingsScreen({ layout }: { layout: LayoutMode }) {
  const t = useT();
  const lang = useLang();
  const reduced = useReducedMotionPref();
  const setSection = useUi((s) => s.setSection);
  const previous = useUi((s) => s.previousSection);
  const split = layout !== 'phone';
  const requested = useUi((s) => s.settingsGroup) as GroupId | null;
  const clearRequested = useUi((s) => s.clearSettingsGroup);
  const remote = useRemote();
  const devMode = usePrefs((s) => s.devMode);
  const visible = useMemo(() => visibleSettings(devMode, { remote, phone: layout === 'phone' }), [devMode, remote, layout]);
  const first = visible.sections[0]?.groups[0]?.id ?? null;
  const [group, setGroup] = useState<GroupId | null>(requested ?? (split ? first : null));
  useEffect(() => {
    if (requested) clearRequested();
  }, [requested, clearRequested]);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<{ id: string; at: number } | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the search reads texts in the current language
  const results = useMemo(() => searchSettings(query, visible.entries), [query, visible, lang]);
  const setDeviceQuery = useUi((s) => s.setDeviceQuery);
  // Devices aren't settings: the search carries on in Devices (only where the home is set up).
  const devicesVisible = visible.sections.some((s) => s.groups.some((g) => g.id === 'apparaten'));
  const detailRef = useRef<HTMLDivElement>(null);
  const active = visible.sections.flatMap((s) => s.groups).find((g) => g.id === group) ?? null;

  const close = () => setSection(previous);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (query) setQuery('');
      else if (!split && group) setGroup(null);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Jump to a search result: open its group, then scroll to and briefly mark the setting.
  useEffect(() => {
    if (!target) return;
    // The group may still be swapping in; look for the setting for a moment.
    let frame = 0;
    const started = performance.now();
    const find = () => {
      const el = detailRef.current?.querySelector<HTMLElement>(`[data-setting="${target.id}"]`);
      if (!el) {
        if (performance.now() - started < 1000) frame = requestAnimationFrame(find);
        return;
      }
      el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      el.classList.remove('is-found');
      void el.offsetWidth;
      el.classList.add('is-found');
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [target, group, reduced]);

  const open = (id: GroupId) => {
    setGroup(id);
    setTarget(null);
    detailRef.current?.scrollTo({ top: 0 });
  };
  const openResult = (r: SearchEntry) => {
    setGroup(r.group);
    setTarget({ id: r.id, at: Date.now() });
  };
  const searchDevices = () => {
    setDeviceQuery(query.trim());
    setQuery('');
    open('apparaten');
  };

  const nav = (
    <nav className="settings-nav" aria-label={t('common.settings')}>
      {query ? (
        <SearchResults query={query} results={results} current={target?.id} onPick={openResult} onSearchDevices={devicesVisible ? searchDevices : undefined} />
      ) : (
        visible.sections.map((section) => (
          <div key={section.headingKey} className="settings-nav__section">
            <h3 className="settings-nav__heading">{t(section.headingKey)}</h3>
            <ul className="settings-nav__list">
              {section.groups.map((g) => {
                const selected = split && g.id === group;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      className={`settings-nav__item${selected ? ' is-active' : ''}`}
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => open(g.id)}
                    >
                      {selected && <motion.span layoutId="settings-nav-active" className="settings-nav__active" transition={SPRING_SNAPPY} />}
                      <span className="settings-nav__icon">
                        <Icon name={g.icon} size={18} />
                      </span>
                      <span className="settings-nav__label">{t(g.titleKey)}</span>
                      {!split && <Icon name="chevronRight" size={16} className="settings-nav__chevron" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </nav>
  );

  const detail = active && (
    <div className="settings-detail" ref={detailRef}>
      <StaleBanner />
      <header className="settings-detail__header">
        {!split && (
          <button type="button" className="back-btn" onClick={() => setGroup(null)}>
            <Icon name="chevronLeft" size={18} /> {t('common.settings')}
          </button>
        )}
        <h2 className="settings-detail__title">{t(active.titleKey)}</h2>
        {active.descriptionKey && <p className="settings-detail__description">{t(active.descriptionKey)}</p>}
      </header>
      <div className="settings-detail__body">{active.render()}</div>
    </div>
  );

  // Phones push the group in from the right and pop it back out the same way.
  const push = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: ENTER }, exit: { opacity: 0, transition: EXIT } }
    : {
        initial: { transform: 'translateX(100%)' },
        animate: { transform: 'translateX(0%)', transition: SPRING_SHEET },
        exit: { transform: 'translateX(100%)', transition: EXIT_DRAWER },
      };

  return (
    <motion.section
      className={`settings-screen settings-screen--${layout}`}
      aria-label={t('common.settings')}
      // Materialise: the glass arrives (scale + fade), and leaves the same way, faster.
      initial={reduced ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.98)' }}
      animate={{ opacity: 1, transform: 'scale(1)', transition: reduced ? ENTER : SPRING_SHEET }}
      exit={reduced ? { opacity: 0, transition: EXIT } : { opacity: 0, transform: 'scale(0.98)', transition: EXIT_SURFACE }}
    >
      <header className="settings-screen__header">
        <h1 className="settings-screen__title">{t('common.settings')}</h1>
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={t('settings.search.placeholder')}
            aria-label={t('settings.search.label')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="search-field__clear" aria-label={t('settings.search.clear')} onClick={() => setQuery('')}>
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
        <button type="button" className="settings-screen__done" onClick={close}>
          {t('common.done')}
        </button>
      </header>

      {split ? (
        <div className="settings-screen__body">
          <div className="settings-screen__nav">{nav}</div>
          <div className="settings-screen__detail">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={group ?? 'none'}
                className="settings-screen__pane"
                initial={{ opacity: 0, transform: 'translateY(6px)' }}
                animate={{ opacity: 1, transform: 'translateY(0px)', transition: ENTER }}
                exit={{ opacity: 0, transition: EXIT }}
              >
                {detail}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      ) : (
        <div className="settings-screen__stack" data-pushed={active ? '' : undefined}>
          <div className="settings-screen__nav" inert={active ? true : undefined}>
            {nav}
          </div>
          <AnimatePresence initial={false}>
            {active && (
              <motion.div key={active.id} className="settings-screen__push" {...push}>
                {detail}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.section>
  );
}

function SearchResults({
  query,
  results,
  current,
  onPick,
  onSearchDevices,
}: {
  query: string;
  results: SearchEntry[];
  current: string | undefined;
  onPick: (r: SearchEntry) => void;
  /** Continues the search among the Home Assistant devices. */
  onSearchDevices?: () => void;
}) {
  const t = useT();
  const devices = onSearchDevices && query.trim() && (
    <button type="button" className="settings-nav__item settings-nav__item--result" onClick={onSearchDevices}>
      <span className="settings-nav__icon">
        <Icon name="search" size={18} />
      </span>
      <span className="settings-nav__label">
        {t('settings.search.inDevices', { query: query.trim() })}
        <small>{t('settings.groups.devices.title')}</small>
      </span>
    </button>
  );
  if (!results.length) {
    return (
      <>
        <p className="settings-nav__empty">{t('settings.search.none', { query: query.trim() })}</p>
        {devices && <div className="settings-nav__list">{devices}</div>}
      </>
    );
  }
  const groupTitle = new Map(ALL_GROUPS.map((g) => [g.id, t(g.titleKey)]));
  const icon = new Map(ALL_GROUPS.map((g) => [g.id, g.icon]));
  return (
    <div className="settings-nav__section">
      <h3 className="settings-nav__heading">{t('settings.search.results')}</h3>
      <ul className="settings-nav__list">
        {results.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className={`settings-nav__item settings-nav__item--result${current === r.id ? ' is-active' : ''}`}
              onClick={() => onPick(r)}
            >
              <span className="settings-nav__icon">
                <Icon name={icon.get(r.group) ?? 'settings'} size={18} />
              </span>
              <span className="settings-nav__label">
                {t(r.titleKey)}
                <small>{groupTitle.get(r.group)}</small>
              </span>
            </button>
          </li>
        ))}
        {devices && <li>{devices}</li>}
      </ul>
    </div>
  );
}
