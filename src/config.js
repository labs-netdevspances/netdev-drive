import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

// Load variables from a local .env file if one exists (Node >= 20.12).
// On AWS you normally set real environment variables instead
// (EC2 systemd/PM2 env, Elastic Beanstalk configuration, ECS task definition).
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    /* no .env file – that's fine */
  }
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

const env = process.env;
const bool = (value, fallback) =>
  value === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());

// ---- Database (optional) ----
// Set DATABASE_URL=postgres://user:pass@host:5432/dbname, or the standard
// PGHOST / PGPORT / PGUSER / PGPASSWORD / PGDATABASE variables
// (handy on ECS, where each value can come from Secrets Manager).
const databaseUrl = env.DATABASE_URL || '';
let databaseHost = env.PGHOST || '';
if (databaseUrl) {
  try {
    databaseHost = new URL(databaseUrl).hostname;
  } catch {
    throw new Error('DATABASE_URL is not a valid URL (expected postgres://user:password@host:5432/dbname)');
  }
}
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]', 'db', 'postgres'];
const databaseSsl = (env.DATABASE_SSL || (LOCAL_HOSTS.includes(databaseHost) ? 'off' : 'require')).toLowerCase();
if (!['off', 'require', 'verify'].includes(databaseSsl)) {
  throw new Error(`DATABASE_SSL must be off, require or verify (got "${env.DATABASE_SSL}")`);
}

const config = {
  rootDir,
  nodeEnv: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  host: env.HOST || '0.0.0.0',
  port: Number.parseInt(env.PORT, 10) || 3000,
  appName: env.APP_NAME || 'NetDev Drive',
  appVersion: env.APP_VERSION || pkg.version,
  dataDir: path.resolve(rootDir, env.DATA_DIR || 'data'),
  // Number of proxy hops to trust (Nginx, ALB). 1 is right for most AWS setups.
  trustProxy: Number.parseInt(env.TRUST_PROXY ?? '1', 10),
  // Look up EC2 / ECS metadata on the /system page.
  awsMetadata: bool(env.AWS_METADATA, true),
  logRequests: bool(env.LOG_REQUESTS, true),
  currency: env.CURRENCY || 'USD',
  taxRate: Number.parseFloat(env.TAX_RATE ?? '0.1'),
  database: {
    enabled: Boolean(databaseUrl || databaseHost),
    url: databaseUrl,
    host: databaseHost,
    // off: no encryption (local) · require: encrypted (default for remote hosts such as RDS)
    // verify: encrypted + check the certificate against DATABASE_SSL_CA
    ssl: databaseSsl,
    sslCa: env.DATABASE_SSL_CA || '',
    poolMax: Number.parseInt(env.DATABASE_POOL_MAX, 10) || 10,
    // Create/update tables when the app starts. Set false to run `npm run db:migrate` yourself.
    migrateOnStart: bool(env.DATABASE_MIGRATE, true),
    // How many times to try reaching the database at start-up before exiting.
    connectRetries: Math.max(1, Number.parseInt(env.DATABASE_CONNECT_RETRIES, 10) || 6),
  },
};

export default config;
