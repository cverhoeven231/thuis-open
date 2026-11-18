import type { FastifyInstance } from 'fastify';
import { MESSAGES, ServiceError } from '../errors';
import type { RouteContext } from './context';

export function mappingRoutes(app: FastifyInstance, { home }: RouteContext): void {
  app.get('/api/discovery', async (request, reply) => {
    try {
      return await home.discovery();
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'not_connected') {
        return reply.code(503).send({ error: MESSAGES.notConnected });
      }
      request.log.error({ err: (error as Error).message }, 'Discovery failed');
      return reply.code(502).send({ error: 'Could not load the devices from Home Assistant' });
    }
  });

  app.get('/api/mapping', async () => home.currentMapping());

  app.put('/api/mapping', async (request, reply) => {
    const result = await home.updateMapping(request.body);
    if (!result.ok) {
      const { status, ...body } = result;
      return reply.code(status).send(body);
    }
    return result.mapping;
  });
}
