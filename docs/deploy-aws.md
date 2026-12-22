# Deploying NetDev Drive to AWS with a PostgreSQL database

This guide deploys the app in two ways, both with **Amazon RDS for PostgreSQL** storing the bookings:

| | Option 1: EC2 + RDS | Option 2: Elastic Beanstalk + RDS |
|---|---|---|
| You manage | The server: OS packages, Node.js, PM2, Nginx | Only your code and settings |
| AWS manages | The database | The database, servers, load balancer, scaling, rolling deploys |
| Good for learning | How a Node app really runs on Linux | How a managed platform deploys and heals an app |
| Time | About 45 minutes | About 30 minutes |

Both options use the same database setup (Part A), so do that first.

> **Cost.** RDS, EC2, load balancers and Elastic IPs are billed by the hour, and some are outside the free tier. Do the [clean-up](#clean-up) when you finish the lab.

---

## What you need

- An AWS account and a region you'll use for everything (for example `us-east-1`). **Create every resource in the same region and the same VPC.** The default VPC is fine.
- The app's code: https://github.com/labs-netdevspances/netdev-drive (fork it if you want to deploy your own changes).
- For Option 1: an SSH client and an EC2 key pair.
- For Option 2: optionally, the [EB CLI](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/eb-cli3.html) (`pip install awsebcli`). You can also do everything in the console.

### How the app finds the database

The app reads its settings from environment variables. As soon as `PGHOST` (or `DATABASE_URL`) is set, it stores bookings in PostgreSQL instead of a local JSON file:

| Variable | Value |
|---|---|
| `PGHOST` | The RDS endpoint, e.g. `netdev-drive.abc123xyz.us-east-1.rds.amazonaws.com` |
| `PGPORT` | `5432` (optional, it's the default) |
| `PGDATABASE` | `drive` |
| `PGUSER` | `drive` |
| `PGPASSWORD` | The master password |

This guide uses these separate `PG*` variables rather than a single `DATABASE_URL`, because a password inside a URL must be URL-encoded if it contains characters like `:` `#` `?` `%`. The separate variables need no encoding.

On the first start the app **creates its tables itself**, so you never have to run SQL by hand. Connections to RDS are **encrypted** by default.

---

## Part A: Create the database (both options)

### A1. Create two security groups

A security group is a firewall around a resource. You'll make one for the app servers and one for the database, and allow **only the app servers** to reach the database.

In **EC2 → Security Groups → Create security group** (choose the same VPC both times):

1. **`netdev-drive-app`**: the app servers.
   - Option 1 (EC2): add inbound rules for **SSH, port 22, source *My IP*** and **HTTP, port 80, source *Anywhere-IPv4***.
   - Option 2 (Beanstalk): leave the inbound rules **empty**. Beanstalk adds its own rules for web traffic. This group just *identifies* the servers to the database.
2. **`netdev-drive-db`**: the database. Add one inbound rule:
   - Type **PostgreSQL** (TCP 5432), source **Custom → `netdev-drive-app`** (pick the security group, not an IP address).

> 🔒 Never open port 5432 to `0.0.0.0/0`. Using the app's security group as the source means "any server in that group", which also covers servers added later by scaling.

### A2. Create the RDS database

**RDS → Databases → Create database:**

| Setting | Value |
|---|---|
| Creation method | Standard create |
| Engine | **PostgreSQL**, latest **17.x** |
| Template | **Free tier** (or Dev/Test) |
| DB instance identifier | `netdev-drive` |
| Master username | `drive` |
| Credentials management | **Self managed**, and type a password. Write it down: you'll need it in step B or C |
| Instance class | `db.t4g.micro` or `db.t3.micro` |
| Storage | 20 GiB, gp3. You can turn off storage autoscaling for a lab |
| Compute resource | Don't connect to an EC2 compute resource (you did the security groups yourself) |
| VPC | The same VPC as the app |
| Public access | **No** |
| VPC security group | **Choose existing** → `netdev-drive-db`. Remove `default` |
| **Additional configuration → Initial database name** | **`drive`** ⚠️ |

> ⚠️ **Initial database name** is hidden under *Additional configuration* at the bottom of the page and is easy to miss. If you skip it, only the built-in `postgres` database exists and the app fails with `database "drive" does not exist`. If that happens, set `PGDATABASE=postgres`.

Click **Create database**. It takes about 5 to 10 minutes. When the status is **Available**, open the database and copy the **Endpoint** from *Connectivity & security*. That's your `PGHOST`.

> 💡 **Going further:** *Managed in AWS Secrets Manager* is the better choice for production, because the password is generated, stored and rotated for you. The app then needs to read the secret at deploy time. This guide uses a self-managed password to keep the first lab simple.

---

## Option 1: EC2 + RDS

You'll launch one Amazon Linux 2023 server. A start-up script installs Node.js 22, PM2 (keeps the app running) and Nginx (receives web traffic on port 80 and passes it to the app on port 3000).

```
Browser ──:80──▶ Nginx ──:3000──▶ Node app (PM2) ──:5432──▶ RDS PostgreSQL
                └──────────── EC2 instance ────────────┘
```

### B1. Launch the instance

**EC2 → Instances → Launch instances:**

| Setting | Value |
|---|---|
| Name | `netdev-drive-web` |
| AMI | **Amazon Linux 2023** (64-bit x86) |
| Instance type | `t3.micro` (or `t2.micro`) |
| Key pair | Your key pair, or create one and download the `.pem` file |
| Network settings → Edit | Same VPC as the database, a **public** subnet, **Auto-assign public IP: Enable** |
| Firewall (security groups) | **Select existing** → `netdev-drive-app` |
| Advanced details → **User data** | Paste the whole of [`deploy/ec2-user-data.sh`](../deploy/ec2-user-data.sh). Change `REPO_URL` if you use a fork |

Click **Launch instance**. The user data script runs once on first boot and takes about 2 to 3 minutes. It:

1. installs `git`, `nginx`, `nodejs22` and PM2,
2. clones the app to `/opt/car-rental` and runs `npm ci --omit=dev`,
3. installs the Nginx config and starts Nginx,
4. starts the app with PM2 and sets PM2 to start again after a reboot.

### B2. Check it works without the database

Browse to `http://<public-IPv4-address>/`. You should see NetDev Drive. Open `/system`: **Storage** says **JSON file**, because no database is configured yet.

If the page doesn't load, SSH in (next step) and read the boot log:

```bash
sudo tail -n 50 /var/log/cloud-init-output.log
```

### B3. Connect the app to RDS

SSH into the instance:

```bash
chmod 400 my-key.pem
ssh -i my-key.pem ec2-user@<public-IPv4-address>
```

Create the app's `.env` file with the database settings. The app reads this file each time it starts.

```bash
cd /opt/car-rental
cat > .env <<'EOF'
NODE_ENV=production
PGHOST=netdev-drive.abc123xyz.us-east-1.rds.amazonaws.com
PGDATABASE=drive
PGUSER=drive
PGPASSWORD=your-password-here
EOF
chmod 600 .env          # only ec2-user can read the password
```

Test the connection, which also creates the tables:

```bash
npm run db:migrate
# ✔ Schema is up to date on netdev-drive.abc123xyz.us-east-1.rds.amazonaws.com:5432/drive
```

If this hangs and then fails with `ETIMEDOUT`, see [Troubleshooting](#troubleshooting). Then restart the app so it picks up the new settings:

```bash
pm2 restart car-rental
pm2 logs car-rental --lines 20      # look for "Bookings: PostgreSQL at netdev-drive…"
curl -s localhost/health
# {"status":"ok","storage":{"driver":"postgres","status":"ok"}, ...}
```

### B4. Verify in the browser

1. Open `http://<public-IP>/system`. **Storage** should show **PostgreSQL**, the RDS host, the server version and **Connection encrypted (SSL): Yes**.
2. Book a car, then find it under **My booking**.
3. Run `pm2 restart car-rental` or reboot the instance. The booking is still there, because it lives in RDS and not on the server.

### B5. Useful commands on the server

| Command | What it does |
|---|---|
| `pm2 status` | Is the app running? How many restarts? |
| `pm2 logs car-rental` | Follow the app's logs (Ctrl+C to stop) |
| `pm2 restart car-rental` | Restart after changing `.env` |
| `sudo nginx -t && sudo systemctl reload nginx` | Check and reload the Nginx config |
| `cd /opt/car-rental && git pull && npm ci --omit=dev && pm2 restart car-rental` | Deploy a new version |

### Going further with Option 1

- **More CPU cores:** with PostgreSQL, PM2 can run one process per core. In `ecosystem.config.cjs` set `instances: 'max'` and `exec_mode: 'cluster'`.
- **High availability:** create a Launch Template with the same user data, plus the database settings in an `.env` written by that script or, better, read from SSM Parameter Store. Then put an Auto Scaling group behind an Application Load Balancer, with health check path `/health`. Refresh `/system` to watch the instance ID change, while bookings stay the same on every server.
- **HTTPS:** a domain in Route 53, then `sudo dnf install -y certbot python3-certbot-nginx && sudo certbot --nginx -d your-domain.com`.

---

## Option 2: Elastic Beanstalk + RDS

Elastic Beanstalk takes your code as a zip file and creates the servers, a load balancer, auto scaling, Nginx and Node.js for you. The app is already prepared for it:

- [`Procfile`](../Procfile) tells Beanstalk how to start the app: `web: node src/server.js`.
- Beanstalk sets `PORT=8080`, and the app listens on whatever `PORT` says.
- Beanstalk installs the dependencies from `package.json` and `package-lock.json`. Don't upload `node_modules`.

```
Browser ──▶ Load balancer ──▶ Nginx ──:8080──▶ Node app ──:5432──▶ RDS PostgreSQL
                             └── EC2 instances (managed by Beanstalk) ──┘
```

> ⚠️ **Create the database separately** (Part A), not with the *Database* section inside the Beanstalk environment. A database created inside the environment is **deleted when the environment is terminated**, along with every booking.

### C1. Prepare the IAM roles (once per account)

Beanstalk needs two roles:

- a **service role**, which the console can create for you during C3, and
- an **EC2 instance profile** for its servers. If the console has none to pick, create it in **IAM → Roles → Create role**: trusted entity **AWS service → EC2**, attach the policies **`AWSElasticBeanstalkWebTier`**, **`AWSElasticBeanstalkWorkerTier`** and **`AWSElasticBeanstalkMulticontainerDocker`**, and name it **`aws-elasticbeanstalk-ec2-role`**.

### C2. Build the source bundle

From your copy of the repo, make a zip of the committed files. `git archive` leaves out `node_modules`, `.env` and anything else that isn't committed:

```bash
git archive --format=zip -o netdev-drive-v1.zip HEAD
```

> If you zip the folder by hand, zip the **contents** of the project folder, not the folder itself. `package.json` and `Procfile` must be at the top level of the zip.

### C3. Create the environment (console)

**Elastic Beanstalk → Create application**, then go through the wizard:

**Step 1: Configure environment**

| Setting | Value |
|---|---|
| Environment tier | Web server environment |
| Application name | `netdev-drive` |
| Environment name | `netdev-drive-env` |
| Platform | **Node.js**, branch **Node.js 22 running on 64bit Amazon Linux 2023** |
| Application code | **Upload your code** → `netdev-drive-v1.zip`, version label `v1` |
| Presets | **Single instance** for a first lab, or **High availability** for a load balancer with several servers |

**Step 2: Configure service access.** Service role: *Create and use new service role*. Key pair: optional, needed only if you want to SSH into the servers. EC2 instance profile: `aws-elasticbeanstalk-ec2-role`.

**Step 3: Networking, database, and tags.** Choose the **same VPC** as the database. Select subnets for the instances (and for the load balancer if you use High availability). **Leave *Enable database* off.**

**Step 4: Configure instance traffic and scaling.** Under **EC2 security groups**, tick **`netdev-drive-app`**. This is how the database's firewall knows these servers are allowed in. With High availability, set the instance count, for example min 2 and max 4.

**Step 5: Updates, monitoring, and logging.**

- **Health reporting:** Enhanced.
- **Environment properties:** add the variables in the table below.
- **Health check:** with a load balancer, set the default process's health check path to **`/health`**. You can also do this after creation under *Configuration → Instance traffic and scaling → Processes*.

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PGHOST` | your RDS endpoint |
| `PGDATABASE` | `drive` |
| `PGUSER` | `drive` |
| `PGPASSWORD` | your password |
| `TRUST_PROXY` | `2` with a load balancer, `1` for Single instance |

> **Why `TRUST_PROXY=2`?** With a load balancer, each request passes through two proxies: the load balancer, then Nginx. Telling the app to trust 2 hops makes `/system` and the logs show the visitor's real IP instead of the load balancer's.

Click **Submit**. Creating the environment takes about 5 to 10 minutes.

### C3 (alternative): with the EB CLI

```bash
cd netdev-drive
eb init netdev-drive --platform "Node.js 22 running on 64bit Amazon Linux 2023" --region us-east-1
eb create netdev-drive-env --elb-type application --instance_profile aws-elasticbeanstalk-ec2-role
eb setenv NODE_ENV=production TRUST_PROXY=2 \
  PGHOST=netdev-drive.abc123xyz.us-east-1.rds.amazonaws.com \
  PGDATABASE=drive PGUSER=drive PGPASSWORD='your-password-here'
```

Then, in the console, add the **`netdev-drive-app`** security group to the instances (*Configuration → Instance traffic and scaling → EC2 security groups*) and set the health check path to **`/health`**. `eb create` doesn't ask for either.

> `eb deploy` uploads the **last commit**, not uncommitted changes. Commit first.

### C4. Verify

1. Click the environment's **Domain** link (or run `eb open`). You should see NetDev Drive.
2. Open `/system`. **Storage** shows **PostgreSQL** and **Connection encrypted (SSL): Yes**.
3. Make a booking. With High availability, refresh `/system` a few times: the instance ID changes between servers, but **My booking** finds your booking on every one of them. This is what the database is for.
4. Environment **Health** should be **Ok** (green).

If health turns **Degraded** or **Severe**, open **Logs → Request logs → Last 100 lines** and look in `web.stdout.log` for lines from the app such as `Waiting for PostgreSQL`.

### C5. Deploy a new version

1. Change something visible. For example, set the environment property `APP_VERSION=1.1.0` (shown in the footer), or edit some code and commit.
2. Deploy it: run `eb deploy`, or make a new zip with `git archive` and use **Upload and deploy** in the console.
3. With High availability, look at *Configuration → Rolling updates and deployments*. Try **Rolling** or **Immutable**, refresh the page during the deploy, and watch the footer version change server by server.

### Going further with Option 2

- **Keep the password out of environment properties:** store it in AWS Secrets Manager or SSM Parameter Store and have Beanstalk inject it. Beanstalk supports secrets as environment variables; the instance profile then needs permission to read the secret.
- **Settings as code:** move the console settings into `.ebextensions/*.config` files in the repo, so every new environment is configured the same way. For example:

  ```yaml
  # .ebextensions/healthcheck.config
  option_settings:
    aws:elasticbeanstalk:environment:process:default:
      HealthCheckPath: /health
  ```

- **HTTPS:** request a certificate in ACM and add an HTTPS (443) listener to the environment's load balancer.

---

## Troubleshooting

The app prints a clear message when it can't reach the database. On EC2 look at `pm2 logs car-rental`; on Beanstalk download the logs and look in `web.stdout.log`.

| What you see | Likely cause and fix |
|---|---|
| `Waiting for PostgreSQL (attempt n/6) … ETIMEDOUT`, then the app exits | The database firewall is blocking the app. Check that `netdev-drive-db` allows 5432 **from the `netdev-drive-app` security group**, that the servers really have `netdev-drive-app` attached, and that everything is in the **same VPC** |
| `ENOTFOUND` | Typo in `PGHOST`. Copy the endpoint again from the RDS console |
| `password authentication failed for user "drive"` | Wrong password or user name. You can reset the password in RDS → *Modify* |
| `database "drive" does not exist` | *Initial database name* was not set in A2. Use `PGDATABASE=postgres` |
| `no pg_hba.conf entry … no encryption` | Encryption was turned off with `DATABASE_SSL=off`. Remove that setting |
| `/health` returns `503` and `"status":"degraded"` | The app is running but has lost the database. It reconnects by itself when the database is reachable again |
| EC2: the site doesn't load at all | Port 80 not open in `netdev-drive-app`, or the boot script failed: check `/var/log/cloud-init-output.log` |
| EC2: `502 Bad Gateway` from Nginx | The app isn't running. Check `pm2 status` and `pm2 logs car-rental` |
| Beanstalk: deploy fails with `npm` errors | The zip contains `node_modules`, or `package.json` isn't at the top level of the zip |

Quick connectivity test from an app server (EC2 option), before touching the app:

```bash
timeout 5 bash -c '</dev/tcp/<rds-endpoint>/5432' && echo "port 5432 reachable" || echo "blocked"
```

---

## Clean up

Delete things in this order so nothing keeps costing money:

**Option 1:**
1. EC2 → terminate `netdev-drive-web` (and release any Elastic IP you allocated).

**Option 2:**
1. Elastic Beanstalk → `netdev-drive-env` → **Actions → Terminate environment**, then delete the `netdev-drive` application. This removes the load balancer and instances.

**Both:**
1. RDS → `netdev-drive` → **Actions → Delete**. For a lab you can untick *Create final snapshot*.
2. Once the database and servers are gone, delete the `netdev-drive-db` and `netdev-drive-app` security groups.
