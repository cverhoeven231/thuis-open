import { motion } from 'motion/react';
import { Icon, type IconName } from '../../components/Icon';
import { useT } from '../../i18n';
import { SPRING_SNAPPY } from '../../lib/motion';
import { isFullscreen, SECTIONS, useUi, type Section } from '../../state/ui';
import { ConnectionDot } from './ConnectionPill';

const ICONS: Record<Section, IconName> = {
  overview: 'home',
  lights: 'bulb',
  climate: 'thermo',
  music: 'music',
  vacuum: 'vacuum',
  energy: 'bolt',
  insights: 'chart',
  settings: 'settings',
  agenda: 'calendar',
};

const MAIN = SECTIONS.filter((s) => !isFullscreen(s.id));
/** Insights and Settings: grouped apart, at the end of the menu. */
const UTILITY = SECTIONS.filter((s) => isFullscreen(s.id));

function useNav() {
  const section = useUi((s) => s.section);
  const setSection = useUi((s) => s.setSection);
  const selectRoom = useUi((s) => s.selectRoom);
  return {
    utility: UTILITY,
    section,
    go: (id: Section) => {
      selectRoom(null);
      setSection(id);
    },
  };
}

/** Floating icon capsule for tablet landscape and desktop. */
export function NavRail() {
  const t = useT();
  const { section, go, utility } = useNav();
  const item = (id: Section, label: string) => (
    <button
      type="button"
      className={`rail__item${section === id ? ' is-active' : ''}`}
      aria-current={section === id ? 'page' : undefined}
      aria-label={label}
      title={label}
      onClick={() => go(id)}
    >
      {section === id && <motion.span layoutId="rail-active" className="rail__active" transition={SPRING_SNAPPY} />}
      <Icon name={ICONS[id]} size={24} />
      {id === 'settings' && <ConnectionDot className="rail__dot" />}
    </button>
  );
  return (
    <nav className="rail" aria-label={t('app.nav.main')}>
      <ul className="rail__list">
        {MAIN.map((s) => (
          <li key={s.id}>{item(s.id, t(s.labelKey))}</li>
        ))}
      </ul>
      <ul className="rail__list rail__footer">
        {utility.map((s) => (
          <li key={s.id}>{item(s.id, t(s.labelKey))}</li>
        ))}
      </ul>
    </nav>
  );
}

/** Bottom tab bar for tablet portrait and phones (on phones the last group is icons only). */
export function TabBar() {
  const t = useT();
  const { section, go, utility } = useNav();
  const item = (s: (typeof SECTIONS)[number], utility = false) => (
    <button
      key={s.id}
      type="button"
      className={`tabbar__item${utility ? ' tabbar__item--utility' : ''}${section === s.id ? ' is-active' : ''}`}
      aria-current={section === s.id ? 'page' : undefined}
      aria-label={t(s.labelKey)}
      onClick={() => go(s.id)}
    >
      {section === s.id && <motion.span layoutId="tab-active" className="tabbar__active" transition={SPRING_SNAPPY} />}
      <span className="tabbar__icon">
        <Icon name={ICONS[s.id]} size={22} />
        {s.id === 'settings' && <ConnectionDot className="tabbar__dot" />}
      </span>
      <span className="tabbar__label" aria-hidden="true">
        {t(s.labelKey)}
      </span>
    </button>
  );
  return (
    <nav className="tabbar" aria-label={t('app.nav.main')}>
      {MAIN.map((s) => item(s))}
      <span className="tabbar__divider" aria-hidden="true" />
      {utility.map((s) => item(s, true))}
    </nav>
  );
}
