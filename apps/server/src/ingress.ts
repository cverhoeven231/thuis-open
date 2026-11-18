/**
 * Extra listeners that feed the same Fastify instance (routes, hooks,
 * WebSocket), so every port behaves identically except for trust:
 *
 * - ingress (INGRESS_PORT): only requests that arrive here from the
 *   Supervisor's ingress proxy count as authenticated by Home Assistant.
 * - remote (REMOTE_PORT, bound to 127.0.0.1): only `tailscale serve` in the
 *   same container forwards to it, so everything that arrives here comes from
 *   outside the home network ("op afstand").
 */
import http from 'node:http';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const VIA_LISTENER = Symbol('thuis.viaListener');

type ListenerKind = 'ingress' | 'remote';
type TaggedRequest = http.IncomingMessage & { [VIA_LISTENER]?: ListenerKind };

function tag(req: http.IncomingMessage, kind: ListenerKind): void {
  (req as TaggedRequest)[VIA_LISTENER] = kind;
}

/** Marks a raw request as received on the ingress listener. */
export function tagIngressRequest(req: http.IncomingMessage): void {
  tag(req, 'ingress');
}

/** Marks a raw request as received on the remote listener. */
export function tagRemoteRequest(req: http.IncomingMessage): void {
  tag(req, 'remote');
}

export function arrivedViaIngressListener(request: FastifyRequest): boolean {
  return (request.raw as TaggedRequest)[VIA_LISTENER] === 'ingress';
}

export function arrivedViaRemoteListener(request: FastifyRequest): boolean {
  return (request.raw as TaggedRequest)[VIA_LISTENER] === 'remote';
}

async function listen(app: FastifyInstance, kind: ListenerKind, port: number, host: string): Promise<http.Server> {
  await app.ready();
  const server = http.createServer((req, res) => {
    tag(req, kind);
    app.routing(req, res);
  });
  // @fastify/websocket handles upgrades on the main server; hand ours over to it.
  server.on('upgrade', (req, socket, head) => {
    tag(req, kind);
    app.server.emit('upgrade', req, socket, head);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address() as { port: number };
  app.log.info({ port: address.port }, kind === 'ingress' ? 'Ingress listener started' : 'Remote listener started');
  return server;
}

export function listenIngress(app: FastifyInstance, port: number, host: string): Promise<http.Server> {
  return listen(app, 'ingress', port, host);
}

/** Always on the loopback address: only Tailscale, in the same container, may reach it. */
export function listenRemote(app: FastifyInstance, port: number): Promise<http.Server> {
  return listen(app, 'remote', port, '127.0.0.1');
}

/** Stops accepting connections and drops open ones (WebSockets were closed by the app). */
export function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
