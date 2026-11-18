import type { ReactNode } from 'react';

export function PanelTitle({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="panel-title">
      <div>
        <h1 className="panel-title__title">{title}</h1>
        {subtitle && <p className="panel-title__subtitle">{subtitle}</p>}
      </div>
      {action && <div className="panel-title__action">{action}</div>}
    </header>
  );
}
