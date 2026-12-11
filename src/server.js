// Point d'entrée d'une instance serveur.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { config } from './config.js';
import { logger } from './util/logger.js';
import { getGameData } from './game/gameData.js';
import { createRepo } from './repo/index.js';
import { createRedis } from './redis/client.js';
import { SessionStore } from './redis/sessions.js';
import { RedisRateLimiter } from './redis/rateLimit.js';
import { PartyStore } from './redis/parties.js';
import { Leaderboard } from './redis/leaderboard.js';
import { GameRegistry } from './redis/gameRegistry.js';
import { AuthService } from './services/authService.js';
import { PlayerService } from './services/playerService.js';
import { SaveService } from './services/saveService.js';
import { BalanceService } from './services/balanceService.js';
import { GameManager } from './services/gameManager.js';
import { createApp } from './http/app.js';
import { setupSockets } from './sockets/index.js';

export async function startServer(overrides = {}) {
  const cfg = { ...config, ...overrides };
  const data = getGameData(); // données chargées au démarrage (section 13)
  const repo = overrides.repo ?? createRepo(cfg, logger);
  await repo.init();

  const redis = createRedis(cfg.redisUrl, logger, 'main');
  const pub = createRedis(cfg.redisUrl, logger, 'adapter-pub');
  const sub = createRedis(cfg.redisUrl, logger, 'adapter-sub');
  const events = createRedis(cfg.redisUrl, logger, 'events-sub');
  await redis.ping();

  const sessions = new SessionStore(redis, data.rules);
  const rateLimiter = new RedisRateLimiter(redis, data.rules);
  const parties = new PartyStore(redis, data.rules);
  const leaderboard = new Leaderboard(redis, data.rules);
  const registry = new GameRegistry(redis);
  const auth = new AuthService({ repo, sessions, leaderboard, data, config: cfg });
  const players = new PlayerService({ repo, registry, data });
  const saveService = new SaveService({ repo, redis, data, logger });
  const balance = new BalanceService({ repo, redis, subscriber: events, data, logger, reloadSeconds: cfg.balanceReloadSeconds });
  await balance.start();

  if (cfg.adminPseudo && cfg.adminPassword) {
    await auth.ensureAdmin(cfg.adminPseudo, cfg.adminPassword);
    logger.info({ pseudo: cfg.adminPseudo }, 'Compte administrateur prêt');
  }
  if (!(await leaderboard.exists())) {
    const r = await leaderboard.rebuild(repo);
    logger.info(r, 'Classements reconstruits depuis la base');
  }

  const server = http.createServer();
  const io = new Server(server, {
    cors: { origin: cfg.corsOrigin },
    pingInterval: 10_000,
    pingTimeout: 10_000,
    maxHttpBufferSize: 16 * 1024,
  });
  io.adapter(createAdapter(pub, sub));

  const gameManager = new GameManager({
    io, redis, subscriber: events, repo, parties, registry, leaderboard, saveService, balanceService: balance, data, logger, instanceId: cfg.instanceId,
  });
  await gameManager.start();
  players.onInventoryChange = (pid) => gameManager.syncInventory(pid);

  const app = createApp({ auth, players, leaderboard, repo, redis, sessions, balance, io, data, logger, config: cfg, saveService, gameManager });
  server.on('request', app);
  setupSockets({ io, auth, sessions, parties, rateLimiter, repo, gameManager, registry, data, logger, players, instanceId: cfg.instanceId });

  await new Promise((resolve) => server.listen(cfg.port, resolve));
  const port = server.address().port;
  logger.info({ port, storage: cfg.storage }, 'Serveur Dragon&Dongeon démarré');

  async function stop() {
    gameManager.stop();
    saveService.stop();
    balance.stop();
    io.close();
    await new Promise((r) => server.close(() => r()));
    await Promise.allSettled([redis.quit(), pub.quit(), sub.quit(), events.quit(), repo.close()]);
  }
  return { server, io, port, stop, repo, redis, services: { auth, players, leaderboard, sessions, parties, registry, gameManager, balance, saveService } };
}

// comparaison de chemins (et non d'URL) : fonctionne aussi avec des espaces ou des accents dans le chemin
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  startServer().then(({ stop }) => {
    const shutdown = async (sig) => {
      logger.info({ sig }, 'Arrêt en cours');
      await stop().catch(() => {});
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch((err) => {
    logger.fatal({ err: err.stack }, 'Démarrage impossible');
    process.exit(1);
  });
}
