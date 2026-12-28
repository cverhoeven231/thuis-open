/**
 * Who is home: the hallway screen sets it, Settings chooses who is on it (at
 * home only, see HOME_ONLY). Every app hears about changes over the WebSocket.
 */
import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './context';

export function presenceRoutes(app: FastifyInstance, { presence }: RouteContext): void {
  app.get('/api/presence', async () => presence.setup());

  app.put('/api/presence', async (request, reply) => {
    return (await presence.updateSetup(request.body)) ?? reply.code(400).send({ error: 'Invalid list of people' });
  });

  app.post('/api/presence/away', async () => {
    await presence.everyoneAway();
    return presence.people();
  });

  app.post<{ Params: { id: string }; Body: { home?: unknown } | null }>('/api/presence/:id', async (request, reply) => {
    const home = request.body?.home;
    if (typeof home !== 'boolean') return reply.code(400).send({ error: 'Give home: true or false' });
    if (!(await presence.set(request.params.id, home))) return reply.code(404).send({ error: 'This person is not on the hallway screen' });
    return presence.people();
  });
}
