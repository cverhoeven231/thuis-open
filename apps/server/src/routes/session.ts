import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { DeviceSession, SessionInfo } from '@thuis/shared';
import { verifyPasscode } from '../auth/passcode';
import { clientAddress, deviceNameFromUserAgent, SESSION_COOKIE, sessionCookieOptions } from '../auth/requestAuth';
import { SERVER_VERSION } from '../version';
import type { RouteContext } from './context';

const loginSchema = z.object({
  passcode: z.string().min(1).max(256),
  deviceName: z.string().trim().min(1).max(60).optional(),
});

export function sessionRoutes(app: FastifyInstance, { config, home, sessions, limiter }: RouteContext): void {
  const authRequired = config.passcode !== null;

  const sessionInfo = (request: FastifyRequest): SessionInfo => {
    const { authenticated, session, ingress, remote } = request.auth;
    return {
      authenticated,
      authRequired,
      mode: home.mode,
      ...(session ? { sessionId: session.id, deviceName: session.name } : {}),
      ...(ingress ? { ingress: true } : {}),
      ...(remote ? { remote: true } : {}),
    };
  };

  app.get('/api/health', async () => ({ ok: true, mode: home.mode, ha: home.status().ha, version: SERVER_VERSION }));

  app.get('/api/session', async (request) => sessionInfo(request));

  app.post('/api/login', async (request, reply) => {
    if (config.passcode === null) return sessionInfo(request);

    const address = clientAddress(request);
    const wait = limiter.retryAfter(address);
    if (wait > 0) {
      return reply
        .code(429)
        .header('retry-after', String(wait))
        .send({ error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.` });
    }
    const body = loginSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Enter the passcode' });
    if (!verifyPasscode(body.data.passcode, config.passcode)) {
      limiter.fail(address);
      request.log.warn({ ip: address, remote: request.auth.remote }, 'Failed login');
      return reply.code(401).send({ error: 'Wrong passcode' });
    }

    limiter.reset(address);
    const name = body.data.deviceName ?? deviceNameFromUserAgent(request.headers['user-agent']);
    const remote = request.auth.remote;
    const { token, session } = await sessions.create(name, { remote });
    reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(request, config));
    request.log.info({ sessionId: session.id, name, remote }, remote ? 'New remote device session' : 'New device session');
    return {
      authenticated: true,
      authRequired,
      mode: home.mode,
      sessionId: session.id,
      deviceName: session.name,
      ...(request.auth.ingress ? { ingress: true } : {}),
      ...(remote ? { remote: true } : {}),
    } satisfies SessionInfo;
  });

  app.post('/api/logout', async (request, reply) => {
    const { session, ingress, remote } = request.auth;
    if (session) await sessions.revoke(session.id);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return {
      authenticated: !authRequired || ingress,
      authRequired,
      mode: home.mode,
      ...(ingress ? { ingress: true } : {}),
      ...(remote ? { remote: true } : {}),
    } satisfies SessionInfo;
  });

  app.get('/api/sessions', async (request) =>
    sessions.list().map(
      (s): DeviceSession => ({
        id: s.id,
        name: s.name,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        current: s.id === request.auth.session?.id,
        remote: s.remote ?? false,
      }),
    ),
  );

  app.delete<{ Params: { id: string } }>('/api/sessions/:id', async (request, reply) => {
    if (!(await sessions.revoke(request.params.id))) return reply.code(404).send({ error: 'Session not found' });
    if (request.params.id === request.auth.session?.id) reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
}
