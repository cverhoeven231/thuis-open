import { AnimatePresence, motion } from 'motion/react';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { dismissToast, useApp } from '../../state/store';
import { EXIT, SPRING } from '../../lib/motion';

const ICON = { info: 'info', error: 'warning', warning: 'warning', success: 'check' } as const;

export function Toasts() {
  const t = useT();
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite" aria-relevant="additions">
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            layout
            className={`toast toast--${item.tone}`}
            role={item.tone === 'error' ? 'alert' : 'status'}
            // Enters from below and leaves the same way, faster.
            initial={{ opacity: 0, transform: 'translateY(16px) scale(0.96)' }}
            animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
            exit={{ opacity: 0, transform: 'translateY(8px) scale(0.97)', transition: EXIT }}
            transition={SPRING}
          >
            <Icon name={ICON[item.tone]} size={20} />
            <div className="toast__body">
              <strong>{item.title}</strong>
              {item.detail && <span>{item.detail}</span>}
            </div>
            <button type="button" className="toast__close" aria-label={t('common.close')} onClick={() => dismissToast(item.id)}>
              <Icon name="close" size={16} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
