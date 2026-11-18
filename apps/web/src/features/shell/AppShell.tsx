import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { useT } from '../../i18n';
import { useLayoutMode, type LayoutMode } from '../../lib/environment';
import { isFullscreen, useUi } from '../../state/ui';
import { useScene, type Insets } from '../scene/three/sceneStore';
import { SkyLab } from '../scene/ambience/SkyLab';
import { ScenePane } from '../scene/ScenePane';
import { InsightsScreen } from '../insights/InsightsScreen';
import { SettingsScreen } from '../settings/SettingsScreen';
import { ConnectionPill, RemotePill } from './ConnectionPill';
import { ControlPanel } from './ControlPanel';
import { NavRail, TabBar } from './Navigation';
import { WeatherPanel } from '../weather/WeatherPanel';
import { AgendaScreen } from '../calendar/AgendaScreen';
import { DetailSheet, RoomSheet } from './RoomSheet';
import { Toasts } from './Toasts';
import { UpdatePrompt } from './UpdatePrompt';

/** The plan editor is big (drawing tools) and rarely opened: loaded on demand. */
const PlanEditor = lazy(() => import('../planner/PlanEditor'));

/** Space the floating glass takes from the 3D view, so the camera frames the free part of the screen. */
function measureInsets(mode: LayoutMode): Insets | null {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
  const top = (rect('.scene-pane__top')?.bottom ?? 0) + 8;
  const panel = document.querySelector<HTMLElement>('.panel');
  if (!panel) return null; // settings is open: keep the framing behind it as it was
  if (mode === 'wide') {
    const rail = rect('.rail');
    const p = panel.getBoundingClientRect();
    return { top, left: (rail?.right ?? 0) + 8, right: Math.max(0, W - p.left) + 8, bottom: 16 };
  }
  if (mode === 'tablet-portrait') {
    const p = panel.getBoundingClientRect();
    return { top, left: 16, right: 16, bottom: Math.max(0, H - p.top) + 8 };
  }
  return null;
}

function useOverlayInsets(mode: LayoutMode, section: string) {
  const setInsets = useScene((s) => s.setInsets);
  useLayoutEffect(() => {
    if (mode === 'phone') return; // no 3D view on phones
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const insets = measureInsets(mode);
        if (insets) setInsets(insets);
      });
    };
    update();
    const observer = new ResizeObserver(update);
    for (const el of document.querySelectorAll('.rail, .panel, .tabbar, .scene-pane__top')) observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [mode, section, setInsets]);
}

export function AppShell() {
  const t = useT();
  const mode = useLayoutMode();
  const section = useUi((s) => s.section);
  const selectedRoom = useUi((s) => s.selectedRoom);
  const selectRoom = useUi((s) => s.selectRoom);
  const weatherOpen = useUi((s) => s.weatherOpen);
  const plannerOpen = useUi((s) => s.plannerOpen);
  const closePlanner = useUi((s) => s.closePlanner);
  const setWeatherOpen = useUi((s) => s.setWeatherOpen);
  // Insights and Settings take the whole screen; the control panel steps aside.
  const fullscreen = isFullscreen(section);

  useOverlayInsets(mode, section);

  // Escape closes the room panel (keyboard users, desktop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (useUi.getState().selectedRoom) selectRoom(null);
      else if (useUi.getState().weatherOpen) setWeatherOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectRoom, setWeatherOpen]);

  // Phones get a calm page instead of the 3D home: status on top, then the section.
  const phone = mode === 'phone';

  return (
    <div className={`shell shell--${mode}`} data-section={section}>
      {phone ? (
        <header className="phone-top">
          <ConnectionPill />
          <RemotePill />
        </header>
      ) : (
        <ScenePane layout={mode} />
      )}
      {mode === 'wide' && <NavRail />}
      {!fullscreen && <ControlPanel layout={mode} />}
      <AnimatePresence initial={false}>
        {section === 'settings' && <SettingsScreen key="settings" layout={mode} />}
        {section === 'insights' && <InsightsScreen key="insights" layout={mode} />}
        {section === 'agenda' && <AgendaScreen key="agenda" layout={mode} />}
      </AnimatePresence>
      {mode !== 'wide' && <TabBar />}
      {mode === 'phone' && (
        <AnimatePresence>
          {selectedRoom && !fullscreen && (
            <motion.div key="room-sheet" className="sheet-layer">
              <RoomSheet room={selectedRoom} onClose={() => selectRoom(null)} />
            </motion.div>
          )}
          {weatherOpen && !selectedRoom && !fullscreen && (
            <motion.div key="weather-sheet" className="sheet-layer">
              <DetailSheet label={t('app.sheet.weather')} onClose={() => setWeatherOpen(false)}>
                <WeatherPanel inSheet onClose={() => setWeatherOpen(false)} />
              </DetailSheet>
            </motion.div>
          )}
        </AnimatePresence>
      )}
      {!fullscreen && !phone && <SkyLab />}
      {plannerOpen && (
        <Suspense fallback={<div className="planner planner--loading" aria-busy="true" />}>
          <PlanEditor onClose={closePlanner} />
        </Suspense>
      )}
      <Toasts />
      <UpdatePrompt />
    </div>
  );
}
