import type { CalendarEvent } from '@thuis/shared';
import { animate, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/ui';
import { useNow, useReducedMotionPref, type LayoutMode } from '../../lib/environment';
import { EASE_DRAWER, ENTER, EXIT, EXIT_SURFACE, SPRING_SHEET } from '../../lib/motion';
import { useUi } from '../../state/ui';
import { AgendaItem } from './AgendaItem';
import {
  addDays,
  allDayBars,
  calendarColors,
  dayKey,
  dayStart,
  eventsOn,
  eventTime,
  hourRange,
  isoWeek,
  MIN_BLOCK_MINUTES,
  span,
  timedBlocks,
  weekDays,
  weekStart,
  type TimedBlock,
} from './model';
import { useCalendar } from './useCalendar';
import { currentLocale, useLang, useT } from '../../i18n';

/** Date formatters in the current language, made once per language and style. */
const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(locale, options)));
  return f;
}
const weekdayShort = (d: Date) => fmt({ weekday: 'short' }).format(d);
const longDate = (d: Date) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(d);

/** The all-day strip shows this many rows; more becomes "+n" per day, tap to see all. */
const MAX_LANES = 3;
/** The open/close movement: the iOS drawer curve, like other large surfaces. */
const GROW = { duration: 0.42, ease: EASE_DRAWER } as const;

/** "12–18 October", "28 Sept – 4 Oct", with the year when it isn't this year (in the current language's order). */
function weekLabel(days: string[]): string {
  const a = dayStart(days[0]!);
  const b = dayStart(days[6]!);
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: a.getMonth() === b.getMonth() ? 'long' : 'short' };
  if (b.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return fmt(options).formatRange(a, b);
}

