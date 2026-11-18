import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyRequest } from 'fastify';
import type { Config } from '../config';
import { arrivedViaIngressListener, arrivedViaRemoteListener } from '../ingress';
import type { SessionStore, StoredSession } from './sessions';

export const SESSION_COOKIE = 'thuis_session';
/** Chrome caps cookie lifetimes at 400 days. */
const SESSION_MAX_AGE_S = 400 * 24 * 60 * 60;
/** The Home Assistant Supervisor's ingress proxy always connects from this address. */
const INGRESS_PROXY_IP = '172.30.32.2';

export interface RequestAuth {
  authenticated: boolean;
  session: StoredSession | null;
  /** Request came through Home Assistant ingress (already authenticated by HA). */
  ingress: boolean;
  /** Request came from outside the home network, through Tailscale (the remote listener). */
  remote: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: RequestAuth;
  }
}

export function isIngressPeer(request: FastifyRequest, config: Config): boolean {
  // The TCP peer, not X-Forwarded-For: headers can be forged by anyone.
  const peer = request.raw.socket.remoteAddress ?? '';
  const fromSupervisor = peer === INGRESS_PROXY_IP || peer === `::ffff:${INGRESS_PROXY_IP}`;
  // With a dedicated ingress port, the main port (reachable from the LAN) never trusts ingress.
  if (config.ingressPort !== null) return fromSupervisor && arrivedViaIngressListener(request);
  return config.ingress && fromSupervisor;
}

/** Ingress embeds the app in the Home Assistant frontend, whose origin we cannot know. */
export function mayBeFramed(request: FastifyRequest, config: Config): boolean {
  return config.ingress || arrivedViaIngressListener(request);
}

export function resolveAuth(request: FastifyRequest, config: Config, sessions: SessionStore): RequestAuth {
  const remote = arrivedViaRemoteListener(request);
  const found = sessions.authenticate(request.cookies[SESSION_COOKIE]);
  // A pairing only counts where it was made: remote pairings remotely, home pairings at home.
  const session = found && (found.remote ?? false) === remote ? found : null;
  const ingress = !remote && isIngressPeer(request, config);
  return { authenticated: !!session || ingress || config.passcode === null, session, ingress, remote };
}

/**
 * The address to rate-limit logins by. Remotely every request comes from
 * Tailscale on 127.0.0.1; it passes the tailnet address of the device in
 * X-Forwarded-For, which only Tailscale can set on that listener.
 */
export function clientAddress(request: FastifyRequest): string {
  if (!arrivedViaRemoteListener(request)) return request.ip;
  const forwarded = request.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return `remote:${first || 'unknown'}`;
}

function stripDefaultPort(host: string): string {
  return host.toLowerCase().replace(/:(80|443)$/, '');
}

/**
 * CSRF / cross-site WebSocket hijacking protection: a browser always sends
 * Origin on cross-site requests, so if present it must match the host the
 * request was sent to.
 */
export function originAllowed(request: FastifyRequest, config: Config): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  let originHost: string;
  try {
    originHost = stripDefaultPort(new URL(origin).host);
  } catch {
    return false; // includes the opaque "null" origin
  }
  const hosts = [request.headers.host];
  // Behind a trusted proxy (ingress, or Tailscale on the remote listener) the browser-facing host is in X-Forwarded-Host.
  if (config.trustProxy || isIngressPeer(request, config) || arrivedViaRemoteListener(request)) {
    const forwarded = request.headers['x-forwarded-host'];
    hosts.push(...(Array.isArray(forwarded) ? forwarded : (forwarded?.split(',') ?? [])).map((h) => h.trim()));
  }
  return hosts.some((host) => !!host && stripDefaultPort(host) === originHost);
}

export function sessionCookieOptions(request: FastifyRequest, config: Config): CookieSerializeOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_MAX_AGE_S,
    // request.protocol honours X-Forwarded-Proto only when TRUST_PROXY is on. Remotely the
    // browser always talks HTTPS to Tailscale, which forwards plain HTTP on the loopback.
    secure: arrivedViaRemoteListener(request) || (config.cookieSecure === 'auto' ? request.protocol === 'https' : config.cookieSecure),
  };
}

export function deviceNameFromUserAgent(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'Browser';
}
