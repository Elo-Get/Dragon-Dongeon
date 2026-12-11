// Configuration par variables d'environnement (voir .env.example).
import os from 'node:os';
import { randomBytes } from 'node:crypto';

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  version: env.APP_VERSION ?? 'dev', // commit déployé (deploy/vm/lib.sh)
  instanceId: env.INSTANCE_ID ?? `${os.hostname()}-${process.pid}`,
  storage: env.STORAGE ?? 'mongo', // 'mongo' | 'memory' (démo / tests sans MongoDB)
  mongoUrl: env.MONGO_URL ?? 'mongodb://localhost:27017/?replicaSet=rs0',
  mongoDb: env.MONGO_DB ?? 'embers',
  redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: env.JWT_SECRET ?? (env.NODE_ENV === 'production' ? null : randomBytes(32).toString('hex')),
  jwtTtl: env.JWT_TTL ?? '24h',
  bcryptRounds: Number(env.BCRYPT_ROUNDS ?? 10),
  logLevel: env.LOG_LEVEL ?? 'info',
  adminPseudo: env.ADMIN_PSEUDO ?? null,
  adminPassword: env.ADMIN_PASSWORD ?? null,
  balanceReloadSeconds: Number(env.BALANCE_RELOAD_SECONDS ?? 60),
  corsOrigin: env.CORS_ORIGIN ?? '*',
};

if (!config.jwtSecret) {
  throw new Error('JWT_SECRET doit être défini en production');
}
