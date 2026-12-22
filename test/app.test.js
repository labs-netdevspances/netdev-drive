import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Storage for the tests:
//   npm test                                         -> JSON file in a temp folder
//   TEST_DATABASE_URL=postgres://... npm test        -> PostgreSQL (the bookings table is EMPTIED)
// DATABASE_URL / PGHOST are set explicitly (to '' if unused) so values in a
// local .env file can never point the tests at a real database.
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'car-rental-test-'));
process.env.DATA_DIR = dataDir;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || '';
process.env.PGHOST = '';
process.env.LOG_REQUESTS = 'false';
process.env.AWS_METADATA = 'false';

const { default: config } = await import('../src/config.js');
const { createApp } = await import('../src/app.js');
const { createStore } = await import('../src/store/index.js');
const { addDays, todayISO } = await import('../src/lib/dates.js');

let server;
let base;
let store;

before(async () => {
  store = await createStore(config);
  if (store.driver === 'postgres') await store.pool.query('TRUNCATE bookings');
  server = createApp(store).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await store.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test(`uses the expected store (${process.env.TEST_DATABASE_URL ? 'postgres' : 'json'})`, () => {
  assert.equal(store.driver, process.env.TEST_DATABASE_URL ? 'postgres' : 'json');
});

const pickup = addDays(todayISO(), 10);
const dropoff = addDays(todayISO(), 13);

test('GET /health returns ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.ok(body.hostname);
});

test('pages render', async () => {
  for (const url of ['/', '/cars', '/cars/tesla-model-3', '/bookings', '/system', '/credits']) {
    const res = await fetch(base + url);
    assert.equal(res.status, 200, url);
    assert.match(await res.text(), /<\/html>/, url);
  }
});

test('car photos are served', async () => {
  const res = await fetch(`${base}/img/cars/tesla-model-3.jpg`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
});

test('unknown routes return 404', async () => {
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.equal((await fetch(`${base}/cars/not-a-car`)).status, 404);
  assert.equal((await fetch(`${base}/api/nope`)).status, 404);
});

test('API filters cars', async () => {
  const res = await fetch(`${base}/api/cars?category=Electric`);
  const body = await res.json();
  assert.ok(body.count > 0);
  assert.ok(body.cars.every((c) => c.category === 'Electric'));
});

test('API rejects invalid dates', async () => {
  const res = await fetch(`${base}/api/cars?pickup=${dropoff}&dropoff=${pickup}`);
  assert.equal(res.status, 400);
});

test('booking flow: create, look up, prevent double booking', async () => {
  const payload = {
    carId: 'toyota-rav4', location: 'sea', pickup, dropoff,
    extras: ['insurance'], name: 'Ada Lovelace', email: 'ada@example.com',
  };
  const post = (body) =>
    fetch(`${base}/api/bookings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const created = await post(payload);
  assert.equal(created.status, 201);
  const booking = await created.json();
  assert.match(booking.reference, /^ND-[A-Z2-9]{6}$/);
  // 3 days × $65 + 3 × $18 insurance = $249, plus 10% tax
  assert.equal(booking.price.subtotal, 249);
  assert.equal(booking.price.total, 273.9);

  const found = await fetch(`${base}/api/bookings/${booking.reference}?email=ADA@example.com`);
  assert.equal(found.status, 200);

  const wrongEmail = await fetch(`${base}/api/bookings/${booking.reference}?email=eve@example.com`);
  assert.equal(wrongEmail.status, 404);

  const overlap = await post({ ...payload, pickup: addDays(pickup, 1), dropoff: addDays(dropoff, 2) });
  assert.equal(overlap.status, 422);
  assert.ok((await overlap.json()).errors.dates);

  const backToBack = await post({ ...payload, pickup: dropoff, dropoff: addDays(dropoff, 2) });
  assert.equal(backToBack.status, 201);

  assert.equal(await store.count(), 2);
});

test('simultaneous bookings for the same dates: exactly one wins', async () => {
  const body = JSON.stringify({
    carId: 'chrysler-pacifica', location: 'aus', pickup, dropoff, name: 'Racer', email: 'race@example.com',
  });
  const responses = await Promise.all(
    Array.from({ length: 8 }, () =>
      fetch(`${base}/api/bookings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })),
  );
  const statuses = responses.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 422, 422, 422, 422, 422, 422, 422]);
});

test('cancelling a booking frees the dates', async () => {
  const payload = { carId: 'hyundai-sonata', location: 'chi', pickup, dropoff, name: 'Alan Turing', email: 'alan@example.com' };
  const post = () =>
    fetch(`${base}/api/bookings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });

  const { reference } = await (await post()).json();
  assert.equal((await post()).status, 422);

  const cancel = await fetch(`${base}/bookings/${reference}/cancel`, {
    method: 'POST', body: new URLSearchParams({ email: 'alan@example.com' }), redirect: 'manual',
  });
  assert.equal(cancel.status, 303);
  const cancelled = await (await fetch(`${base}/api/bookings/${reference}?email=alan@example.com`)).json();
  assert.equal(cancelled.status, 'cancelled');

  assert.equal((await post()).status, 201);
});

test('search marks booked cars as unavailable', async () => {
  const res = await fetch(`${base}/api/cars?pickup=${pickup}&dropoff=${dropoff}`);
  const { cars } = await res.json();
  assert.equal(cars.find((c) => c.id === 'toyota-rav4').available, false);
  assert.equal(cars.find((c) => c.id === 'porsche-911').available, true);
});

test('HTML booking form redirects to confirmation', async () => {
  const form = new URLSearchParams({
    carId: 'honda-civic', location: 'jfk', pickup, dropoff, name: 'Grace Hopper', email: 'grace@example.com',
  });
  const res = await fetch(`${base}/bookings`, { method: 'POST', body: form, redirect: 'manual' });
  assert.equal(res.status, 303);
  const page = await fetch(base + res.headers.get('location'));
  assert.match(await page.text(), /You’re booked!/);
});

test('HTML booking form shows validation errors', async () => {
  const form = new URLSearchParams({ carId: 'honda-civic', location: 'jfk', pickup, dropoff, name: '', email: 'bad' });
  const res = await fetch(`${base}/bookings`, { method: 'POST', body: form });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /valid email/);
});
