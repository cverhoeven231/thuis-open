import { motion } from 'motion/react';
import { SPRING_SNAPPY } from '../lib/motion';

interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  tone?: 'ink' | 'light' | 'heat' | 'sage' | 'music';
  disabled?: boolean;
  pending?: boolean;
  size?: 'md' | 'lg';
}

/** Switch with a spring knob. `pending` keeps the new position but shows it isn't confirmed yet. */
export function Toggle({ checked, onChange, label, tone = 'ink', disabled, pending, size = 'md' }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={pending || undefined}
      disabled={disabled}
      className={`toggle toggle--${size} toggle--${tone}${checked ? ' is-on' : ''}${pending ? ' is-pending' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <motion.span
        className="toggle__knob"
        layout
        transition={SPRING_SNAPPY}
      />
    </button>
  );
}
