/**
 * A small alert over the editor for choices that lose work (deleting a floor,
 * closing with unsaved changes). Esc or a tap outside picks the safe option.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import { Button } from '../../../components/ui';

export interface ConfirmAction {
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  onClick: () => void;
}

interface ConfirmRequest {
  title: string;
  body?: ReactNode;
  /** The safe way out (Esc, tap outside). */
  cancel: string;
  actions: ConfirmAction[];
}

const useConfirm = create<{ request: ConfirmRequest | null }>(() => ({ request: null }));

export function askConfirm(request: ConfirmRequest) {
  useConfirm.setState({ request });
}

export const confirmOpen = () => useConfirm.getState().request !== null;

const close = () => useConfirm.setState({ request: null });

export function ConfirmHost() {
  const request = useConfirm((s) => s.request);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!request) return;
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLButtonElement>('.pl-confirm__actions .btn--primary, .pl-confirm__actions button:last-child')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [request]);
  if (!request) return null;
  // Three choices don't fit side by side: stack them, the main one first and the safe one last.
  const stacked = request.actions.length > 1;
  const cancel = (
    <Button variant="secondary" onClick={close}>
      {request.cancel}
    </Button>
  );
  return (
    <div className="pl-confirm" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={ref} className="pl-confirm__card" role="alertdialog" aria-modal="true" aria-labelledby="pl-confirm-title">
        <h2 id="pl-confirm-title" className="pl-confirm__title">
          {request.title}
        </h2>
        {request.body && <div className="pl-confirm__body">{request.body}</div>}
        <div className={`pl-confirm__actions${stacked ? ' is-stacked' : ''}`}>
          {!stacked && cancel}
          {(stacked ? [...request.actions].reverse() : request.actions).map((a) => (
            <Button
              key={a.label}
              variant={a.variant ?? 'primary'}
              onClick={() => {
                close();
                a.onClick();
              }}
            >
              {a.label}
            </Button>
          ))}
          {stacked && cancel}
        </div>
      </div>
    </div>
  );
}
