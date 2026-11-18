import { AnimatePresence, motion } from 'motion/react';
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { useT } from '../i18n';
import { EXIT, SPRING_SNAPPY } from '../lib/motion';

type Tone = 'ink' | 'light' | 'heat' | 'cool' | 'sage' | 'music' | 'danger' | 'demo' | 'warn';

export function Button({
  children,
  icon,
  variant = 'secondary',
  size = 'md',
  pending,
  className = '',
  ...rest
}: {
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  pending?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`btn btn--${variant} btn--${size}${pending ? ' is-pending' : ''} ${className}`}
      aria-busy={pending || undefined}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 18 : 20} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'md',
  active,
  pending,
  className = '',
  ...rest
}: {
  icon: IconName;
  label: string;
  variant?: 'ghost' | 'filled' | 'primary' | 'glass';
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  pending?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn icon-btn--${variant} icon-btn--${size}${active ? ' is-active' : ''}${pending ? ' is-pending' : ''} ${className}`}
      aria-busy={pending || undefined}
      {...rest}
    >
      <Icon name={icon} size={size === 'lg' ? 26 : size === 'sm' ? 18 : 22} />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  size = 'md',
  animated = true,
}: {
  value: T | null;
  options: Array<{ value: T; label: string; icon?: IconName }>;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  /** Static thumb for scrollable forms that frequently mount/unmount. */
  animated?: boolean;
}) {
  const id = useId();
  return (
    <div className={`segmented segmented--${size}`} role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            className={`segmented__option${selected ? ' is-selected' : ''}`}
            onClick={() => !selected && onChange(o.value)}
          >
            {selected && (animated ? (
              <motion.span
                layoutId={`seg-${id}`}
                className="segmented__thumb"
                transition={SPRING_SNAPPY}
              />
            ) : <span className="segmented__thumb" />)}
            <span className="segmented__label">
              {o.icon && <Icon name={o.icon} size={18} />}
              {o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Section({
  title,
  action,
  children,
  className = '',
  description,
  anchor,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  description?: ReactNode;
  /** Search target id in Settings. */
  anchor?: string;
}) {
  return (
    <section className={`section ${className}`} data-setting={anchor}>
      {(title || action) && (
        <header className="section__header">
          {title && <h3 className="section__title">{title}</h3>}
          {action && <div className="section__action">{action}</div>}
        </header>
      )}
      {description && <p className="section__description">{description}</p>}
      {children}
    </section>
  );
}

export function Chip({
  children,
  tone = 'ink',
  icon,
  onClick,
  selected,
  disabled,
  pending,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  icon?: IconName;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  pending?: boolean;
  title?: string;
}) {
  const className = `chip chip--${tone}${selected ? ' is-selected' : ''}${onClick ? ' is-interactive' : ''}${pending ? ' is-pending' : ''}`;
  const content = (
    <>
      {icon && <Icon name={icon} size={16} />}
      <span>{children}</span>
    </>
  );
  return onClick ? (
    <button type="button" className={className} onClick={onClick} disabled={disabled} aria-pressed={selected} title={title}>
      {content}
    </button>
  ) : (
    <span className={className} title={title}>
      {content}
    </span>
  );
}

export function StatusDot({ tone, pulse }: { tone: 'ok' | 'warn' | 'danger' | 'idle' | 'demo'; pulse?: boolean }) {
  return <span className={`status-dot status-dot--${tone}${pulse ? ' is-pulsing' : ''}`} aria-hidden="true" />;
}

/** Small inline state for a control: pending (dots) → confirmed (tick, briefly). */
export function SyncMark({ pending, confirmedAt }: { pending?: boolean; confirmedAt?: number }) {
  const t = useT();
  const recentlyConfirmed = !pending && confirmedAt !== undefined && Date.now() - confirmedAt < 1800;
  return (
    <span className="sync-mark" aria-live="polite">
      <AnimatePresence initial={false} mode="wait">
        {pending ? (
          <motion.span
            key="pending"
            className="sync-mark__pending"
            initial={{ opacity: 0, transform: 'scale(0.6)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transform: 'scale(0.6)', transition: EXIT }}
            aria-label={t('app.sync.pending')}
          >
            <i />
            <i />
            <i />
          </motion.span>
        ) : recentlyConfirmed ? (
          <motion.span
            key={`ok-${confirmedAt}`}
            className="sync-mark__ok"
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.1, 1, 1] }}
            transition={{ duration: 1.6, times: [0, 0.15, 0.7, 1] }}
            aria-label={t('app.sync.confirmed')}
          >
            <Icon name="check" size={14} strokeWidth={2.4} />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} size={26} />
      </span>
      <strong className="empty__title">{title}</strong>
      {children && <p className="empty__text">{children}</p>}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', icon, title, children, action }: { tone?: 'info' | 'warn' | 'danger' | 'demo'; icon?: IconName; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice notice--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={icon ?? (tone === 'info' ? 'info' : 'warning')} size={20} />
      <div className="notice__body">
        <strong>{title}</strong>
        {children && <div className="notice__text">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function BatteryLevel({ level, compact }: { level: number | null; compact?: boolean }) {
  const t = useT();
  if (level === null) return <span className="battery battery--unknown">–</span>;
  const tone = level <= 15 ? 'danger' : level <= 30 ? 'warn' : 'ok';
  return (
    <span className={`battery battery--${tone}`} title={t('app.battery', { level: Math.round(level) })}>
      <span className="battery__shell" aria-hidden="true">
        <span className="battery__fill" style={{ width: `${Math.max(6, Math.min(100, level))}%` }} />
      </span>
      {!compact && <span className="tabular">{Math.round(level)}%</span>}
    </span>
  );
}
