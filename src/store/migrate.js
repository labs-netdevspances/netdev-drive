// Creates or updates the PostgreSQL schema:  npm run db:migrate
// Useful when DATABASE_MIGRATE=false, e.g. to run migrations as a separate
// deployment step (an ECS one-off task, or a CodeBuild/GitHub Actions job).
import config from '../config.js';
import { PostgresStore, sslOptions } from './postgres-store.js';

if (!config.database.enabled) {
  console.error('No database configured. Set DATABASE_URL (or PGHOST, PGUSER, PGPASSWORD, PGDATABASE).');
  process.exit(1);
}

const store = new PostgresStore({
  connectionString: config.database.url,
  ssl: sslOptions(config.database.ssl, config.database.sslCa),
  max: 1,
});

try {
  await store.migrate();
  const { details } = await store.describe();
  console.log(`✔ Schema is up to date on ${details.Host}/${details.Database}`);
} catch (err) {
  console.error('✖ Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await store.close();
}
