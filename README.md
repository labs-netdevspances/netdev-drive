# NetDev Drive: car rental app (Node.js)

[![CI](https://github.com/labs-netdevspances/netdev-drive/actions/workflows/ci.yml/badge.svg)](https://github.com/labs-netdevspances/netdev-drive/actions/workflows/ci.yml)

A modern, self-contained car rental web app from [netdevspaces.com](https://netdevspaces.com), built for practising **deploying a Node.js app to AWS**.

- Browse and filter 12 cars, check availability for your dates and see live prices
- Book a car with extras, get a reference (`ND-XXXXXX`), then look up or cancel the booking
- JSON API, a `/health` endpoint, and a `/system` page that shows **which server/instance answered**

It is small on purpose: **Express + EJS, no build step, three dependencies.** Bookings go to a JSON file by default, so there is nothing to set up. Set `DATABASE_URL` and they go to **PostgreSQL** instead (locally with Docker, on AWS with **Amazon RDS**).

---

## Run it locally

Requires **Node.js 20.12+** (22 LTS recommended).

```bash
npm install
cp .env.example .env      # optional
npm run dev               # restarts on file changes
# or
npm start
```

Open http://localhost:3000.

### With PostgreSQL

```bash
docker compose up --build              # app + PostgreSQL 17 → http://localhost:3000
```

Or run only the database in Docker and the app with `npm run dev`:

```bash
docker compose up -d db
echo 'DATABASE_URL=postgres://drive:drive@localhost:5432/drive' >> .env
npm run dev
```

Open `/system`: the **Storage** panel says which store is in use.

### Tests

```bash
npm test                                                     # JSON store
TEST_DATABASE_URL=postgres://drive:drive@localhost:5432/drive npm test   # PostgreSQL (empties the bookings table!)
```

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every push to `main` and every pull request:

1. the tests on Node 22 and 24 (JSON store);
2. the tests against a PostgreSQL 17 service container;
3. `docker compose up`, then a check that `/health` reports PostgreSQL and that a booking succeeds.

## Project layout

```
src/
  server.js          # starts HTTP server, graceful shutdown (SIGTERM)
  app.js             # Express app: middleware, /health, routes, errors
  config.js          # every setting comes from environment variables
  data/catalog.js    # cars, locations, extras (static)
  lib/rentals.js     # search, availability, pricing, validation
  store/
    index.js         # picks the store: PostgreSQL if DATABASE_URL is set, else JSON
    json-store.js    # bookings in data/bookings.json
    postgres-store.js# bookings in PostgreSQL (connection pool, SSL)
    schema.sql       # tables + the "no double bookings" constraint
    migrate.js       # npm run db:migrate
  lib/runtime.js     # host info + EC2/ECS metadata for /system
  routes/web.js      # HTML pages
  routes/api.js      # JSON API
views/               # EJS templates
public/              # CSS, JS, images
deploy/              # Nginx config + EC2 user-data script
Dockerfile, compose.yaml, Procfile, ecosystem.config.cjs
```

## Configuration

All settings are environment variables (see `.env.example`):

| Variable       | Default        | Notes |
|----------------|----------------|-------|
| `PORT`         | `3000`         | Elastic Beanstalk sets this to `8080` automatically |
| `HOST`         | `0.0.0.0`      | Listen on all interfaces |
| `NODE_ENV`     | `development`  | Use `production` on AWS (hides stack traces, enables caching) |
| `APP_NAME`     | `NetDev Drive` | Shown in the header |
| `APP_VERSION`  | from `package.json` | Shown in the footer. Bump it between deploys to *see* a rolling update |
| `DATA_DIR`     | `data`         | Where `bookings.json` lives (JSON store only) |
| `TRUST_PROXY`  | `1`            | Proxy hops to trust (Nginx or ALB) so `req.ip` is the real client |
| `AWS_METADATA` | `true`         | Query EC2 IMDSv2 / ECS task metadata on `/system` |
| `LOG_REQUESTS` | `true`         | One log line per request to stdout (goes to CloudWatch on ECS/EB) |
| `TAX_RATE`     | `0.1`          | |

**Database settings.** All are optional: without them the JSON store is used.

| Variable | Default | Notes |
|----------|---------|-------|
| `DATABASE_URL` | – | `postgres://user:password@host:5432/dbname`. Setting it switches to PostgreSQL |
| `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | – | Alternative to `DATABASE_URL`, one value each (easy to fill from Secrets Manager on ECS). `PGHOST` switches to PostgreSQL |
| `DATABASE_SSL` | `off` for localhost, else `require` | `off`, `require` (encrypted), or `verify` (encrypted + certificate checked) |
| `DATABASE_SSL_CA` | – | CA bundle file for `verify`, e.g. the [RDS global bundle](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem) |
| `DATABASE_POOL_MAX` | `10` | Connections per app process |
| `DATABASE_MIGRATE` | `true` | Create the tables on start-up. Set `false` and run `npm run db:migrate` as a separate step if you prefer |
| `DATABASE_CONNECT_RETRIES` | `6` | Start-up attempts (about 25 s in total) while the database is unreachable |

## Endpoints

| Path | What |
|------|------|
| `GET /health` | `200 {"status":"ok", ...}` for load balancer / ECS / Docker health checks. `503` if storage is unreachable |
| `GET /system` | Hostname, Node version, uptime, memory, **EC2 instance ID & AZ** or **ECS task** |
| `GET /api` | Lists the API endpoints |
| `GET /api/cars?category=SUV&pickup=YYYY-MM-DD&dropoff=YYYY-MM-DD` | Search cars |
| `POST /api/bookings` | Create a booking (JSON body: `carId, location, pickup, dropoff, name, email, extras[]`) |
| `GET /api/bookings/:reference?email=` | Look up a booking |

Every response also carries an `X-Served-By: <hostname>` header.

```bash
curl -s localhost:3000/health
curl -s -X POST localhost:3000/api/bookings -H 'content-type: application/json' \
  -d '{"carId":"tesla-model-3","location":"sea","pickup":"2027-01-10","dropoff":"2027-01-13","name":"Ada","email":"ada@example.com"}'
```

---

## Deploying to AWS

> 📘 **Step-by-step lab guide:** [docs/deploy-aws.md](docs/deploy-aws.md) walks through **EC2 + RDS** and **Elastic Beanstalk + RDS** from an empty account to a working app, with troubleshooting and clean-up.

The app already does the things AWS expects:

- reads `PORT` from the environment
- exposes `GET /health` for health checks
- logs to stdout/stderr
- shuts down gracefully on `SIGTERM`
- sets keep-alive timeouts above the ALB's 60 s idle timeout (avoids random 502s)
- trusts `X-Forwarded-*` headers from Nginx or a load balancer
- with PostgreSQL: retries the database at start-up, answers `503` (not a crash) if it goes away, and reconnects when it's back

### Option 1: EC2 + PM2 + Nginx (the classic)

1. Launch an **Amazon Linux 2023** instance. In its security group, allow **SSH (22)** from your IP and **HTTP (80)** from anywhere.
2. Either paste [`deploy/ec2-user-data.sh`](deploy/ec2-user-data.sh) into *User data* (after setting `REPO_URL`), or SSH in and do it by hand:

   ```bash
   sudo dnf install -y git nginx nodejs22 nodejs22-npm   # package names can change; `dnf search nodejs` lists them
   sudo npm install -g pm2
   git clone https://github.com/labs-netdevspances/netdev-drive.git car-rental && cd car-rental
   npm ci --omit=dev
   pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
   sudo cp deploy/nginx/car-rental.conf /etc/nginx/conf.d/
   sudo systemctl enable --now nginx
   ```
3. Browse to `http://<public-ip>/`. Then open `/system` to see the instance ID and availability zone.

**Next steps:** an Elastic IP, a Route 53 domain, HTTPS with `certbot --nginx`.

### Option 2: Elastic Beanstalk

The `Procfile` tells Beanstalk how to start the app, and Beanstalk sets `PORT` for you.

```bash
eb init -p node.js car-rental        # pick your region
eb create car-rental-env
eb setenv NODE_ENV=production APP_VERSION=1.0.0
eb open
```

Or zip the project **without `node_modules`** and upload it in the console. Set the environment's health check URL to `/health`.

### Option 3: Docker → ECR → ECS Fargate (or App Runner)

```bash
docker build -t car-rental .
docker run -p 3000:3000 car-rental          # test locally

aws ecr create-repository --repository-name car-rental
aws ecr get-login-password | docker login --username AWS --password-stdin <acct>.dkr.ecr.<region>.amazonaws.com
docker tag car-rental <acct>.dkr.ecr.<region>.amazonaws.com/car-rental:1.0.0
docker push <acct>.dkr.ecr.<region>.amazonaws.com/car-rental:1.0.0
```

Then create an ECS service on Fargate with container port `3000` behind an Application Load Balancer, using health check path `/health`. On Apple Silicon, build with `--platform linux/amd64`, or choose ARM64 in the task definition.

### Exercise: load balancing you can see

Put **two or more instances/tasks** behind an **Application Load Balancer** and refresh `/system`. The hostname and instance ID change from request to request. Then bump `APP_VERSION` and redeploy to watch a rolling update happen in the footer.

### ⚠️ About storage (a deliberate teaching point)

By default, bookings are saved to `data/bookings.json` **on the local disk**. That's fine on one EC2 instance, but:

- on **ECS/Fargate** or a replaced Beanstalk instance, the file **disappears** when the task or instance is replaced;
- behind a **load balancer**, each instance has **its own** file, so a booking made on one server is "missing" on another.

Try it: run two instances with the JSON store behind an ALB, make a booking, and refresh "My booking" a few times. It only shows up on one server. Then add PostgreSQL ⬇️

---

## Adding a database: Amazon RDS for PostgreSQL

### 1. Create a security group for the database

In the VPC console, create `netdev-drive-db` with **one inbound rule**: type *PostgreSQL* (TCP 5432), source = **the security group of your app servers** (EC2 instances or ECS tasks). Never `0.0.0.0/0`.

### 2. Create the database

RDS → *Create database*:

- **Engine:** PostgreSQL 17 · **Template:** Free tier (or Dev/Test)
- **DB instance identifier:** `netdev-drive` · **Master username:** `drive`
- **Credentials:** *Managed in AWS Secrets Manager* (recommended), or self-managed for a first lab
- **Connectivity:** the same VPC as the app · **Public access:** *No* · **VPC security group:** `netdev-drive-db`
- **Additional configuration → Initial database name:** `drive` (easy to miss. Without it there is only the `postgres` database)

Wait until the status is *Available*, then copy the **endpoint**.

### 3. Point the app at it

The app creates its tables on first start. You don't need to run any SQL.

**EC2 (PM2):** add the setting to `.env` in the app folder, then `pm2 restart car-rental`:

```bash
DATABASE_URL=postgres://drive:<password>@netdev-drive.xxxxxxxx.<region>.rds.amazonaws.com:5432/drive
```

> If the password contains characters like `@ : / ? # %`, URL-encode them in `DATABASE_URL` (`encodeURIComponent` in Node), or use `PGHOST`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` instead, which need no encoding.

**Elastic Beanstalk:** `eb setenv DATABASE_URL=postgres://...`. Create the RDS database separately as above, not with "Add database" in the Beanstalk environment. Otherwise it is deleted together with the environment.

**ECS:** pass the non-secret values as environment variables, and let ECS fetch the password from the secret RDS created:

```json
"environment": [
  { "name": "PGHOST", "value": "netdev-drive.xxxxxxxx.<region>.rds.amazonaws.com" },
  { "name": "PGDATABASE", "value": "drive" },
  { "name": "PGUSER", "value": "drive" }
],
"secrets": [
  { "name": "PGPASSWORD", "valueFrom": "arn:aws:secretsmanager:<region>:<account>:secret:rds!db-xxxx:password::" }
]
```

The task **execution role** needs `secretsmanager:GetSecretValue` on that secret.

### 4. Check it

Open `/system`. The Storage panel should say **PostgreSQL** with **Connection encrypted (SSL): Yes**. With two or more servers behind the load balancer, a booking made on one is now visible on all of them.

Connections to RDS are encrypted by default (`DATABASE_SSL=require`). To also verify the server's certificate, download the [RDS CA bundle](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem) and set `DATABASE_SSL=verify` and `DATABASE_SSL_CA=/path/to/global-bundle.pem`.

### Troubleshooting

| Error in the logs | Likely cause |
|-------------------|--------------|
| `Waiting for PostgreSQL ... ETIMEDOUT`, then exit | Security group doesn't allow the app on 5432, or the app and database are in different VPCs |
| `ENOTFOUND` | Typo in the endpoint |
| `password authentication failed` | Wrong password, or special characters not URL-encoded |
| `database "drive" does not exist` | No *Initial database name* was set: create it (`CREATE DATABASE drive;`) or use `/postgres` |
| `no pg_hba.conf entry ... no encryption` | `DATABASE_SSL=off` against RDS: remove it or set `require` |
| `self-signed certificate in certificate chain` | `DATABASE_SSL=verify` without the RDS CA bundle in `DATABASE_SSL_CA` |

### How double bookings are prevented

Two people can click "Book" for the same car at the same moment, possibly on **different servers**. Checking availability first and then inserting isn't enough. So the table itself forbids overlapping bookings with a PostgreSQL **exclusion constraint** (see [`src/store/schema.sql`](src/store/schema.sql)):

```sql
EXCLUDE USING gist (car_id WITH =, daterange(pickup, dropoff, '[)') WITH &&)
  WHERE (status = 'confirmed')
```

If a second booking slips through, the database rejects it and the app shows "already booked". A test sends 8 identical bookings at once and checks that exactly one wins.

---

## Car photos

The car photos in `public/img/cars/` come from **Wikimedia Commons** and are freely licensed (CC BY-SA, plus one CC0). The CC BY-SA licenses require credit, so the app shows:

- a credit on each car's page, and
- a full list at **`/credits`**, with author, license and source links (generated from `src/data/photo-credits.json`).

Keep these credits if you fork the app. To swap a photo, replace the JPEG and update its entry in `photo-credits.json`. A car without a photo falls back to the built-in SVG illustration.

The app loads nothing from third-party servers: all images are served locally.
