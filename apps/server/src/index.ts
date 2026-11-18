import { buildApp } from './app';
import { ConfigError, loadConfig } from './config';
import { closeServer, listenIngress, listenRemote } from './ingress';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`Thuis: configuration error: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }

  const app = await buildApp({ config });
  await app.listen({ port: config.port, host: config.host });
  const ingress = config.ingressPort !== null ? await listenIngress(app, config.ingressPort, config.host) : null;
  const remote = config.remote ? await listenRemote(app, config.remote.port) : null;

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down');
    // Don't hang forever on a stuck connection; the add-on supervisor would kill us anyway.
    setTimeout(() => process.exit(1), 10_000).unref();
    try {
      // Closing the app first sends WebSocket clients (on every port) a proper close frame.
      await app.close();
      if (ingress) await closeServer(ingress);
      if (remote) await closeServer(remote);
      process.exit(0);
    } catch (error) {
      app.log.error({ err: (error as Error).message }, 'Error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', (signal) => void shutdown(signal));
  process.on('SIGINT', (signal) => void shutdown(signal));
}

main().catch((error: unknown) => {
  console.error('Thuis: failed to start', error);
  process.exit(1);
});
