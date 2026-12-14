import pino from 'pino';
import { config, isProduction } from './config.js';

/** Structured JSON logs in production; readable coloured logs in development. */
export const logger = pino({
  level: config.LOG_LEVEL,
  transport:
    isProduction || config.NODE_ENV === 'test'
      ? undefined
      : { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } },
});
