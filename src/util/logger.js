// Journaux structurés (JSON) — ENF-14.
import pino from 'pino';
import { config } from '../config.js';

export const logger = pino({
  level: config.logLevel,
  base: { instance: config.instanceId },
  timestamp: pino.stdTimeFunctions.isoTime,
});
