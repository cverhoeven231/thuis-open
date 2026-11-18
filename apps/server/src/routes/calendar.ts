/**
 * Calendar events of the mapped calendars for a period (at most two months).
 * Read-only; also remotely.
 */
import type { FastifyInstance } from 'fastify';
import { CalendarError } from '../calendar/service';
import { ServiceError } from '../errors';
import type { RouteContext } from './context';

export function calendarRoutes(app: FastifyInstance, { calendar }: RouteContext): void {
  app.get<{ Querystring: { from?: string; to?: string } }>('/api/calendar/events', async (request, reply) => {
    const from = new Date(request.query.from ?? '');
    const to = new Date(request.query.to ?? '');
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
      return reply.code(400).send({ error: 'Give a period (from, to)' });
    try {
      return await calendar.events(from, to);
    } catch (error) {
      if (error instanceof CalendarError) return reply.code(error.statusCode).send({ error: error.message });
      if (error instanceof ServiceError) return reply.code(error.code === 'not_connected' ? 503 : 502).send({ error: error.message });
      request.log.warn({ err: (error as Error).message }, 'Calendar request failed');
      return reply.code(502).send({ error: 'Calendar not available' });
    }
  });
}
