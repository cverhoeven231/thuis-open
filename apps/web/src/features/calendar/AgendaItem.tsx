import type { CalendarEvent } from '@thuis/shared';
import { eventTimeParts } from './model';

/** One event in a list: its calendar's colour, the time on this day, what and where. */
export function AgendaItem({ event: e, day, color, owner }: { event: CalendarEvent; day: string; color?: string; owner?: string }) {
  // The start alone when there's little room ("09:30", "All day"): the rest is its own part.
  const { main, rest } = eventTimeParts(e, day);
  return (
    <li className="agenda__item">
      <span className="agenda__bar" style={{ background: color }} aria-hidden="true" />
      <span className="agenda__time tabular">
        {main}
        {rest && <span className="agenda__time-rest">{rest}</span>}
      </span>
      <span className="agenda__text">
        <strong>{e.summary}</strong>
        <span>{[owner, e.location].filter(Boolean).join(' · ')}</span>
      </span>
    </li>
  );
}
