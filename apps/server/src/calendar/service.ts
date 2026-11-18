/**
 * Events of the mapped calendars, read through Home Assistant
 * (`calendar.get_events`): iCloud via CalDAV, Google, an ICS link
 * (Remote calendar), holidays. Thuis never talks to Apple or Google itself
 * and never sees their passwords. Read-only.
 *
 * Each calendar is asked on its own, so one that fails doesn't hide the
 * others. Results are cached briefly per period. Remote calendars (ICS links)
 * only refresh once a day in Home Assistant; when someone looks, Thuis asks
 * for a fresh copy, at most every quarter of an hour.
 */
import type { CalendarEvent, CalendarEvents } from '@thuis/shared';
import type { HomeService } from '../home';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';

const CACHE_MS = 2 * 60_000;
const REMOTE_REFRESH_MS = 15 * 60_000;
/** Longest period one request may ask for. */
export const MAX_CALENDAR_DAYS = 62;

export class CalendarError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Home Assistant's event (start/end as a date or a date-time); null when unusable. */
export function toEvent(calendar: string, raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.start !== 'string' || typeof r.end !== 'string') return null;
  const allDay = DATE_ONLY.test(r.start);
  if (!allDay && Number.isNaN(Date.parse(r.start))) return null;
  const summary = typeof r.summary === 'string' && r.summary.trim() ? r.summary.trim() : 'Event';
  const location = typeof r.location === 'string' && r.location.trim() ? r.location.trim() : null;
  return { calendar, start: r.start, end: r.end, allDay, summary, location };
}

/** Sort key: all-day events first on their day, then by start time. */
const startValue = (e: CalendarEvent) => (e.allDay ? Date.parse(`${e.start}T00:00:00`) - 1 : Date.parse(e.start));

export class CalendarService {
  private readonly cache = new Map<string, { at: number; data: CalendarEvents }>();
  private lastRemoteRefresh = 0;

  constructor(
    private readonly provider: HomeProvider,
    private readonly home: HomeService,
    private readonly logger: Logger,
  ) {}

  async events(from: Date, to: Date, now = Date.now()): Promise<CalendarEvents> {
    if (!(from < to)) throw new CalendarError(400, 'Invalid period');
    if (to.getTime() - from.getTime() > MAX_CALENDAR_DAYS * 86_400_000)
      throw new CalendarError(400, `At most ${MAX_CALENDAR_DAYS} days at a time`);

    const mapped = this.home.currentMapping().entities.filter((e) => e.role === 'calendar');
    const states = this.provider.states();
    const calendars = mapped.map((m) => {
      const name = m.label || (states.get(m.entityId)?.attributes.friendly_name as string | undefined) || m.entityId;
      return { entityId: m.entityId, name, color: m.color ?? null };
    });
    const key = `${from.toISOString()}|${to.toISOString()}|${calendars.map((c) => `${c.entityId}:${c.name}:${c.color}`).join(',')}`;
    const cached = this.cache.get(key);
    if (cached && now - cached.at < CACHE_MS) return cached.data;

    await this.refreshRemoteCalendars(
      mapped.map((m) => m.entityId),
      now,
    );

    const events: CalendarEvent[] = [];
    const errors: CalendarEvents['errors'] = [];
    await Promise.all(
      mapped.map(async (m) => {
        try {
          const response = (await this.provider.callService(
            'calendar',
            'get_events',
            { start_date_time: from.toISOString(), end_date_time: to.toISOString() },
            { entity_id: m.entityId },
            true,
          )) as Record<string, { events?: unknown[] }> | undefined;
          for (const raw of response?.[m.entityId]?.events ?? []) {
            const event = toEvent(m.entityId, raw);
            if (event) events.push(event);
          }
        } catch (error) {
          this.logger.warn({ entityId: m.entityId, err: (error as Error).message }, 'Calendar could not be read');
          errors.push({ entityId: m.entityId, message: 'Could not read this calendar right now' });
        }
      }),
    );
    events.sort((a, b) => startValue(a) - startValue(b) || a.summary.localeCompare(b.summary));

    const data: CalendarEvents = {
      from: from.toISOString(),
      to: to.toISOString(),
      calendars,
      events,
      errors,
      fetchedAt: new Date(now).toISOString(),
      simulated: this.provider.mode === 'demo',
    };
    if (this.cache.size > 20) this.cache.clear();
    this.cache.set(key, { at: now, data });
    return data;
  }

  /** ICS-link calendars refresh daily in Home Assistant; ask for a fresh copy now and then while they're looked at. */
  private async refreshRemoteCalendars(entityIds: string[], now: number): Promise<void> {
    if (!entityIds.length || now - this.lastRemoteRefresh < REMOTE_REFRESH_MS) return;
    this.lastRemoteRefresh = now;
    try {
      const { entities } = await this.provider.registries();
      const remote = entities.filter((e) => e.platform === 'remote_calendar' && entityIds.includes(e.entity_id)).map((e) => e.entity_id);
      if (remote.length) await this.provider.callService('homeassistant', 'update_entity', {}, { entity_id: remote });
    } catch (error) {
      this.logger.debug({ err: (error as Error).message }, 'Could not refresh remote calendars');
    }
  }
}
