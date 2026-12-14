import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config } from './config.js';
import { pinoHttp } from 'pino-http';
import { logger } from './logger.js';
import { apiNotFound, errorHandler } from './http/errors.js';
import { authRouter } from './auth/routes.js';
import { healthRouter } from './health/routes.js';
import { incidentsRouter } from './incidents/routes.js';
import { metaRouter } from './meta/routes.js';
import { webhooksRouter } from './webhooks/routes.js';
import { attachmentsRouter } from './incidents/attachments.js';
import { notificationsRouter } from './notifications/routes.js';
import { metricsRouter } from './metrics/routes.js';

/** Builds the Express app. Kept separate from index.ts so tests can use it without a real port. */
export function createApp(options: { webDist?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  // Only ask browsers to force https when the app is really served over https. Otherwise opening it
  // as http://<computer-ip>:8080 would make the browser fetch scripts over https and the page would break.
  const servedOverHttps = config.APP_URL.startsWith('https://');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          upgradeInsecureRequests: servedOverHttps ? [] : null,
        },
      },
      strictTransportSecurity: servedOverHttps,
    }),
  );
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string) || randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/meta', metaRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/webhooks', webhooksRouter);
  app.use('/api/attachments', attachmentsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/metrics', metricsRouter);
  app.use('/api', apiNotFound);

  // In production the server also serves the built React app.
  if (options.webDist && existsSync(options.webDist)) {
    app.use(express.static(options.webDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
      res.sendFile(path.join(options.webDist!, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
