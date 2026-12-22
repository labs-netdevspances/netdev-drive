import { randomInt } from 'node:crypto';
import config from '../config.js';
import { cars, extras, findCar, findLocation } from '../data/catalog.js';
import { addDays, daysBetween, parseDate, rangesOverlap, todayISO } from './dates.js';
import { BookingConflictError, DuplicateReferenceError } from '../store/index.js';

export const MAX_RENTAL_DAYS = 30;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- pricing ----------

export function quote(car, days, extraIds = []) {
  const chosen = extras.filter((e) => extraIds.includes(e.id));
  const base = car.dailyRate * days * 100; // cents
  const extrasTotal = chosen.reduce((sum, e) => sum + e.perDay * days * 100, 0);
  const subtotal = base + extrasTotal;
  const tax = Math.round(subtotal * config.taxRate);
  return {
    days,
    dailyRate: car.dailyRate,
    base: base / 100,
    extras: chosen.map((e) => ({ id: e.id, label: e.label, perDay: e.perDay, total: e.perDay * days })),
    extrasTotal: extrasTotal / 100,
    subtotal: subtotal / 100,
    taxRate: config.taxRate,
    tax: tax / 100,
    total: (subtotal + tax) / 100,
  };
}

export const formatMoney = (amount) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: config.currency,
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);

// ---------- searching ----------

/** Validates a pickup/return pair. Returns { pickup, dropoff, days } or { error }. */
export function checkDates(pickup, dropoff) {
  if (!pickup && !dropoff) return {};
  if (!parseDate(pickup)) return { error: 'Please choose a valid pick-up date.' };
  if (!parseDate(dropoff)) return { error: 'Please choose a valid return date.' };
  if (pickup < todayISO()) return { error: 'Pick-up date cannot be in the past.' };
  const days = daysBetween(pickup, dropoff);
  if (days < 1) return { error: 'Return date must be after the pick-up date.' };
  if (days > MAX_RENTAL_DAYS) return { error: `Rentals are limited to ${MAX_RENTAL_DAYS} days.` };
  return { pickup, dropoff, days };
}

export async function isAvailable(store, carId, pickup, dropoff) {
  const bookings = await store.forCar(carId);
  return !bookings.some((b) => rangesOverlap(pickup, dropoff, b.pickup, b.dropoff));
}

const SORTS = {
  recommended: (a, b) => b.rating - a.rating || a.dailyRate - b.dailyRate,
  'price-asc': (a, b) => a.dailyRate - b.dailyRate,
  'price-desc': (a, b) => b.dailyRate - a.dailyRate,
  rating: (a, b) => b.rating - a.rating || b.reviews - a.reviews,
};

export async function searchCars(store, query = {}) {
  const filters = {
    location: findLocation(query.location) ? query.location : '',
    pickup: query.pickup || '',
    dropoff: query.dropoff || '',
    category: query.category || '',
    transmission: query.transmission || '',
    seats: Number.parseInt(query.seats, 10) || 0,
    maxPrice: Number.parseInt(query.maxPrice, 10) || 0,
    sort: SORTS[query.sort] ? query.sort : 'recommended',
  };
  const dates = checkDates(filters.pickup, filters.dropoff);
  const booked = dates.days ? await store.bookedCarIds(dates.pickup, dates.dropoff) : null;

  let results = cars.filter(
    (car) =>
      (!filters.category || car.category === filters.category) &&
      (!filters.transmission || car.transmission === filters.transmission) &&
      (!filters.seats || car.seats >= filters.seats) &&
      (!filters.maxPrice || car.dailyRate <= filters.maxPrice),
  );

  results = results
    .map((car) => {
      if (!dates.days) return { ...car };
      return {
        ...car,
        available: !booked.has(car.id),
        quote: quote(car, dates.days),
      };
    })
    .sort((a, b) => (b.available ?? true) - (a.available ?? true) || SORTS[filters.sort](a, b));

  return { filters, dates, results };
}

// ---------- bookings ----------

const CONFLICT = 'Sorry, this car is already booked for some of those dates.';

function newReference() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
  return 'ND-' + Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

const asArray = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max);

/** Validates input and, if valid, stores a new booking. Returns { booking } or { errors, values }. */
export async function createBooking(store, input = {}) {
  const values = {
    carId: clean(input.carId, 60),
    location: clean(input.location, 20),
    pickup: clean(input.pickup, 10),
    dropoff: clean(input.dropoff, 10),
    extras: asArray(input.extras).map(String).filter((id) => extras.some((e) => e.id === id)),
    name: clean(input.name, 80),
    email: clean(input.email, 120).toLowerCase(),
    phone: clean(input.phone, 30),
  };
  const errors = {};

  const car = findCar(values.carId);
  if (!car) errors.carId = 'Please choose a car.';
  if (!findLocation(values.location)) errors.location = 'Please choose a pick-up location.';

  const dates = checkDates(values.pickup, values.dropoff);
  if (!dates.days) errors.dates = dates.error || 'Please choose your rental dates.';

  if (values.name.length < 2) errors.name = 'Please enter your full name.';
  if (!EMAIL.test(values.email)) errors.email = 'Please enter a valid email address.';

  if (car && dates.days && !(await isAvailable(store, car.id, dates.pickup, dates.dropoff))) {
    errors.dates = CONFLICT;
  }

  if (Object.keys(errors).length) return { errors, values };

  const now = new Date().toISOString();
  const booking = {
    reference: newReference(),
    status: 'confirmed',
    carId: car.id,
    carName: `${car.make} ${car.model}`,
    location: values.location,
    pickup: dates.pickup,
    dropoff: dates.dropoff,
    extras: values.extras,
    customer: { name: values.name, email: values.email, phone: values.phone },
    price: quote(car, dates.days, values.extras),
    createdAt: now,
    updatedAt: now,
  };

  // The availability check above gives a friendly message, but two people can
  // still click "Book" at the same moment. The store has the final say: it
  // throws BookingConflictError if the dates were taken in the meantime.
  for (let attempt = 1; ; attempt++) {
    try {
      await store.add(booking);
      return { booking };
    } catch (err) {
      if (err instanceof BookingConflictError) return { errors: { dates: CONFLICT }, values };
      if (err instanceof DuplicateReferenceError && attempt < 5) {
        booking.reference = newReference();
        continue;
      }
      throw err;
    }
  }
}

export async function findBooking(store, reference, email) {
  const booking = await store.findByReference(reference);
  if (!booking || booking.customer.email !== String(email || '').trim().toLowerCase()) return null;
  return booking;
}

export const canCancel = (booking) => booking.status === 'confirmed' && booking.pickup > todayISO();

export { addDays, todayISO };
