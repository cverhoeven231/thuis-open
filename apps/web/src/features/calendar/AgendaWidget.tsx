import { useMemo, useRef } from 'react';
import { Icon } from '../../components/Icon';
import { useNow } from '../../lib/environment';
import { useApp } from '../../state/store';
import { rectOf, useUi } from '../../state/ui';
import { AgendaItem } from './AgendaItem';
import { calendarColors, dayKey, eventsOn, stillToCome } from './model';
import { homeRange, useCalendar } from './useCalendar';
import { currentLocale, useT } from '../../i18n';

/** At most this many events per day on the home screen; the big agenda has them all. */
const PER_DAY = 4;

/** "Work", "Work and Personal", "Work, Personal and Holidays" (in the current language). */
const names = (list: string[]) => new Intl.ListFormat(currentLocale(), { type: 'conjunction' }).format(list);

/**
 * Agenda: what's still to come today, and tomorrow, from the mapped
 * calendars that belong on the home screen (one can be left out of this list
 * in the mapping, e.g. a work calendar), each in its colour with whose it is. Tapping it
 * opens the big agenda with every calendar. Only when calendars are mapped.
 */
export function AgendaWidget() {
  const t = useT();
  const hasCalendars = useApp((s) => s.mapping.entities.some((e) => e.role === 'calendar'));
  const hiddenKey = useApp((s) =>
    s.mapping.entities
      .filter((e) => e.role === 'calendar' && e.hideOnHome)
      .map((e) => e.entityId)
      .join(','),
  );
  const hidden = useMemo(() => new Set(hiddenKey ? hiddenKey.split(',') : []), [hiddenKey]);
  const now = useNow(60_000);
  const today = dayKey(now);
  const range = useMemo(() => homeRange(now), [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, error } = useCalendar(range.from, range.to);
  const openAgenda = useUi((s) => s.openAgenda);
  const ref = useRef<HTMLElement>(null);
  const colors = useMemo(() => calendarColors(data?.calendars ?? []), [data]);
  const owners = useMemo(() => new Map((data?.calendars ?? []).map((c) => [c.entityId, c.name])), [data]);
  if (!hasCalendars) return null;

  const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const days = [
    { key: today, title: t('calendar.today'), events: data ? stillToCome(eventsOn(data.events, today), now) : [] },
    { key: tomorrow, title: t('calendar.tomorrow'), events: data ? eventsOn(data.events, tomorrow) : [] },
  ].map((d) => ({
    ...d,
    shown: d.events.filter((e) => !hidden.has(e.calendar)),
    // Calendars left out of the list that do have something: named, so "nothing planned" isn't a lie.
    elsewhere: [...new Set(d.events.filter((e) => hidden.has(e.calendar)).map((e) => owners.get(e.calendar) ?? e.calendar))],
  }));

  return (
    <section ref={ref} className="widget widget--agenda" aria-label={t('calendar.title')}>
      <button type="button" className="widget__cover" aria-label={t('calendar.widget.open')} onClick={() => openAgenda(null, rectOf(ref.current))} />
      <Icon name="chevronRight" size={16} className="widget--agenda__chevron" />
      {error && !data && <p className="agenda__empty">{t('calendar.widget.unavailable')}</p>}
      {days.map((d) => (
        <div key={d.key} className="agenda__day">
          <h3 className="agenda__day-title">
            {d.title}
            {d.shown.length > PER_DAY && <span>+{d.shown.length - PER_DAY}</span>}
          </h3>
          {data && d.shown.length === 0 ? (
            <p className="agenda__empty">
              {d.elsewhere.length
                ? t(d.key === today ? 'calendar.widget.onlyStill' : 'calendar.widget.only', { names: names(d.elsewhere) })
                : d.key === today
                  ? t('calendar.widget.nothingMore')
                  : t('calendar.nothingPlanned')}
            </p>
          ) : (
            <ul className="agenda">
              {d.shown.slice(0, PER_DAY).map((e, i) => (
                <AgendaItem
                  key={`${e.calendar}-${e.start}-${i}`}
                  event={e}
                  day={d.key}
                  color={colors.get(e.calendar)}
                  owner={owners.get(e.calendar)}
                />
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
