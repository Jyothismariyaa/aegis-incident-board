import { Router } from 'express';
import { prisma } from '../db.js';

const startedAt = new Date();

/** Public health check used by Docker and the status page. 200 = healthy, 503 = database down. */
export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'unreachable';
  }
  const healthy = database === 'ok';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    database,
    version: process.env.npm_package_version ?? 'unknown',
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
});
