-- NetDev Drive database schema (PostgreSQL 13+).
-- Safe to run many times: every statement is "IF NOT EXISTS".
-- Applied automatically on start-up (DATABASE_MIGRATE=true) or with:  npm run db:migrate

-- Lets the exclusion constraint below combine "=" on text with "&&" on date ranges.
-- btree_gist is a trusted extension, so the RDS master user can create it.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS bookings (
  reference       text        PRIMARY KEY,
  status          text        NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  car_id          text        NOT NULL,
  car_name        text        NOT NULL,
  location        text        NOT NULL,
  pickup          date        NOT NULL,
  dropoff         date        NOT NULL CHECK (dropoff > pickup),
  extras          text[]      NOT NULL DEFAULT '{}',
  customer_name   text        NOT NULL,
  customer_email  text        NOT NULL,
  customer_phone  text        NOT NULL DEFAULT '',
  price           jsonb       NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- The database itself refuses double bookings: two confirmed bookings for
  -- the same car may not have overlapping dates. This stays correct even with
  -- many app servers behind a load balancer accepting bookings at once.
  -- '[)' means the return day is exclusive (return on the 10th, re-rent on the 10th).
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
    car_id WITH =,
    daterange(pickup, dropoff, '[)') WITH &&
  ) WHERE (status = 'confirmed')
);

CREATE INDEX IF NOT EXISTS bookings_customer_email_idx ON bookings (customer_email);
