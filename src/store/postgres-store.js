import fs from 'node:fs';
import pg from 'pg';
import { BookingConflictError, DuplicateReferenceError, describeError } from './errors.js';

// Bookings in PostgreSQL: Amazon RDS, Aurora PostgreSQL, or a local Docker container.
// Every app server shares the same data, so you can run as many as you like.

const DATE_OID = 1082;
const MIGRATION_LOCK_ID = 727274; // any constant number, shared by all app servers

// Return DATE columns as plain "YYYY-MM-DD" strings (pg's default turns them
// into JavaScript Dates in the server's local timezone, which shifts days).
const types = {
  getTypeParser: (oid, format) => (oid === DATE_OID ? (value) => value : pg.types.getTypeParser(oid, format)),
};

/** Turns DATABASE_SSL (off | require | verify) into pg's ssl option. */
export function sslOptions(mode, caFile) {
  if (mode === 'off') return false;
  if (mode === 'verify') {
    // Verify the server certificate. For RDS, download the CA bundle from
    // https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
    return { rejectUnauthorized: true, ...(caFile ? { ca: fs.readFileSync(caFile, 'utf8') } : {}) };
  }
  return { rejectUnauthorized: false }; // "require": encrypted, certificate not checked
}

const toBooking = (row) => ({
  reference: row.reference,
  status: row.status,
  carId: row.car_id,
  carName: row.car_name,
  location: row.location,
  pickup: row.pickup,
  dropoff: row.dropoff,
  extras: row.extras,
  customer: { name: row.customer_name, email: row.customer_email, phone: row.customer_phone },
  price: row.price,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export class PostgresStore {
  driver = 'postgres';

  /**
   * @param {object} options
   * @param {string} [options.connectionString] DATABASE_URL. If empty, pg reads PGHOST, PGUSER, PGPASSWORD, PGDATABASE, PGPORT.
   */
  constructor({ connectionString, ssl, max = 10 }) {
    this.pool = new pg.Pool({
      connectionString: connectionString || undefined,
      ssl,
      max,
      types,
      application_name: 'netdev-drive',
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });
    // An idle connection dropping (e.g. RDS failover) must not crash the app.
    this.pool.on('error', (err) => console.error('PostgreSQL pool error:', err.message));
  }

  async init({ migrate = true } = {}) {
    if (migrate) await this.migrate();
    else await this.pool.query('SELECT 1');
    return this;
  }

  /** Creates the schema. An advisory lock stops several servers starting at once from racing. */
  async migrate() {
    const sql = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
    const client = await this.pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
      await client.query(sql);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
      client.release();
    }
  }

  async count() {
    const { rows } = await this.pool.query('SELECT count(*)::int AS n FROM bookings');
    return rows[0].n;
  }

  async findByReference(reference) {
    const ref = String(reference || '').trim().toUpperCase();
    const { rows } = await this.pool.query('SELECT * FROM bookings WHERE reference = $1', [ref]);
    return rows[0] ? toBooking(rows[0]) : null;
  }

  async forCar(carId) {
    const { rows } = await this.pool.query(
      `SELECT * FROM bookings WHERE car_id = $1 AND status = 'confirmed' ORDER BY pickup`,
      [carId],
    );
    return rows.map(toBooking);
  }

  /** Ids of cars with a confirmed booking overlapping [pickup, dropoff). */
  async bookedCarIds(pickup, dropoff) {
    const { rows } = await this.pool.query(
      `SELECT DISTINCT car_id FROM bookings
        WHERE status = 'confirmed' AND pickup < $2 AND $1 < dropoff`,
      [pickup, dropoff],
    );
    return new Set(rows.map((r) => r.car_id));
  }

  async add(booking) {
    try {
      await this.pool.query(
        `INSERT INTO bookings (reference, status, car_id, car_name, location, pickup, dropoff, extras,
                               customer_name, customer_email, customer_phone, price, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          booking.reference, booking.status, booking.carId, booking.carName, booking.location,
          booking.pickup, booking.dropoff, booking.extras,
          booking.customer.name, booking.customer.email, booking.customer.phone,
          booking.price, booking.createdAt, booking.updatedAt,
        ],
      );
      return booking;
    } catch (err) {
      if (err.code === '23P01') throw new BookingConflictError(); // exclusion_violation
      if (err.code === '23505') throw new DuplicateReferenceError(booking.reference); // unique_violation
      throw err;
    }
  }

  async setStatus(reference, status) {
    const { rows } = await this.pool.query(
      'UPDATE bookings SET status = $2, updated_at = now() WHERE reference = $1 RETURNING *',
      [String(reference || '').trim().toUpperCase(), status],
    );
    return rows[0] ? toBooking(rows[0]) : null;
  }

  async healthCheck() {
    try {
      await this.pool.query('SELECT 1');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: describeError(err) };
    }
  }

  /** Connection details for the /system page. */
  async describe() {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query(`
        SELECT current_setting('server_version') AS version,
               current_database() AS database,
               current_user AS "user",
               COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS ssl`);
      const info = rows[0];
      return {
        driver: 'PostgreSQL',
        details: {
          Host: `${client.host}:${client.port}`,
          Database: info.database,
          User: info.user,
          'Server version': info.version,
          'Connection encrypted (SSL)': info.ssl ? 'Yes' : 'No',
          'Pool (total / idle)': `${this.pool.totalCount} / ${this.pool.idleCount}`,
          Shared: 'Yes (all app servers)',
        },
      };
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
