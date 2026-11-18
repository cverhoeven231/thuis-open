import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { SpotifyCredentials } from './media/spotifySearch';

export type Mode = 'live' | 'demo';

export interface HaConnectionConfig {
  /** WebSocket API endpoint. */
  wsUrl: string;
  /** Base URL for HTTP requests (images); HA paths are appended verbatim. */
  httpBase: string;
  token: string;
  source: 'env' | 'supervisor';
}

export interface Config {
  mode: Mode;
  /** null in live mode = unconfigured (the server runs and the UI shows setup help). */
  ha: HaConnectionConfig | null;
  /** null = authentication disabled (only allowed in demo mode). */
  passcode: string | null;
  port: number;
  host: string;
  dataDir: string;
  webDist: string;
  cookieSecure: boolean | 'auto';
  trustProxy: boolean;
  /** Trust the Supervisor ingress proxy on the main listener (single-port setups). */
  ingress: boolean;
  /**
   * Optional second, plain-HTTP listener for Home Assistant ingress. Only
   * requests on this port from the Supervisor are trusted; PORT then never
   * trusts ingress.
   */
  ingressPort: number | null;
  /**
   * Remote access: a plain-HTTP listener on 127.0.0.1 that only Tailscale
   * (`tailscale serve`, in the same container) forwards to. Everything that
   * arrives there counts as "op afstand". null = no remote access.
   */
  remote: { port: number; tailscaleSocket: string | null; hostname: string } | null;
  tls: { certFile: string; keyFile: string } | null;
  /** The Spotify app key Thuis searches Spotify with; null = no search. */
  spotify: SpotifyCredentials | null;
  logLevel: LogLevel;
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const MIN_PASSCODE_LENGTH = 6;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

// Empty variables (e.g. `HA_TOKEN=` in an .env file) count as unset.
const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

const booleanFlag = (fallback: boolean) =>
  z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : String(v).toLowerCase()),
    z
      .enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'])
      .optional()
      .transform((v) => (v === undefined ? fallback : ['true', '1', 'yes', 'on'].includes(v))),
  );

const envSchema = z.object({
  THUIS_MODE: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['live', 'demo']).default('live')),
  HA_URL: optionalString,
  HA_TOKEN: optionalString,
  SUPERVISOR_TOKEN: optionalString,
  APP_PASSCODE: optionalString,
  PORT: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).max(65535).default(8099)),
  HOST: optionalString,
  DATA_DIR: optionalString,
  WEB_DIST: optionalString,
  COOKIE_SECURE: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : String(v).toLowerCase()),
    z.enum(['auto', 'true', 'false']).default('auto'),
  ),
  TRUST_PROXY: booleanFlag(false),
  INGRESS: booleanFlag(false),
  INGRESS_PORT: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(1).max(65535).optional()),
  REMOTE_PORT: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(1).max(65535).optional()),
  TAILSCALE_SOCKET: optionalString,
  REMOTE_HOSTNAME: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).default('thuis')),
  TLS_CERT_FILE: optionalString,
  TLS_KEY_FILE: optionalString,
  SPOTIFY_CLIENT_ID: optionalString,
  SPOTIFY_CLIENT_SECRET: optionalString,
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : String(v).toLowerCase()),
    z.enum(LOG_LEVELS).default('info'),
  ),
});

/** `../web/dist` next to this package; works from both src/ (tsx) and dist/ (bundle). */
function defaultWebDist(): string {
  return fileURLToPath(new URL('../../web/dist', import.meta.url));
}

function haConfig(env: z.infer<typeof envSchema>): HaConnectionConfig | null {
  if (env.HA_URL || env.HA_TOKEN) {
    if (!env.HA_URL || !env.HA_TOKEN) {
      throw new ConfigError('HA_URL and HA_TOKEN must be set together.');
    }
    let url: URL;
    try {
      url = new URL(env.HA_URL);
    } catch {
      throw new ConfigError(`HA_URL is not a valid URL: ${env.HA_URL}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ConfigError('HA_URL must start with http:// or https://');
    }
    const httpBase = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    const wsBase = httpBase.replace(/^http/, 'ws');
    return { wsUrl: `${wsBase}/api/websocket`, httpBase, token: env.HA_TOKEN, source: 'env' };
  }
  if (env.SUPERVISOR_TOKEN) {
    // Running as a Home Assistant add-on: the Supervisor proxies Core for us.
    return {
      wsUrl: 'ws://supervisor/core/websocket',
      httpBase: 'http://supervisor/core',
      token: env.SUPERVISOR_TOKEN,
      source: 'supervisor',
    };
  }
  return null;
}

function passcode(mode: Mode, value: string | undefined): string | null {
  if (value === undefined) {
    if (mode === 'live') {
      throw new ConfigError(
        `APP_PASSCODE is required in live mode (at least ${MIN_PASSCODE_LENGTH} characters). ` +
          'Set THUIS_MODE=demo to try the app without Home Assistant.',
      );
    }
    return null;
  }
  if (value.length < MIN_PASSCODE_LENGTH) {
    throw new ConfigError(`APP_PASSCODE must be at least ${MIN_PASSCODE_LENGTH} characters long.`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid environment: ${details}`);
  }
  const e = parsed.data;

  if (e.INGRESS_PORT !== undefined && e.INGRESS_PORT === e.PORT) {
    throw new ConfigError('INGRESS_PORT must differ from PORT.');
  }
  if (e.REMOTE_PORT !== undefined && (e.REMOTE_PORT === e.PORT || e.REMOTE_PORT === e.INGRESS_PORT)) {
    throw new ConfigError('REMOTE_PORT must differ from PORT and INGRESS_PORT.');
  }
  if (Boolean(e.TLS_CERT_FILE) !== Boolean(e.TLS_KEY_FILE)) {
    throw new ConfigError('TLS_CERT_FILE and TLS_KEY_FILE must be set together.');
  }
  if (Boolean(e.SPOTIFY_CLIENT_ID) !== Boolean(e.SPOTIFY_CLIENT_SECRET)) {
    throw new ConfigError('SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET must be set together.');
  }

  return {
    mode: e.THUIS_MODE,
    ha: e.THUIS_MODE === 'live' ? haConfig(e) : null,
    passcode: passcode(e.THUIS_MODE, e.APP_PASSCODE),
    port: e.PORT,
    host: e.HOST ?? '0.0.0.0',
    dataDir: path.resolve(cwd, e.DATA_DIR ?? './data'),
    webDist: e.WEB_DIST ? path.resolve(cwd, e.WEB_DIST) : defaultWebDist(),
    cookieSecure: e.COOKIE_SECURE === 'auto' ? 'auto' : e.COOKIE_SECURE === 'true',
    trustProxy: e.TRUST_PROXY,
    ingress: e.INGRESS,
    ingressPort: e.INGRESS_PORT ?? null,
    remote:
      e.REMOTE_PORT !== undefined
        ? { port: e.REMOTE_PORT, tailscaleSocket: e.TAILSCALE_SOCKET ?? null, hostname: e.REMOTE_HOSTNAME }
        : null,
    tls:
      e.TLS_CERT_FILE && e.TLS_KEY_FILE
        ? { certFile: path.resolve(cwd, e.TLS_CERT_FILE), keyFile: path.resolve(cwd, e.TLS_KEY_FILE) }
        : null,
    spotify:
      e.SPOTIFY_CLIENT_ID && e.SPOTIFY_CLIENT_SECRET ? { clientId: e.SPOTIFY_CLIENT_ID, clientSecret: e.SPOTIFY_CLIENT_SECRET } : null,
    logLevel: e.LOG_LEVEL,
  };
}
