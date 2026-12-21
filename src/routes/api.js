import { Router } from 'express';
import { categories, extras, findCar, locations } from '../data/catalog.js';
import { createBooking, findBooking, searchCars } from '../lib/rentals.js';

// A small JSON API – handy for showing students API Gateway, curl tests,
// or a separate frontend later on.
export default function apiRoutes(store) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({
      endpoints: [
        'GET  /api/cars?category=&transmission=&seats=&maxPrice=&pickup=YYYY-MM-DD&dropoff=YYYY-MM-DD&sort=',
        'GET  /api/cars/:id',
        'GET  /api/meta',
        'POST /api/bookings',
        'GET  /api/bookings/:reference?email=',
      ],
    });
  });

  router.get('/meta', (req, res) => res.json({ locations, categories, extras }));

  router.get('/cars', (req, res) => {
    const { filters, dates, results } = searchCars(store, req.query);
    if (dates.error) return res.status(400).json({ error: dates.error });
    res.json({ filters, count: results.length, cars: results });
  });

  router.get('/cars/:id', (req, res) => {
    const car = findCar(req.params.id);
    if (!car) return res.status(404).json({ error: 'Car not found' });
    res.json(car);
  });

  router.post('/bookings', async (req, res, next) => {
    try {
      const result = await createBooking(store, req.body);
      if (result.errors) return res.status(422).json({ errors: result.errors });
      res.status(201).location(`/api/bookings/${result.booking.reference}`).json(result.booking);
    } catch (err) {
      next(err);
    }
  });

  router.get('/bookings/:reference', (req, res) => {
    const booking = findBooking(store, req.params.reference, req.query.email);
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    res.json(booking);
  });

  router.use((req, res) => res.status(404).json({ error: 'Not found' }));

  return router;
}
