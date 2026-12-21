import { Router } from 'express';
import { cars, categories, extras, findCar, findLocation, locations } from '../data/catalog.js';
import { formatDate } from '../lib/dates.js';
import {
  addDays, canCancel, checkDates, createBooking, findBooking, isAvailable, quote, searchCars, todayISO,
} from '../lib/rentals.js';
import { awsMetadata, serverInfo } from '../lib/runtime.js';

export default function webRoutes(store) {
  const router = Router();

  router.get('/', (req, res) => {
    const featured = [...cars].sort((a, b) => b.rating - a.rating).slice(0, 8);
    res.render('index', {
      featured,
      categories: categories.map((name) => ({
        name,
        count: cars.filter((c) => c.category === name).length,
        from: Math.min(...cars.filter((c) => c.category === name).map((c) => c.dailyRate)),
        sample: cars.find((c) => c.category === name),
      })),
      defaults: { pickup: addDays(todayISO(), 1), dropoff: addDays(todayISO(), 4) },
    });
  });

  router.get('/cars', async (req, res) => {
    const { filters, dates, results } = await searchCars(store, req.query);
    res.render('cars', { title: 'Browse cars', filters, dates, results, categories });
  });

  router.get('/cars/:id', async (req, res, next) => {
    const car = findCar(req.params.id);
    if (!car) return next();
    const values = {
      location: findLocation(req.query.location) ? req.query.location : locations[0].id,
      pickup: req.query.pickup || addDays(todayISO(), 1),
      dropoff: req.query.dropoff || addDays(todayISO(), 4),
      extras: [],
    };
    await renderCar(res, car, values);
  });

  // Express 5 sends errors thrown in async handlers to the error handler for us.
  router.post('/bookings', async (req, res) => {
    const result = await createBooking(store, req.body);
    if (result.errors) {
      const car = findCar(result.values.carId);
      if (!car) return res.redirect(303, '/cars');
      return renderCar(res.status(422), car, result.values, result.errors);
    }
    const { reference, customer } = result.booking;
    const qs = new URLSearchParams({ reference, email: customer.email, created: '1' });
    res.redirect(303, `/bookings?${qs}`);
  });

  router.get('/bookings', async (req, res) => {
    const { reference = '', email = '' } = req.query;
    let booking = null;
    let error = null;
    if (reference || email) {
      booking = await findBooking(store, reference, email);
      if (!booking) error = 'We couldn’t find a booking with that reference and email.';
    }
    res.render('bookings', {
      title: 'Manage booking',
      reference,
      email,
      booking,
      error,
      created: req.query.created === '1' && booking,
      cancelled: req.query.cancelled === '1' && booking,
      car: booking && findCar(booking.carId),
      location: booking && findLocation(booking.location),
      canCancel: booking && canCancel(booking),
    });
  });

  router.post('/bookings/:reference/cancel', async (req, res) => {
    const booking = await findBooking(store, req.params.reference, req.body.email);
    if (booking && canCancel(booking)) await store.setStatus(booking.reference, 'cancelled');
    const qs = new URLSearchParams({
      reference: req.params.reference, email: req.body.email || '', cancelled: '1',
    });
    res.redirect(303, `/bookings?${qs}`);
  });

  router.get('/credits', (req, res) => res.render('credits', { title: 'Photo credits', cars }));

  router.get('/system', async (req, res) => {
    const [aws, storage, bookingsCount] = await Promise.all([
      awsMetadata(),
      store.describe().catch((err) => ({ driver: store.driver, details: { Error: err.message } })),
      store.count().catch(() => '—'),
    ]);
    res.render('system', {
      title: 'System info',
      info: serverInfo(),
      aws,
      storage,
      bookingsCount,
      request: {
        'Client IP': req.ip,
        Protocol: req.protocol,
        Host: req.get('host'),
        'X-Forwarded-For': req.get('x-forwarded-for') || '—',
        'User agent': req.get('user-agent') || '—',
      },
    });
  });

  async function renderCar(res, car, values, errors = {}) {
    const dates = checkDates(values.pickup, values.dropoff);
    const [available, bookings] = await Promise.all([
      dates.days ? isAvailable(store, car.id, dates.pickup, dates.dropoff) : null,
      store.forCar(car.id),
    ]);
    const upcoming = bookings.filter((b) => b.dropoff > todayISO()).slice(0, 5);
    res.render('car', {
      title: `${car.make} ${car.model}`,
      car,
      values,
      errors,
      extras,
      dates,
      available,
      quote: dates.days ? quote(car, dates.days, values.extras) : null,
      upcoming,
      formatDate,
      related: cars.filter((c) => c.category === car.category && c.id !== car.id).slice(0, 3),
    });
  }

  return router;
}