const inset = (top: number, right: number, bottom: number, left: number, radius: number) =>
  `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;

/**
 * The big agenda: a week of every mapped calendar (also those left out of
 * the home screen's list), fullscreen over the home like Insights. On
 * the iPad a week of hours with an all-day strip; on the phone the week's
 * days as a list. It grows out of what was tapped (the agenda widget or a
 * day in the month) and shrinks back into it. Read-only.
 */
export function AgendaScreen({ layout }: { layout: LayoutMode }) {
  const t = useT();
  const reduced = useReducedMotionPref();
  const setSection = useUi((s) => s.setSection);
  const startDay = useUi((s) => s.agendaDay);
  const origin = useUi((s) => s.agendaOrigin);
  const now = useNow(60_000);
  const today = dayKey(now);
  const phone = layout === 'phone';

  const [focus, setFocus] = useState(() => startDay ?? today);
  const monday = weekStart(focus);
  const days = useMemo(() => weekDays(monday), [monday]);
  const range = useMemo(() => ({ from: dayStart(monday), to: dayStart(addDays(monday, 7)) }), [monday]);
  const { data, error } = useCalendar(range.from, range.to);
  // While another week loads, the previous answer is still there: not for these days.
  const current = data && data.from === range.from.toISOString() ? data : null;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const calendars = data?.calendars ?? [];
  const colors = useMemo(() => calendarColors(data?.calendars ?? []), [data]);
  const owners = useMemo(() => new Map((data?.calendars ?? []).map((c) => [c.entityId, c.name])), [data]);
  const events = useMemo(() => (current ? current.events.filter((e) => !hidden.has(e.calendar)) : []), [current, hidden]);
  const toggle = (id: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const close = () => setSection(useUi.getState().previousSection);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSection(useUi.getState().previousSection);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSection]);

  // Grow out of the tapped element: the screen is laid out at full size and revealed from that rectangle.
  const ref = useRef<HTMLElement>(null);
  const [shape, setShape] = useState<{ from: string; to: string } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (reduced || !origin || !el) return;
    const r = el.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const from = inset(
      Math.max(0, origin.top - r.top),
      Math.max(0, r.right - origin.right),
      Math.max(0, r.bottom - origin.bottom),
      Math.max(0, origin.left - r.left),
      Math.min(24, (origin.bottom - origin.top) / 2),
    );
    const to = inset(0, 0, 0, 0, radius);
    el.style.clipPath = from;
    const controls = animate(el, { clipPath: [from, to] }, GROW);
    // Unclipped afterwards, so the screen's own shadow shows.
    controls.then(() => (el.style.clipPath = ''));
    setShape({ from, to });
    return () => controls.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const grows = !!origin && !reduced;
  const legend = calendars.length > 1 && (
    <div className="agenda-legend" role="group" aria-label={t('calendar.screen.showCalendars')}>
      {calendars.map((c) => (
        <button
          key={c.entityId}
          type="button"
          className={`agenda-legend__item${hidden.has(c.entityId) ? ' is-off' : ''}`}
          aria-pressed={!hidden.has(c.entityId)}
          onClick={() => toggle(c.entityId)}
        >
          <span className="agenda-legend__dot" style={{ '--cal': colors.get(c.entityId) } as CSSProperties} aria-hidden="true" />
          {c.name}
        </button>
      ))}
    </div>
  );

  return (
    <motion.section
      ref={ref}
      className={`settings-screen agenda-screen settings-screen--${layout}`}
      aria-label={t('calendar.title')}
      initial={grows ? false : reduced ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.98)' }}
      animate={{ opacity: 1, transform: 'scale(1)', transition: reduced ? ENTER : SPRING_SHEET }}
      exit={
        shape
          ? {
              clipPath: [shape.to, shape.from],
              opacity: [1, 1, 0],
              transition: { ...GROW, duration: 0.34, opacity: { duration: 0.34, times: [0, 0.75, 1] } },
            }
          : reduced
            ? { opacity: 0, transition: EXIT }
            : { opacity: 0, transform: 'scale(0.98)', transition: EXIT_SURFACE }
      }
    >
      <motion.div
        className="agenda-screen__inner"
        initial={grows ? { opacity: 0 } : false}
        animate={{ opacity: 1, transition: { duration: 0.22, delay: 0.1 } }}
        exit={grows ? { opacity: 0, transition: { duration: 0.12 } } : undefined}
      >
        <header className="settings-screen__header agenda-header">
          <h1 className="settings-screen__title">{t('calendar.title')}</h1>
          <div className="insights-period agenda-header__period">
            <button type="button" className="insights-period__step" aria-label={t('calendar.screen.previousWeek')} onClick={() => setFocus(addDays(monday, -7))}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <div className="insights-period__label" aria-live="polite">
              <strong>{t('calendar.screen.week', { week: isoWeek(monday) })}</strong>
              <span>{weekLabel(days)}</span>
            </div>
            <button type="button" className="insights-period__step" aria-label={t('calendar.screen.nextWeek')} onClick={() => setFocus(addDays(monday, 7))}>
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
          <button type="button" className="agenda-header__today" disabled={monday === weekStart(today)} onClick={() => setFocus(today)}>
            {t('calendar.today')}
          </button>
          {legend}
          <button type="button" className="settings-screen__done" onClick={close}>
            {t('common.done')}
          </button>
        </header>
        <div className={`agenda-screen__body${data && !current ? ' is-loading' : ''}`} aria-busy={!current}>
          {data?.simulated && <p className="agenda-screen__note">{t('calendar.screen.simulated')}</p>}
          {error && !data && (
            <Notice tone="danger" title={t('calendar.unavailable')}>
              {error}
            </Notice>
          )}
          {current && current.errors.length > 0 && (
            <Notice tone="warn" title={t('calendar.screen.partlyRead')}>
              {current.errors.map((e) => owners.get(e.entityId) ?? e.entityId).join(', ')}: {current.errors[0]!.message.toLowerCase()}.
            </Notice>
          )}
          {phone ? (
            <WeekList days={days} events={events} today={today} focus={focus} colors={colors} owners={owners} loaded={!!current} />
          ) : (
            <WeekGrid days={days} events={events} today={today} now={now} colors={colors} owners={owners} />
          )}
        </div>
      </motion.div>
    </motion.section>
  );
}

interface WeekProps {
  days: string[];
  events: CalendarEvent[];
  today: string;
  colors: Map<string, string>;
  owners: Map<string, string>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const calStyle = (color: string | undefined, extra?: CSSProperties) => ({ '--cal': color ?? 'var(--ink-3)', ...extra }) as CSSProperties;

/** iPad: seven columns of hours, all-day events in a strip above them, a line at the current time. */
function WeekGrid({ days, events, today, now, colors, owners }: WeekProps & { now: Date }) {
  const t = useT();
  const bars = useMemo(() => allDayBars(events, days[0]!), [events, days]);
  const blocks = useMemo(() => days.map((d) => timedBlocks(events, d)), [events, days]);
  const [first, last] = hourRange(blocks.flat());
  const hours = last - first;
  const [expanded, setExpanded] = useState(false);
  const lanes = bars.reduce((m, b) => Math.max(m, b.lane + 1), 0);
  const cap = expanded || lanes <= MAX_LANES ? lanes : MAX_LANES - 1;
  const more = days.map((_, i) => bars.filter((b) => b.lane >= cap && b.from <= i && b.to > i).length);
  const hasMore = more.some((n) => n > 0);

  // Small screens scroll the hours: start at the first thing planned, or now.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || el.scrollHeight <= el.clientHeight) return;
    const isThisWeek = days.includes(today);
    const firstStart = Math.min(...blocks.flat().map((b) => b.start), 24 * 60);
    const target = isThisWeek ? now.getHours() * 60 + now.getMinutes() - 60 : firstStart;
    el.scrollTop = ((target - first * 60) / (hours * 60)) * el.scrollHeight;
    // Once per week shown, not on every refresh.
  }, [days[0]]); // eslint-disable-line react-hooks/exhaustive-deps

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowAt = nowMinutes >= first * 60 && nowMinutes <= last * 60 ? ((nowMinutes - first * 60) / (hours * 60)) * 100 : null;

  return (
    <div className="week">
      <div className="week__row week__head">
        <span />
        {days.map((d) => (
          <div key={d} className={`week__day-head${d === today ? ' is-today' : ''}`}>
            <span>{weekdayShort(dayStart(d))}</span>
            <strong>{dayStart(d).getDate()}</strong>
          </div>
        ))}
      </div>

      {lanes > 0 && (
        <div className="week__row week__allday">
          <span className="week__gutter-label">{t('calendar.screen.allDay')}</span>
          <div
            className="week__bars"
            style={{ gridTemplateRows: `repeat(${cap + (hasMore || (expanded && lanes > MAX_LANES) ? 1 : 0)}, 24px)` }}
          >
            {bars
              .filter((b) => b.lane < cap)
              .map((b, i) => (
                <div
                  key={`${b.event.calendar}-${b.event.start}-${i}`}
                  className="week__bar"
                  style={calStyle(colors.get(b.event.calendar), { gridColumn: `${b.from + 1} / ${b.to + 1}`, gridRow: b.lane + 1 })}
                  title={[b.event.summary, owners.get(b.event.calendar)].filter(Boolean).join(' · ')}
                >
                  {b.event.summary}
                </div>
              ))}
            {more.map(
              (n, i) =>
                n > 0 && (
                  <button
                    key={`more-${days[i]}`}
                    type="button"
                    className="week__more"
                    style={{ gridColumn: i + 1, gridRow: cap + 1 }}
                    onClick={() => setExpanded(true)}
                  >
                    +{n}
                  </button>
                ),
            )}
            {expanded && lanes > MAX_LANES && (
              <button
                type="button"
                className="week__more"
                style={{ gridColumn: '1 / -1', gridRow: cap + 1 }}
                onClick={() => setExpanded(false)}
              >
                {t('calendar.screen.showLess')}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="week__scroll" ref={scrollRef}>
        <div className="week__grid" style={{ '--hours': hours } as CSSProperties}>
          <div className="week__gutter" aria-hidden="true">
            {Array.from({ length: hours }, (_, h) => (
              <span key={h} style={{ top: `${(h / hours) * 100}%` }}>
                {pad(first + h)}:00
              </span>
            ))}
          </div>
          {days.map((d, i) => (
            <div key={d} className={`week__col${d === today ? ' is-today' : ''}`} aria-label={longDate(dayStart(d))}>
              {blocks[i]!.map((b, j) => (
                <EventBlock
                  key={`${b.event.calendar}-${b.event.start}-${j}`}
                  block={b}
                  day={d}
                  first={first}
                  hours={hours}
                  now={now}
                  color={colors.get(b.event.calendar)}
                  owner={owners.get(b.event.calendar)}
                />
              ))}
              {d === today && nowAt !== null && <div className="week__now" style={{ top: `${nowAt}%` }} aria-hidden="true" />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function EventBlock({
  block: b,
  day,
  first,
  hours,
  now,
  color,
  owner,
}: {
  block: TimedBlock;
  day: string;
  first: number;
  hours: number;
  now: Date;
  color?: string;
  owner?: string;
}) {
  useLang(); // eventTime() follows the language
  const minutes = b.end - b.start;
  const top = ((b.start - first * 60) / (hours * 60)) * 100;
  const height = (Math.max(minutes, MIN_BLOCK_MINUTES) / (hours * 60)) * 100;
  const past = span(b.event)[1] <= now.getTime();
  return (
    <div
      className={`week__event${past ? ' is-past' : ''}${minutes < 40 ? ' is-short' : ''}`}
      style={calStyle(color, {
        top: `${top}%`,
        height: `${height}%`,
        left: `calc(${(b.col / b.cols) * 100}% + 2px)`,
        width: `calc(${100 / b.cols}% - 4px)`,
      })}
      title={[b.event.summary, eventTime(b.event, day), b.event.location, owner].filter(Boolean).join(' · ')}
    >
      <strong>{b.event.summary}</strong>
      {minutes >= 45 && <span className="tabular">{eventTime(b.event, day)}</span>}
      {minutes >= 90 && b.event.location && <span>{b.event.location}</span>}
    </div>
  );
}

const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Phone: the week's days under each other, opened at the day that was tapped (or today). */
function WeekList({ days, events, today, focus, colors, owners, loaded }: WeekProps & { focus: string; loaded: boolean }) {
  const t = useT();
  const refs = useRef(new Map<string, HTMLElement>());
  // Only the list scrolls (scrollIntoView would also shift the screen itself).
  useEffect(() => {
    const day = refs.current.get(days.includes(focus) ? focus : days[0]!);
    const scroller = day?.closest<HTMLElement>('.agenda-screen__body');
    if (day && scroller) scroller.scrollTop = day === refs.current.get(days[0]!) ? 0 : day.offsetTop - scroller.offsetTop - 8;
  }, [focus, days, loaded]);
  return (
    <div className="week-list">
      {days.map((d) => {
        const list = eventsOn(events, d);
        return (
          <section
            key={d}
            ref={(el) => {
              if (el) refs.current.set(d, el);
              else refs.current.delete(d);
            }}
            className={`week-list__day${d === today ? ' is-today' : ''}`}
            aria-label={longDate(dayStart(d))}
          >
            <h2 className="week-list__title">
              {capitalised(longDate(dayStart(d)))}
              {d === today && <span>{t('calendar.today')}</span>}
            </h2>
            {list.length > 0 ? (
              <ul className="agenda agenda--day">
                {list.map((e, i) => (
                  <AgendaItem
                    key={`${e.calendar}-${e.start}-${i}`}
                    event={e}
                    day={d}
                    color={colors.get(e.calendar)}
                    owner={owners.get(e.calendar)}
                  />
                ))}
              </ul>
            ) : (
              loaded && <p className="week-list__empty">{t('calendar.nothingPlanned')}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
