import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './context';

/** Remote access status and signing out remote devices. Both only at home (see HOME_ONLY). */
export function remoteRoutes(app: FastifyInstance, { remote, sessions }: RouteContext): void {
  app.get('/api/remote', async () => remote.refresh());

  app.delete('/api/remote/sessions', async (request) => {
    const count = await sessions.revokeRemote();
    request.log.info({ count }, 'Signed out all remote devices');
    return { ok: true, count };
  });
}
