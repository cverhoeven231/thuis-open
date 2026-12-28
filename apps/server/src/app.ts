import { readFileSync } from 'node:fs';
import path from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyWebsocket from '@fastify/websocket';
import type { Server as HttpsServer } from 'node:https';
import Fastify, {
  LogController,
  type FastifyHttpsOptions,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { LoginLimiter } from './auth/loginLimiter';
import { SessionStore } from './auth/sessions';
import type { Config } from './config';
import { HomeService } from './home';
import type { Logger } from './logger';
import { MappingStore, mappingFile } from './mapping/store';
import { PlanImages, PlanStore, planFile } from './plan/store';
import { planRoutes } from './routes/plan';
import { SpotifyWebSearch } from './media/spotifySearch';
import { VacuumMapStore, vacuumMapFile } from './vacuum/store';
import { DemoProvider } from './providers/demo/demoProvider';
import { demoSpotifySearch } from './providers/demo/media';
import { LiveProvider } from './providers/live';
import type { HomeProvider } from './providers/types';
import { RelayHub, WS_MAX_PAYLOAD, type RelayHubOptions } from './relay/hub';
import type { RouteContext } from './routes/context';
import { mappingRoutes } from './routes/mapping';
import { vacuumRoutes } from './routes/vacuum';
import { mediaRoutes } from './routes/media';
import { sessionRoutes } from './routes/session';
import { systemRoutes } from './routes/system';
import { HistoryService } from './history/service';
import { historyRoutes } from './routes/history';
import { weatherRoutes } from './routes/weather';
import { wsRoutes } from './routes/ws';
import { RadarService } from './weather/radar';
import { WeatherService } from './weather/service';
import { registerSecurity } from './security';
import { registerStatic } from './static';
import { RemoteAccess, tailscaleCli, type TailscaleCli } from './remote/tailscale';
import { remoteRoutes } from './routes/remote';
import { CalendarService } from './calendar/service';
import { calendarRoutes } from './routes/calendar';
import { EnergyService } from './energy/service';
import { energyRoutes } from './routes/energy';
import { PresenceService, presenceFile } from './presence/service';
import { presenceRoutes } from './routes/presence';

export interface BuildAppOptions {
  config: Config;
  /** Injected in tests; otherwise chosen by config.mode. */
  provider?: HomeProvider;
  /** Fastify logger option; defaults to pino at config.logLevel. */
  logger?: FastifyServerOptions['logger'];
  hub?: RelayHubOptions;
  /** Injected in tests; otherwise the real `tailscale` CLI when TAILSCALE_SOCKET is set. */
  tailscale?: TailscaleCli | null;
}

function createProvider(config: Config, logger: Logger): HomeProvider {
  return config.mode === 'demo' ? new DemoProvider({ logger }) : new LiveProvider({ ha: config.ha, logger });
}

/** Commands are logged by the HomeService; per-request info lines would be noise on a Pi. Errors are kept. */
class QuietRequestLog extends LogController {
  override incomingRequest(): void {}

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
    metadata?: Record<string, unknown>,
  ): void {
    if (error) super.requestCompleted(error, request, reply, metadata);
  }
}

function createFastify(config: Config, logger: FastifyServerOptions['logger']): FastifyInstance {
  const options: FastifyServerOptions = {
    logger,
    trustProxy: config.trustProxy,
    bodyLimit: 256 * 1024,
    logController: new QuietRequestLog(),
  };
  if (!config.tls) return Fastify(options);
  const https = { cert: readFileSync(config.tls.certFile), key: readFileSync(config.tls.keyFile) };
  // The HTTPS instance has a different server type parameter; routes do not depend on it.
  return Fastify({ ...options, https } as FastifyHttpsOptions<HttpsServer>) as unknown as FastifyInstance;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;
  const app = createFastify(
    config,
    options.logger ?? {
      level: config.logLevel,
      redact: ['req.headers.cookie', 'req.headers.authorization', '*.passcode', '*.token', '*.access_token', '*.clientSecret'],
    },
  );
  const logger: Logger = app.log;

  const provider = options.provider ?? createProvider(config, logger);
  const sessions = new SessionStore(path.join(config.dataDir, 'sessions.json'), logger);
  await sessions.load();
  const home = new HomeService(
    provider,
    new MappingStore(mappingFile(config.dataDir, provider.mode), logger),
    logger,
    new VacuumMapStore(vacuumMapFile(config.dataDir, provider.mode), logger),
    // The demo searches its own pretend catalog; live needs Thuis' Spotify key.
    config.spotify ? new SpotifyWebSearch(config.spotify) : provider.mode === 'demo' ? demoSpotifySearch : null,
    new PlanStore(planFile(config.dataDir, provider.mode), logger),
  );
  // Loaded before Home Assistant connects, so no change of the people it follows is missed.
  const presence = new PresenceService(provider, presenceFile(config.dataDir, provider.mode), logger);
  await presence.start();
  const hub = new RelayHub(home, logger, options.hub, presence);
  sessions.on('revoked', (sessionId) => hub.closeSession(sessionId));

  await app.register(fastifyCookie);
  await app.register(fastifyWebsocket, { options: { maxPayload: WS_MAX_PAYLOAD } });
  registerSecurity(app, config, sessions);

  const weather = new WeatherService(provider, home, logger);
  const radar = new RadarService(provider, path.join(config.dataDir, 'cache', 'map'), logger);
  // Started before Home Assistant connects, so the first states are recorded too.
  const history = await HistoryService.open(path.join(config.dataDir, provider.mode, 'history.sqlite'), provider, home, logger);
  const remote = new RemoteAccess({
    cli: options.tailscale !== undefined ? options.tailscale : config.remote?.tailscaleSocket ? tailscaleCli(config.remote.tailscaleSocket) : null,
    port: config.remote?.port ?? 0,
    hostname: config.remote?.hostname ?? 'thuis',
    logger,
  });
  const calendar = new CalendarService(provider, home, logger);
  const context: RouteContext = {
    config,
    home,
    sessions,
    hub,
    weather,
    radar,
    history,
    remote,
    calendar,
    energy: new EnergyService(provider),
    presence,
    limiter: new LoginLimiter(),
  };
  sessionRoutes(app, context);
  mappingRoutes(app, context);
  planRoutes(app, context, PlanImages.forMode(config.dataDir, provider.mode));
  vacuumRoutes(app, context);
  mediaRoutes(app, context);
  systemRoutes(app, context);
  weatherRoutes(app, context);
  historyRoutes(app, context);
  remoteRoutes(app, context);
  calendarRoutes(app, context);
  energyRoutes(app, context);
  presenceRoutes(app, context);
  wsRoutes(app, context);
  await registerStatic(app, config.webDist);

  app.addHook('onClose', async () => {
    remote.stop();
    hub.close();
    history.close();
    await home.stop();
    await presence.stop();
  });

  await home.start();
  history.scheduleDemoHistory(() => home.currentMapping());
  if (config.remote) remote.start();
  logger.info(
    {
      mode: provider.mode,
      authRequired: config.passcode !== null,
      ingress: config.ingress,
      ingressPort: config.ingressPort,
      remotePort: config.remote?.port ?? null,
    },
    'Thuis server ready',
  );
  return app;
}
