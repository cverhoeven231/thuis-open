/**
 * Security headers for every response, plus authentication and same-origin
 * checks for the API (including the WebSocket upgrade).
 */
import type { FastifyInstance } from 'fastify';
import { mayBeFramed, originAllowed, resolveAuth, type RequestAuth } from './auth/requestAuth';
import type { SessionStore } from './auth/sessions';
import type { Config } from './config';

/** API routes reachable without a session. */
const PUBLIC_ROUTES = new Set(['/api/health', '/api/session', '/api/login', '/api/logout']);
/**
 * Only at home: setting Thuis up, pairing and signing out devices, and bulk
 * data. Remotely (through Tailscale) the app is for using the home, not for
 * administering it. Keyed by method and route pattern.
 */
export const HOME_ONLY = new Set([
  'GET /api/discovery',
  'PUT /api/mapping',
  'GET /api/presence',
  'PUT /api/presence',
  'PUT /api/plan',
  'POST /api/plan/images',
  'PUT /api/vacuum/map',
  'DELETE /api/vacuum/map',
  'GET /api/sessions',
  'DELETE /api/sessions/:id',
  'POST /api/ha/reconnect',
  'POST /api/demo/fault',
  'GET /api/history/export',
  'GET /api/remote',
  'DELETE /api/remote/sessions',
]);
/** The WebSocket is a GET, but browsers do not apply CORS to it, so it needs the Origin check too. */
const ORIGIN_CHECKED_GETS = new Set(['/api/ws']);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  // blob: for images and textures the app makes in the browser (e.g. a tracing image before it's uploaded).
  "connect-src 'self' blob: ws: wss:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function registerSecurity(app: FastifyInstance, config: Config, sessions: SessionStore): void {
  // Set by the hook below for API routes only; other routes never read it.
  app.decorateRequest('auth', null as unknown as RequestAuth);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    if (!mayBeFramed(request, config)) reply.header('x-frame-options', 'SAMEORIGIN');

    if (!request.url.startsWith('/api/')) return;
    reply.header('cache-control', 'no-store');

    // The matched route pattern, not the raw URL, decides: immune to encoding tricks.
    const route = request.routeOptions.url;
    if (!route?.startsWith('/api/')) return;
    request.auth = resolveAuth(request, config, sessions);

    const mutation = request.method !== 'GET' && request.method !== 'HEAD';
    if ((mutation || ORIGIN_CHECKED_GETS.has(route)) && !originAllowed(request, config)) {
      return reply.code(403).send({ error: 'Request from another website refused' });
    }
    if (!PUBLIC_ROUTES.has(route) && !request.auth.authenticated) {
      return reply.code(401).send({ error: 'Not signed in' });
    }
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    if (request.auth.remote && HOME_ONLY.has(`${method} ${route}`)) {
      return reply.code(403).send({ error: 'Only available at home, not remotely' });
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (String(reply.getHeader('content-type') ?? '').startsWith('text/html')) {
      const framing = mayBeFramed(request, config) ? '' : "; frame-ancestors 'self'";
      reply.header('content-security-policy', `${CONTENT_SECURITY_POLICY}${framing}`);
    }
    return payload;
  });
}
