// Errors every store throws, so the booking logic doesn't care which one is in use.

/** The car is already booked for (some of) the requested dates. */
export class BookingConflictError extends Error {
  constructor() {
    super('This car is already booked for some of those dates.');
    this.name = 'BookingConflictError';
  }
}

/** A booking with the same reference already exists (very rare: try a new one). */
export class DuplicateReferenceError extends Error {
  constructor(reference) {
    super(`Booking reference ${reference} already exists.`);
    this.name = 'DuplicateReferenceError';
  }
}

// Error codes that mean "can't reach the database" rather than "bad query".
const UNAVAILABLE = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH',
  '57P01', '57P02', '57P03', '08000', '08001', '08003', '08006', // PostgreSQL shutdown/connection codes
]);

/** True when the error means the database is unreachable (the app should answer 503). */
export const isUnavailableError = (err) =>
  UNAVAILABLE.has(err?.code) ||
  /timeout exceeded when trying to connect|Connection terminated/i.test(err?.message || '') ||
  (Array.isArray(err?.errors) && err.errors.some((e) => UNAVAILABLE.has(e.code)));

/** A readable one-line description. Connection errors can have an empty message. */
export const describeError = (err) =>
  err?.message || err?.code || err?.errors?.map((e) => e.code || e.message).join(', ') || 'unknown error';
