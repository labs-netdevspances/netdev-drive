import config from './config.js';
import { createApp } from './app.js';
import { createStore } from './store/index.js';
import { describeError } from './store/errors.js';

let store;
try {
  store = await createStore(config);
} catch (err) {
  console.error(`✖ Could not open bookings storage: ${describeError(err)}`);
  if (config.database.enabled) {
    console.error('  Check DATABASE_URL (or PG* variables), that the database is running, and that');
    console.error('  its security group allows this server on port 5432. For RDS, also check DATABASE_SSL.');
  }
  process.exit(1);
}
const app = createApp(store);

const server = app.listen(config.port, config.host, () => {
  console.log(`🚗 ${config.appName} v${config.appVersion} (${config.nodeEnv})`);
  console.log(`   Listening on http://${config.host}:${config.port}`);
  console.log(store.driver === 'postgres'
    ? `   Bookings: PostgreSQL at ${config.database.host || '(PGHOST)'} (ssl: ${config.database.ssl})`
    : `   Bookings: JSON file ${store.file}`);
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
    await store.close();
    console.log('Server closed. Bye!');
    process.exit(0);
  });
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
