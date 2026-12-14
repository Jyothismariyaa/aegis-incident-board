import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { prisma } from './db.js';
import { logger } from './logger.js';
import { createApp } from './app.js';
import { closeRealtime, initRealtime } from './realtime/io.js';
import { startSweeper, stopSweeper } from './sla/sweeper.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// here is server/src in development and server/dist/src when compiled.
const webDist = process.env.WEB_DIST
  ?? [path.resolve(here, '../../web/dist'), path.resolve(here, '../../../web/dist')].find((p) => existsSync(p));

async function main() {
  await prisma.$connect();
  const app = createApp({ webDist });
  const server = createServer(app);
  initRealtime(server);

  server.listen(config.PORT, () => {
    logger.info(`Aegis is running on port ${config.PORT} (${config.APP_URL})`);
    startSweeper(config.SLA_SWEEP_SECONDS);
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    stopSweeper();
    await closeRealtime();
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Server failed to start. Is the database running? Check DATABASE_URL in .env.');
  process.exit(1);
});
