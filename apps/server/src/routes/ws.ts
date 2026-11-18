import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './context';

/** Authentication and the Origin check already ran in the onRequest hook (see security.ts). */
export function wsRoutes(app: FastifyInstance, { hub }: RouteContext): void {
  app.get('/api/ws', { websocket: true }, (socket, request) => {
    hub.attach(socket, request.auth.session?.id ?? null);
  });
}
