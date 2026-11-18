import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { getState } from '../../state/store';
import { useUi } from '../../state/ui';
import { EXIT, SPRING } from '../../lib/motion';

const CHECK_EVERY_MS = 30 * 60 * 1000;
const IDLE_BEFORE_AUTO_UPDATE_MS = 3 * 60 * 1000;

/**
 * A new version waits until the user chooses to update, or until the app has
 * been left alone for a few minutes with nothing in progress. It never reloads
 * in the middle of an interaction (wall panels would otherwise never update).
 */
export function UpdatePrompt() {
  const t = useT();
  const lastInteraction = useRef(Date.now());
  // "Later" only hides the prompt; the idle auto-update still applies the new version.
  const [dismissed, setDismissed] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      window.setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registration.update();
      }, CHECK_EVERY_MS);
    },
  });

  useEffect(() => {
    const mark = () => (lastInteraction.current = Date.now());
    window.addEventListener('pointerdown', mark, { passive: true });
    window.addEventListener('keydown', mark);
    return () => {
      window.removeEventListener('pointerdown', mark);
      window.removeEventListener('keydown', mark);
    };
  }, []);

  useEffect(() => {
    if (!needRefresh) return;
    const timer = window.setInterval(() => {
      const idle = Date.now() - lastInteraction.current > IDLE_BEFORE_AUTO_UPDATE_MS;
      const busy = Object.keys(getState().overlays).length > 0 || useUi.getState().selectedRoom !== null;
      if (idle && !busy && document.visibilityState === 'visible') void updateServiceWorker(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [needRefresh, updateServiceWorker]);

  return (
    <AnimatePresence>
      {needRefresh && !dismissed && (
        <motion.div
          className="update-prompt"
          role="status"
          initial={{ opacity: 0, transform: 'translateX(-50%) translateY(-16px)' }}
          animate={{ opacity: 1, transform: 'translateX(-50%) translateY(0px)' }}
          exit={{ opacity: 0, transform: 'translateX(-50%) translateY(-16px)', transition: EXIT }}
          transition={SPRING}
        >
          <Icon name="sparkle" size={20} />
          <span>{t('app.update.available')}</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void updateServiceWorker(true)}>
            {t('app.update.update')}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDismissed(true)}>
            {t('app.update.later')}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
