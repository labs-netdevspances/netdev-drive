import fs from 'node:fs/promises';
import path from 'node:path';
import { BookingConflictError, DuplicateReferenceError } from './errors.js';

const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

// Bookings in a JSON file on local disk. The default when no database is set.
//
// Teaching note: this file is NOT shared between instances behind a load
// balancer, and it disappears when a container or instance is replaced.
// Set DATABASE_URL to switch to PostgreSQL (see postgres-store.js).
export class JsonStore {
  driver = 'json';

  constructor(dataDir) {
    this.file = path.join(dataDir, 'bookings.json');
    this.bookings = [];
    this.writeQueue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.bookings = JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.bookings = [];
      await this.persist();
    }
    return this;
  }

  async count() {
    return this.bookings.length;
  }

  async findByReference(reference) {
    const ref = String(reference || '').trim().toUpperCase();
    return this.bookings.find((b) => b.reference === ref) || null;
  }

  async forCar(carId) {
    return this.bookings
      .filter((b) => b.carId === carId && b.status === 'confirmed')
      .sort((a, b) => a.pickup.localeCompare(b.pickup));
  }

  /** Ids of cars with a confirmed booking overlapping [pickup, dropoff). */
  async bookedCarIds(pickup, dropoff) {
    return new Set(
      this.bookings
        .filter((b) => b.status === 'confirmed' && overlaps(pickup, dropoff, b.pickup, b.dropoff))
        .map((b) => b.carId),
    );
  }

  async add(booking) {
    // Check and insert with no `await` in between, so two requests handled by
    // this process can never both book the same dates.
    if (this.bookings.some((b) => b.reference === booking.reference)) {
      throw new DuplicateReferenceError(booking.reference);
    }
    const clash = this.bookings.some(
      (b) => b.carId === booking.carId && b.status === 'confirmed' &&
        overlaps(booking.pickup, booking.dropoff, b.pickup, b.dropoff),
    );
    if (clash) throw new BookingConflictError();
    this.bookings.push(booking);
    await this.persist();
    return booking;
  }

  async setStatus(reference, status) {
    const booking = await this.findByReference(reference);
    if (!booking) return null;
    Object.assign(booking, { status, updatedAt: new Date().toISOString() });
    await this.persist();
    return booking;
  }

  async healthCheck() {
    try {
      await fs.access(path.dirname(this.file), fs.constants.W_OK);
      return { ok: true };
    } catch {
      return { ok: false, error: 'data directory is not writable' };
    }
  }

  async describe() {
    return { driver: 'JSON file', details: { File: this.file, Shared: 'No (local disk only)' } };
  }

  async close() {
    await this.writeQueue;
  }

  // Writes are queued and atomic (write a temp file, then rename) so a crash
  // mid-write never leaves a half-written JSON file behind.
  persist() {
    const snapshot = JSON.stringify(this.bookings, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, snapshot);
      await fs.rename(tmp, this.file);
    });
    return this.writeQueue;
  }
}
