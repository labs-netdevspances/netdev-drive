import config from './config.js';
import { createApp } from './app.js';
import { BookingStore } from './lib/store.js';

const store = await new BookingStore(config.dataDir).init();
const app = createApp(store);

const server = app.listen(config.port, config.host, () => {
  console.log(`🚗 ${config.appName} v${config.appVersion} (${config.nodeEnv})`);
  console.log(`   Listening on http://${config.host}:${config.port}`);
  console.log(`   Bookings file: ${store.file}`);
});

// Keep idle connections open longer than the ALB idle timeout (60s)
// to avoid intermittent 502s behind an AWS load balancer.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Graceful shutdown: ECS, Elastic Beanstalk, PM2 and systemd all send SIGTERM
// before stopping the process. Finish in-flight requests, then exit.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received – shutting down gracefully…`);
  server.close(async () => {
    await store.flush();
    console.log('Server closed. Bye!');
    process.exit(0);
  });
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
