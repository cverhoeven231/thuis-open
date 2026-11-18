import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DemoProvider } from '../providers/demo/demoProvider';
import type { RouteContext } from './context';

const faultSchema = z.object({ fault: z.enum(['none', 'disconnect', 'command_failures']) });

export function systemRoutes(app: FastifyInstance, { home }: RouteContext): void {
  app.post('/api/ha/reconnect', async () => {
    home.provider.reconnect();
    return { ok: true, status: home.status() };
  });

  const provider = home.provider;
  // Demo-only fault injection; the route does not exist in live mode.
  if (provider instanceof DemoProvider) {
    app.post('/api/demo/fault', async (request, reply) => {
      const body = faultSchema.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: 'Unknown fault' });
      provider.setFault(body.data.fault);
      return { ok: true, fault: body.data.fault, status: provider.status() };
    });
  }
}
