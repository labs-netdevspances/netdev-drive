# NetDev Drive: car rental app (Node.js)

[![CI](https://github.com/labs-netdevspances/netdev-drive/actions/workflows/ci.yml/badge.svg)](https://github.com/labs-netdevspances/netdev-drive/actions/workflows/ci.yml)

A modern, self-contained car rental web app from [netdevspaces.com](https://netdevspaces.com), built for practising **deploying a Node.js app to AWS**.

- Browse and filter 12 cars, check availability for your dates and see live prices
- Book a car with extras, get a reference (`ND-XXXXXX`), then look up or cancel the booking
- JSON API, a `/health` endpoint, and a `/system` page that shows **which server/instance answered**

It is small on purpose: **Express + EJS, two dependencies, no database, no build step.** It runs anywhere Node.js runs.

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

```bash
npm test                  # runs the built-in Node test runner
```

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the tests on Node 22 and 24 for every push to `main` and every pull request. It then builds the Docker image and checks that the container answers `/health`.

## Project layout

```
src/
  server.js          # starts HTTP server, graceful shutdown (SIGTERM)
  app.js             # Express app: middleware, /health, routes, errors
  config.js          # every setting comes from environment variables
  data/catalog.js    # cars, locations, extras (static)
  lib/store.js       # bookings saved to data/bookings.json
  lib/rentals.js     # search, availability, pricing, validation
  lib/runtime.js     # host info + EC2/ECS metadata for /system
  routes/web.js      # HTML pages
  routes/api.js      # JSON API
views/               # EJS templates
public/              # CSS, JS, images
deploy/              # Nginx config + EC2 user-data script
Dockerfile, Procfile, ecosystem.config.cjs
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
| `DATA_DIR`     | `data`         | Where `bookings.json` lives |
| `TRUST_PROXY`  | `1`            | Proxy hops to trust (Nginx or ALB) so `req.ip` is the real client |
| `AWS_METADATA` | `true`         | Query EC2 IMDSv2 / ECS task metadata on `/system` |
| `LOG_REQUESTS` | `true`         | One log line per request to stdout (goes to CloudWatch on ECS/EB) |
| `TAX_RATE`     | `0.1`          | |

## Endpoints

| Path | What |
|------|------|
| `GET /health` | `200 {"status":"ok", ...}` for load balancer / ECS / Docker health checks |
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

The app already does the things AWS expects:

- reads `PORT` from the environment
- exposes `GET /health` for health checks
- logs to stdout/stderr
- shuts down gracefully on `SIGTERM`
- sets keep-alive timeouts above the ALB's 60 s idle timeout (avoids random 502s)
- trusts `X-Forwarded-*` headers from Nginx or a load balancer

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

Bookings are saved to `data/bookings.json` **on the local disk**. That's fine on one EC2 instance, but:

- on **ECS/Fargate** or a replaced Beanstalk instance, the file **disappears** when the task or instance is replaced;
- behind a **load balancer**, each instance has **its own** file, so a booking made on one server is "missing" on another.

Fixing this makes a good next lesson: move bookings to **DynamoDB** or **RDS (PostgreSQL/MySQL)**, or mount **EFS** at `DATA_DIR`. Only `src/lib/store.js` needs to change.

---

## Car photos

The car photos in `public/img/cars/` come from **Wikimedia Commons** and are freely licensed (CC BY-SA, plus one CC0). The CC BY-SA licenses require credit, so the app shows:

- a credit on each car's page, and
- a full list at **`/credits`**, with author, license and source links (generated from `src/data/photo-credits.json`).

Keep these credits if you fork the app. To swap a photo, replace the JPEG and update its entry in `photo-credits.json`. A car without a photo falls back to the built-in SVG illustration.

The app loads nothing from third-party servers: all images are served locally.
