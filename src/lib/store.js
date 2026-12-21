import fs from 'node:fs/promises';
import path from 'node:path';

// A tiny JSON-file "database" for bookings.
//
// Teaching note: this file lives on the server's local disk. That is fine for
// a single EC2 instance, but it is NOT shared between instances behind a load
// balancer and it disappears when a container is replaced. Moving this to
// RDS / DynamoDB (or EFS) is a great follow-up exercise.

export class BookingStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'bookings.json');
    this.bookings = [];
    this.writeQueue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      this.bookings = JSON.parse(raw);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.bookings = [];
      await this.persist();
    }
    return this;
  }

  all() {
    return this.bookings;
  }

  findByReference(reference) {
    const ref = String(reference || '').trim().toUpperCase();
    return this.bookings.find((b) => b.reference === ref) || null;
  }

  forCar(carId) {
    return this.bookings.filter((b) => b.carId === carId && b.status === 'confirmed');
  }

  async add(booking) {
    this.bookings.push(booking);
    await this.persist();
    return booking;
  }

  async update(reference, changes) {
    const booking = this.findByReference(reference);
    if (!booking) return null;
    Object.assign(booking, changes, { updatedAt: new Date().toISOString() });
    await this.persist();
    return booking;
  }

  async isWritable() {
    try {
      await fs.access(path.dirname(this.file), fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  // Writes are queued and atomic (write temp file, then rename) so a crash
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

  flush() {
    return this.writeQueue;
  }
}
