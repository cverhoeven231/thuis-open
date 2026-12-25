import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { LayoutMode } from '../../lib/environment';
import { useReducedMotionPref } from '../../lib/environment';
import { ENTER, EXIT, SPRING } from '../../lib/motion';
import { useT } from '../../i18n';
import { useUi, type Section } from '../../state/ui';
import { ClimatePanel } from '../climate/ClimatePanel';
import { EnergyPanel } from '../energy/EnergyPanel';
import { LightsPanel } from '../lights/LightsPanel';
import { MusicPanel } from '../music/MusicPanel';
import { OverviewPanel } from '../overview/OverviewPanel';
import { RoomPanel } from '../room/RoomPanel';
import { VacuumPanel } from '../vacuum/VacuumPanel';
import { WeatherPanel } from '../weather/WeatherPanel';
import { StaleBanner } from './ConnectionPill';

type Move = 'in' | 'out' | 'swap';

/**
 * Marks whether there's more above or below the visible part of a scrolling
 * list (data-more-above / data-more-below), so its edges can soften: only
 * where there is something to scroll to.
 */
function useScrollEdges(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      el.toggleAttribute('data-more-above', el.scrollTop > 2);
      el.toggleAttribute('data-more-below', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    // The content grows and shrinks too (widgets loading, sections changing).
    const sizes = new ResizeObserver(update);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(el);
      for (const child of el.children) sizes.observe(child);
      update();
    };
    const children = new MutationObserver(watch);
    children.observe(el, { childList: true });
    el.addEventListener('scroll', update, { passive: true });
    watch();
    return () => {
      sizes.disconnect();
      children.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [ref]);
}

const PANELS: Record<Section, () => React.ReactNode> = {
  overview: () => <OverviewPanel />,
  lights: () => <LightsPanel />,
  climate: () => <ClimatePanel />,
  music: () => <MusicPanel />,
  vacuum: () => <VacuumPanel />,
  energy: () => <EnergyPanel />,
  insights: () => null, // fullscreen InsightsScreen instead
  settings: () => null, // fullscreen SettingsScreen instead
  agenda: () => null, // fullscreen AgendaScreen instead
};

/**
 * The control sheet. Shows the current section, or the selected room on top
 * of it (tablets). On phones the room opens as a separate sheet instead.
 */
export function ControlPanel({ layout }: { layout: LayoutMode }) {
  const t = useT();
  const section = useUi((s) => s.section);
  const selectedRoom = useUi((s) => s.selectedRoom);
  const weatherOpen = useUi((s) => s.weatherOpen);
  const setWeatherOpen = useUi((s) => s.setWeatherOpen);
  const reduced = useReducedMotionPref();
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollEdges(scrollRef);
  const showRoom = layout !== 'phone' && selectedRoom;
  // The weather details open like a room: over the section, on a tablet in this panel.
  const showWeather = layout !== 'phone' && weatherOpen;
  const detail = !!showRoom || showWeather;
  const key = showRoom ? `room-${selectedRoom}` : showWeather ? 'weather' : `section-${section}`;

  // A room slides in from the right and leaves the same way; sections cross-fade with a small lift.
  const lastDetail = useRef(detail);
  const move: Move = detail ? 'in' : lastDetail.current ? 'out' : 'swap';
  useEffect(() => {
    lastDetail.current = detail;
  }, [detail]);
  const variants = {
    initial: (m: Move) =>
      reduced ? { opacity: 0 } : m === 'in' ? { opacity: 0, transform: 'translateX(28px)' } : { opacity: 0, transform: 'translateY(8px)' },
    animate: { opacity: 1, transform: 'translate(0px, 0px)', transition: reduced ? ENTER : SPRING },
    exit: (m: Move) =>
      reduced || m === 'swap'
        ? { opacity: 0, transition: EXIT }
        : m === 'in'
          ? { opacity: 0, transform: 'translateX(-12px)', transition: EXIT }
          : { opacity: 0, transform: 'translateX(28px)', transition: EXIT },
  };

  // The home screen is a column of separate glass widgets: the panel's own glass steps aside.
  const widgets = !detail && section === 'overview';

  return (
    <main className={`panel${widgets ? ' panel--widgets' : ''}`} aria-label={t('app.controls')}>
      <div className="panel__scroll" ref={scrollRef}>
        <StaleBanner />
        <AnimatePresence mode="wait" initial={false} custom={move} onExitComplete={() => scrollRef.current?.scrollTo({ top: 0 })}>
          <motion.div
            key={key}
            className="panel__content"
            custom={move}
            variants={variants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {showRoom ? (
              <RoomPanel room={selectedRoom} />
            ) : showWeather ? (
              <WeatherPanel onClose={() => setWeatherOpen(false)} />
            ) : (
              PANELS[section]()
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      {/* The home screen's soft edges (widgets.css): a blur where there's more to scroll to. */}
      <div className="panel__edge panel__edge--top" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="panel__edge panel__edge--bottom" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </main>
  );
}
