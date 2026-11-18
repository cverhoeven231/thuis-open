import type { CalendarEvents } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { useApp } from '../../state/store';
import { api } from '../settings/api';

const REFRESH_MS = 5 * 60_000;
/** One request covers the month on screen and the days around today. */
const cache = new Map<string, { at: number; data: CalendarEvents }>();

/**
 * Events of the mapped calendars between two moments, kept fresh every few
 * minutes and when the app comes back into view. Nothing is fetched when no
 * calendar is mapped. While loading again, the previous events stay.
 */
export function useCalendar(from: Date, to: Date): { data: CalendarEvents | null; error: string | null } {
  const mapped = useApp((s) =>
    s.mapping.entities
      .filter((e) => e.role === 'calendar')
      .map((e) => `${e.entityId}:${e.label ?? ''}:${e.color ?? ''}`)
      .join(','),
  );
  const key = `${from.toISOString()}|${to.toISOString()}|${mapped}`;
  const [data, setData] = useState<CalendarEvents | null>(() => cache.get(key)?.data ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mapped) {
      setData(null);
      return;
    }
    let alive = true;
    const load = (force = false) => {
      const hit = cache.get(key);
      if (hit && !force && Date.now() - hit.at < REFRESH_MS) {
        setData(hit.data);
        return;
      }
      api
        .calendarEvents(from, to)
        .then((d) => {
          cache.set(key, { at: Date.now(), data: d });
          if (cache.size > 6) cache.delete(cache.keys().next().value!);
          if (alive) {
            setData(d);
            setError(null);
          }
        })
        .catch((e: Error) => alive && setError(e.message));
    };
    load();
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(true), REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { data: mapped ? data : null, error };
}

/** The period the home screen needs: the month grid on screen and today and tomorrow. */
export function homeRange(now: Date): { from: Date; to: Date } {
  const year = now.getFullYear();
  const month = now.getMonth();
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const from = new Date(year, month, 1 - offset);
  const gridEnd = new Date(year, month, 1 - offset + Math.ceil((offset + days) / 7) * 7);
  const twoDays = new Date(year, month, now.getDate() + 2);
  return { from, to: gridEnd > twoDays ? gridEnd : twoDays };
}
