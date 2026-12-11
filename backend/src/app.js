'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const logger = require('./config/logger');
const { getRedis } = require('./config/redis');
const { requestContext, timeout } = require('./middlewares/requestContext');
const { mongoSanitize } = require('./middlewares/sanitize');
const { apiLimiter } = require('./middlewares/rateLimiters');
const { notFound, errorHandler } = require('./middlewares/errorHandler');
const openapi = require('./docs/openapi');
const routes = require('./routes');
const seo = require('./services/seoService');
const { UPLOAD_ROOT } = require('./integrations/storage');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContext);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id, autoLogging: { ignore: (req) => req.url.startsWith('/health') }, customProps: (req) => ({ userId: req.user?.id }) }));
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // product images are consumed by the web & mobile apps
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'https:'] } },
  }));
  app.use(cors({
    origin(origin, cb) {
      // Mobile apps and server-to-server calls send no Origin header.
      if (!origin || env.corsOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Guest-Id', 'X-Requested-With', 'Idempotency-Key', 'X-Order-Token', 'X-Client', 'X-Session-Id', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  }));
  app.use(compression({ filter: (req, res) => (req.path.endsWith('/stream') ? false : compression.filter(req, res)) }));
  app.use(cookieParser());

  // Webhooks need the exact raw bytes for signature verification.
  app.use('/api/v1/payments/webhook', express.raw({ type: '*/*', limit: '1mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(mongoSanitize);

  app.use('/uploads', express.static(UPLOAD_ROOT, {
    maxAge: '30d',
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (!/\.(jpg|jpeg|png|webp|gif)$/i.test(filePath)) res.setHeader('Content-Disposition', 'attachment');
    },
  }));
  app.use('/static', express.static(path.resolve(__dirname, '../public'), { maxAge: '7d' }));

  // ---- health ----
  app.get('/health', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));
  app.get('/health/ready', async (_req, res) => {
    const db = mongoose.connection.readyState === 1;
    let redis = 'not_configured';
    const client = getRedis();
    if (client) redis = await client.ping().then(() => 'ok').catch(() => 'down');
    const ok = db && redis !== 'down';
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', mongodb: db ? 'ok' : 'down', redis });
  });

  // ---- SEO helpers for the client-rendered storefront ----
  app.get('/sitemap.xml', async (_req, res, next) => { try { res.type('application/xml').send(await seo.sitemap()); } catch (e) { next(e); } });
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send(seo.robots()));

  // ---- API ----
  const spec = openapi.build(env.PUBLIC_API_URL);
  app.get('/api/docs.json', (_req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'ShopSphere AI API' }));
  app.use('/api/v1', apiLimiter, timeout(env.isTest ? 60000 : 30000), routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
