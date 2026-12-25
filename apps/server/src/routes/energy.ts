/**
 * Home Assistant's Energy dashboard for one period. Read-only; also remotely.
 */
import type { EnergyPeriod } from '@thuis/shared';
import type { FastifyInstance } from 'fastify';
import { ServiceError } from '../errors';
import type { RouteContext } from './context';

const PERIODS: readonly string[] = ['day', 'week', 'month', 'year'] satisfies EnergyPeriod[];

/** A real calendar day between 2000 and 2100. */
const isDate = (v: string | undefined): v is string =>
  !!v && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

export function energyRoutes(app: FastifyInstance, { energy }: RouteContext): void {
  app.get<{ Querystring: { period?: string; date?: string } }>('/api/energy', async (request, reply) => {
    const { period, date } = request.query;
    if (!period || !PERIODS.includes(period) || !isDate(date)) {
      return reply.code(400).send({ error: 'Give a period (day, week, month or year) and a date (YYYY-MM-DD)' });
    }
    try {
      return await energy.report(period as EnergyPeriod, date);
    } catch (error) {
      if (error instanceof ServiceError) return reply.code(error.code === 'not_connected' ? 503 : 502).send({ error: error.message });
      request.log.warn({ err: (error as Error).message }, 'Energy request failed');
      return reply.code(502).send({ error: 'Energy data not available' });
    }
  });
}
