import { floorOfRoom, hasDrawing, type HomePlan } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton, Segmented } from '../../components/ui';
import { useT, type TKey } from '../../i18n';
import { webglAvailable, type LayoutMode } from '../../lib/environment';
import { ENTER, EXIT } from '../../lib/motion';
import { useActiveFloor, usePlan } from '../../state/hooks';
import { usePrefs, useUi } from '../../state/ui';
import { ConnectionPill, RemotePill } from '../shell/ConnectionPill';
import { SkyBackdrop, WeatherEffects } from './ambience/Ambience';
import { FloorPlan2D } from './FloorPlan2D';
import { FloorSwitcher } from './FloorSwitcher';
import { SceneEmpty } from './SceneEmpty';
import { useScene } from './three/sceneStore';

// three.js and the model builder load in a separate chunk so the controls are usable immediately.
const HomeCanvas = lazy(() => import('./three/HomeCanvas'));

class SceneBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.warn('[thuis] 3D view failed, falling back to the flat plan', error);
    this.props.onError();
  }
  override render() {
    return this.state.failed ? <FloorPlan2D /> : this.props.children;
  }
}

const SECTION_HINT: Record<string, TKey> = {
  lights: 'scene.hint.lights',
  climate: 'scene.hint.climate',
  music: 'scene.hint.music',
  vacuum: 'scene.hint.vacuum',
};

/** Small and quiet, in the middle of the free area; only appears if loading takes a moment. */
function SceneSpinner() {
  const t = useT();
  const insets = useScene((s) => s.insets);
  return (
    <motion.div
      className="scene-spinner"
      role="status"
      style={{ top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { ...ENTER, delay: 0.3 } }}
      exit={{ opacity: 0, transition: EXIT }}
    >
      <span className="scene-spinner__ring" aria-hidden="true" />
      <span className="sr-only">{t('scene.loading')}</span>
    </motion.div>
  );
}

/**
 * A room picked on another floor (from the panel, a widget or a search) shows
 * that floor, and keeps showing it after the room is closed again: the floor
 * switcher follows the selection. (setFloor would clear the selection, so the
 * floor is set directly.)
 */
function useFloorFollowsSelection(plan: HomePlan) {
  const selected = useUi((s) => s.selectedRoom);
  useEffect(() => {
    const floor = floorOfRoom(plan, selected);
    if (floor && useUi.getState().floorId !== floor.id) useUi.setState({ floorId: floor.id });
  }, [plan, selected]);
}

export function ScenePane({ layout }: { layout: LayoutMode }) {
  const t = useT();
  const plan = usePlan();
  const floor = useActiveFloor();
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const resetView = useUi((s) => s.resetView);
  const section = useUi((s) => s.section);
  const selected = useUi((s) => s.selectedRoom);
  const modelReady = useScene((s) => s.modelReady);
  const ambience = usePrefs((s) => s.ambience);
  const webgl = useMemo(webglAvailable, []);
  const [failed, setFailed] = useState(false);
  const drawn = hasDrawing(plan) && !!floor;
  // "2D" is the same model seen from straight above; the flat plan is only a fallback without WebGL.
  const threeD = webgl && !failed && drawn;
  const hint = SECTION_HINT[section];
  useFloorFollowsSelection(plan);

  return (
    <section className={`scene-pane scene-pane--${layout}`} aria-label={t('scene.label')}>
      {(threeD || !drawn) && ambience && <SkyBackdrop />}
      <div className="scene-pane__stage">
        {drawn &&
          floor &&
          (threeD ? (
            <SceneBoundary onError={() => setFailed(true)}>
              <Suspense fallback={null}>
                <HomeCanvas plan={plan} floor={floor} />
              </Suspense>
            </SceneBoundary>
          ) : (
            <FloorPlan2D />
          ))}
      </div>
      {threeD && ambience && <WeatherEffects />}
      <AnimatePresence>{threeD && !modelReady && <SceneSpinner key="spinner" />}</AnimatePresence>
      {!drawn && <SceneEmpty />}

      <div className="scene-pane__top">
        <ConnectionPill />
        <RemotePill />
        <AnimatePresence>
          {drawn && hint && !selected && (
            <motion.span
              className="scene-hint"
              initial={{ opacity: 0, transform: 'translateY(-4px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)', transition: ENTER }}
              exit={{ opacity: 0, transition: EXIT }}
            >
              {t(hint)}
            </motion.span>
          )}
        </AnimatePresence>
        <div className="scene-pane__tools">
          {drawn && <FloorSwitcher />}
          {threeD && (
            <Segmented
              size="sm"
              label={t('scene.view')}
              value={view}
              onChange={setView}
              options={[
                { value: '3d', label: t('scene.view3d') },
                { value: 'top', label: t('scene.view2d') },
              ]}
            />
          )}
          {threeD && <IconButton icon="recenter" label={t('scene.overview')} variant="glass" size="sm" onClick={resetView} />}
        </div>
      </div>

      {drawn && !threeD && (
        <p className="scene-pane__note">
          <Icon name="info" size={14} /> {t('scene.noWebgl')}
        </p>
      )}
    </section>
  );
}
