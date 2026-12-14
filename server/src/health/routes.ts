import { Router } from 'express';
import { prisma } from '../db.js';
import { mailReachable } from '../notifications/service.js';
import { connectedSocketCount } from '../realtime/io.js';
import { sweeperStatus } from '../sla/sweeper.js';
import { readFileSync } from 'node:fs';

// The version from server/package.json, read once. Works with `npm run` and with plain `node`.
const APP_VERSION: string = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  } catch {
    try {
      return JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
    } catch {
      return 'unknown';
    }
  }
})();

const startedAt = new Date();

/**
 * Public health check used by Docker and the status page.
 * 200 = healthy, 503 = the database is down. Mail problems are reported but do not
 * make the app unhealthy, because incidents still work without email.
 */
export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'unreachable';
  }
  const mail = (await mailReachable()) ? 'ok' : 'unreachable';
  const lastRun = sweeperStatus.lastRunAt;
  // The sweeper is late if it has not finished a pass in three intervals.
  const sweeperLate = !lastRun || Date.now() - lastRun.getTime() > Math.max(3, sweeperStatus.intervalSeconds * 3) * 1000;
  const healthy = database === 'ok';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    database,
    mail,
    slaSweeper: {
      status: sweeperStatus.lastError ? 'failing' : sweeperLate ? 'starting' : 'ok',
      lastRunAt: lastRun?.toISOString() ?? null,
      intervalSeconds: sweeperStatus.intervalSeconds,
      lastError: sweeperStatus.lastError,
    },
    liveConnections: connectedSocketCount(),
    version: APP_VERSION,
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
});
