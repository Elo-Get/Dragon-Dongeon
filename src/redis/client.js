import Redis from 'ioredis';

export function createRedis(url, logger, name = 'main') {
  const client = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true,
    retryStrategy: (times) => Math.min(times * 200, 2000),
    lazyConnect: false,
  });
  client.on('error', (err) => logger?.warn({ err: err.message, client: name }, 'Redis : erreur de connexion'));
  return client;
}
