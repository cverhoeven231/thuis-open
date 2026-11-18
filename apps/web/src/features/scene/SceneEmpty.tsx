import { motion } from 'motion/react';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui';
import { useT } from '../../i18n';
import { useReducedMotionPref } from '../../lib/environment';
import { ENTER } from '../../lib/motion';
import { useRemote } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { useScene } from './three/sceneStore';

/**
 * In place of the 3D home while the plan has nothing drawn yet: a quiet card
 * in the middle of the free area that leads to the floor plan editor. From
 * outside the home (remote) the editor isn't offered.
 */
export function SceneEmpty() {
  const t = useT();
  const insets = useScene((s) => s.insets);
  const remote = useRemote();
  const openPlanner = useUi((s) => s.openPlanner);
  const reduced = useReducedMotionPref();
  return (
    <div className="scene-empty" style={{ top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left }}>
      <motion.div
        className="scene-empty__card"
        initial={reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(6px) scale(0.98)' }}
        animate={{ opacity: 1, transform: 'translateY(0px) scale(1)', transition: ENTER }}
      >
        <span className="scene-empty__icon" aria-hidden="true">
          <Icon name="plan" size={26} />
        </span>
        <h2 className="scene-empty__title">{t('scene.empty.title')}</h2>
        <p className="scene-empty__body">{t('scene.empty.body')}</p>
        {remote ? (
          <p className="scene-empty__note">{t('scene.empty.remote')}</p>
        ) : (
          <Button variant="primary" icon="plan" onClick={openPlanner}>
            {t('scene.empty.action')}
          </Button>
        )}
      </motion.div>
    </div>
  );
}
