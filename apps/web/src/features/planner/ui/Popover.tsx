/**
 * A small glass card under a button, for short choices (adding a floor, the
 * list of warnings). Closes on Esc and on a tap outside.
 */
import { useEffect, useRef, type ReactNode } from 'react';

export function Popover({ open, onClose, children, align = 'start', className = '' }: { open: boolean; onClose: () => void; children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      if (el && !el.contains(e.target as Node) && !el.parentElement?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, onClose]);
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>('button, input, select')?.focus({ preventScroll: true });
  }, [open]);
  if (!open) return null;
  return (
    <div ref={ref} className={`pl-popover pl-popover--${align} ${className}`} role="dialog">
      {children}
    </div>
  );
}
