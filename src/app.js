import path from 'node:path';
import os from 'node:os';
import express from 'express';
import config from './config.js';
import { formatMoney } from './lib/rentals.js';
import { formatDate } from './lib/dates.js';
import { locations } from './data/catalog.js';
import { isUnavailableError } from './store/errors.js';
import webRoutes from './routes/web.js';
import apiRoutes from './routes/api.js';

export function createApp(store) {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(config.rootDir, 'views'));
  // Behind Nginx or an AWS load balancer, trust X-Forwarded-* headers
  // so req.ip and req.protocol reflect the real client.
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  // Health check for ALB target groups, Elastic Beanstalk, ECS and Docker.
  // Registered first so it stays fast and is not logged.
  app.get('/health', async (req, res) => {
    const storage = await store.healthCheck();
    res.status(storage.ok ? 200 : 503).json({
      status: storage.ok ? 'ok' : 'degraded',
      storage: { driver: store.driver, status: storage.ok ? 'ok' : storage.error },
      version: config.appVersion,
      hostname: os.hostname(),
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  if (config.logRequests) {
    app.use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        console.log(`${new Date().toISOString()} ${req.ip} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
      });
      next();
    });
  }

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Served-By': os.hostname(),
    });
    next();
  });

  app.use(express.static(path.join(config.rootDir, 'public'), { maxAge: config.isProd ? '1d' : 0 }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use(express.json({ limit: '20kb' }));

  // Values available in every template.
  app.use((req, res, next) => {
    Object.assign(res.locals, {
      appName: config.appName,
      appVersion: config.appVersion,
      nodeEnv: config.nodeEnv,
      hostname: os.hostname(),
      currentPath: req.path,
      year: new Date().getFullYear(),
      locations,
      money: formatMoney,
      formatDate,
    });
    next();
  });

  app.use('/api', apiRoutes(store));
  app.use('/', webRoutes(store));

  app.use((req, res) => res.status(404).render('error', { title: 'Page not found', status: 404 }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const unavailable = isUnavailableError(err);
    const status = unavailable ? 503 : err.status || err.statusCode || 500;
    if (unavailable) {
      console.error(`Database unavailable: ${err.code || err.message}`);
      res.set('Retry-After', '10');
      if (req.originalUrl.startsWith('/api')) return res.status(503).json({ error: 'Service temporarily unavailable' });
      return res.status(503).render('error', { title: 'We’ll be right back', status: 503, detail: null });
    }
    console.error(err);
    if (req.originalUrl.startsWith('/api')) {
      return res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
    }
    res.status(status).render('error', {
      title: status === 500 ? 'Something went wrong' : err.message,
      status,
      detail: config.isProd ? null : err.stack,
    });
  });

  return app;
}
