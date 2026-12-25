/**
 * History of the mapped devices: status (with Home Assistant's backups), a
 * summary over a period, the numbers for the Insights screen and a full
 * export. Signed-in sessions only.
 */
import type { InsightStep } from '@thuis/shared';
import type { FastifyInstance } from 'fastify';
import { checkTimeZone } from '../history/zone';
import type { RouteContext } from './context';

const STEPS: Record<InsightStep, number> = { hour: 3600, day: 86_400, week: 7 * 86_400, month: 31 * 86_400 };
/** Upper bounds per request, so one request can't keep a Raspberry Pi busy. */
const MAX_BUCKETS = 800;
const MAX_POINTS = 1500;
const MAX_SPAN = 20 * 366 * 86_400;

const isStep = (v: unknown): v is InsightStep => typeof v === 'string' && Object.hasOwn(STEPS, v);

export function historyRoutes(app: FastifyInstance, { history }: RouteContext): void {
  app.get('/api/history/status', async () => history.status());

  app.get<{ Querystring: { days?: string } }>('/api/history/summary', async (request, reply) => {
    const days = Math.round(Number(request.query.days ?? 7));
    if (!Number.isFinite(days) || days < 1 || days > 3660) return reply.code(400).send({ error: 'days must be between 1 and 3660' });
    const summary = history.summary(days);
    return summary ?? reply.code(503).send({ error: history.status().reason ?? 'History not available' });
  });

  app.get<{ Querystring: { from?: string; to?: string; bucket?: string; resolution?: string; tz?: string } }>(
    '/api/history/insights',
    async (request, reply) => {
      const { bucket, resolution } = request.query;
      const from = Number(request.query.from);
      const to = Number(request.query.to);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to - from > MAX_SPAN) {
        return reply.code(400).send({ error: 'from and to must be Unix seconds, from before to' });
      }
      if (!isStep(bucket) || !isStep(resolution)) return reply.code(400).send({ error: 'bucket and resolution: hour, day, week or month' });
      if ((to - from) / STEPS[bucket] > MAX_BUCKETS || (to - from) / STEPS[resolution] > MAX_POINTS) {
        return reply.code(400).send({ error: 'Too many steps for this period; choose a larger step' });
      }
      const timeZone = checkTimeZone(request.query.tz) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      const insights = history.insights({ from, to, bucket, resolution, timeZone });
      return insights ?? reply.code(503).send({ error: history.status().reason ?? 'History not available' });
    },
  );

  app.get<{ Querystring: { tz?: string } }>('/api/history/solar', async (request, reply) => {
    const timeZone = checkTimeZone(request.query.tz) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    return history.solar(timeZone) ?? reply.code(503).send({ error: history.status().reason ?? 'History not available' });
  });

  app.get('/api/history/export', async (_request, reply) => {
    const stream = history.export();
    if (!stream) return reply.code(503).send({ error: history.status().reason ?? 'History not available' });
    const day = new Date().toISOString().slice(0, 10);
    return reply
      .header('content-type', 'application/x-ndjson')
      .header('content-encoding', 'identity')
      .header('content-disposition', `attachment; filename="thuis-geschiedenis-${day}.ndjson.gz"`)
      .send(stream);
  });
}
