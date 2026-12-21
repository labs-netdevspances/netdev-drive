import { JsonStore } from './json-store.js';

import { describeError, isUnavailableError } from './errors.js';

export { BookingConflictError, DuplicateReferenceError, isUnavailableError } from './errors.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Picks where bookings are stored:
 *   - PostgreSQL when DATABASE_URL (or PGHOST) is set
 *   - otherwise a JSON file in DATA_DIR
 *
 * Both stores have the same async methods: count, findByReference, forCar,
 * bookedCarIds, add, setStatus, healthCheck, describe, close.
 */
export async function createStore(config) {
  const db = config.database;
  if (db.enabled) {
    const { PostgresStore, sslOptions } = await import('./postgres-store.js');
    const store = new PostgresStore({
      connectionString: db.url,
      ssl: sslOptions(db.ssl, db.sslCa),
      max: db.poolMax,
    });
    // The database may still be starting (docker compose, RDS reboot): retry
    // for a while before giving up. Other errors (wrong password, bad SSL
    // settings) won't fix themselves, so those fail straight away.
    for (let attempt = 1; ; attempt++) {
      try {
        return await store.init({ migrate: db.migrateOnStart });
      } catch (err) {
        if (!isUnavailableError(err) || attempt >= db.connectRetries) {
          await store.close().catch(() => {});
          throw err;
        }
        const wait = Math.min(1000 * 2 ** (attempt - 1), 10_000);
        console.warn(`Waiting for PostgreSQL (attempt ${attempt}/${db.connectRetries}): ${describeError(err)}, retrying in ${wait / 1000}s`);
        await sleep(wait);
      }
    }
  }
  return new JsonStore(config.dataDir).init();
}
