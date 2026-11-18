/**
 * The first thing on an empty plan: what to do, in one sentence, and three
 * ways to start (draw, the example house, or trace a drawing).
 */
import { motion } from 'motion/react';
import { useState } from 'react';
import { Icon, type IconName } from '../../../components/Icon';
import { useT, type TKey } from '../../../i18n';
import { ENTER } from '../../../lib/motion';
import { currentFloor, dismissWelcome, setTool, startFromExample } from '../store';
import { ImagePicker } from './TracingImageSection';

function Choice({ icon, title, text, onClick, primary, busy }: { icon: IconName; title: string; text?: string; onClick: () => void; primary?: boolean; busy?: boolean }) {
  return (
    <button type="button" className={`pl-welcome__choice${primary ? ' is-primary' : ''}`} onClick={onClick} disabled={busy} aria-busy={busy || undefined}>
      <span className="pl-welcome__icon">
        <Icon name={icon} size={22} />
      </span>
      <span className="pl-welcome__text">
        <strong>{title}</strong>
        {text && <small>{text}</small>}
      </span>
      <Icon name="chevronRight" size={18} className="pl-welcome__chevron" />
    </button>
  );
}

export function Welcome() {
  const t = useT();
  const floor = currentFloor();
  const [error, setError] = useState<TKey | null>(null);
  return (
    <motion.div className="pl-welcome" initial={{ opacity: 0, transform: 'translateY(8px) scale(0.98)' }} animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }} transition={ENTER}>
      <div className="pl-welcome__art" aria-hidden="true">
        <svg viewBox="0 0 120 80" width="120" height="80">
          <path d="M14 70V14h56v22h36v34z" className="pl-welcome__walls" />
          <path d="M70 36v18M48 14v28M14 42h34" className="pl-welcome__inner" />
          <path d="M36 70v-8a8 8 0 0 1 8-8" className="pl-welcome__door" />
        </svg>
      </div>
      <h2 className="pl-welcome__title">{t('planner.welcome.title')}</h2>
      <p className="pl-welcome__body">{t('planner.welcome.body')}</p>
      <div className="pl-welcome__choices">
        <Choice
          primary
          icon="rectangle"
          title={t('planner.welcome.start')}
          text={t('planner.hints.box')}
          onClick={() => {
            dismissWelcome();
            setTool('box');
          }}
        />
        <Choice icon="home" title={t('planner.welcome.example')} text={t('planner.welcome.exampleHelp')} onClick={startFromExample} />
        {floor && (
          <ImagePicker
            floor={floor}
            onError={(key) => {
              setError(key);
              if (!key) dismissWelcome();
            }}
          >
            {(open, busy) => <Choice icon="image" title={t('planner.welcome.trace')} text={t('planner.welcome.traceHelp')} onClick={open} busy={busy} />}
          </ImagePicker>
        )}
      </div>
      {error && <p className="pl-error">{t(error)}</p>}
    </motion.div>
  );
}
