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
};

export default config;
