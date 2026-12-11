// API REST (Express) : comptes, profil, inventaire, marchand, classements, administration, supervision.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameError } from '../game/errors.js';
import { publicGameData } from '../game/gameData.js';
import { parse, schemas } from '../services/validation.js';
import { metrics, cpuPercent } from '../util/metrics.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

export function createApp(deps) {
  const { auth, players, leaderboard, repo, redis, sessions, balance, io, data, logger, config, saveService, gameManager } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  const requireAuth = wrap(async (req, _res, next) => {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new GameError('NO_TOKEN', 'Authentification requise', 401);
    req.user = await auth.authenticate(token); // session vérifiée dans Redis à chaque requête
    next();
  });

  const requireAdmin = (req, _res, next) => {
    if (req.user?.role !== 'admin') return next(new GameError('FORBIDDEN', 'Réservé aux administrateurs', 403));
    next();
  };

  // ---------- public
  app.get('/health', wrap(async (_req, res) => {
    const out = { instance: config.instanceId, version: config.version, mongo: 'ok', redis: 'ok' };
    try { await repo.ping(); } catch { out.mongo = 'down'; }
    try { await redis.ping(); } catch { out.redis = 'down'; }
    res.status(out.mongo === 'ok' && out.redis === 'ok' ? 200 : 503).json(out);
  }));

  app.get('/metrics', wrap(async (_req, res) => {
    let online = null;
    try { online = await sessions.countOnline(); } catch { /* Redis indisponible */ }
    res.json({
      instance: config.instanceId,
      uptimeSeconds: Math.round(process.uptime()),
      cpuPercent: cpuPercent(),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      onlinePlayers: online,
      localSockets: metrics.gauges.localSockets,
      games: gameManager.stats(),
      tickMs: metrics.tickMs.stats(),
      pendingSaves: await saveService.pendingCount(),
      counters: metrics.counters,
    });
  }));

  app.get('/api/data', (_req, res) => res.json(publicGameData(data)));

  // ---------- comptes (UC-01, UC-12, UC-13)
  app.post('/api/auth/register', wrap(async (req, res) => {
    res.status(201).json(await auth.register(parse(schemas.register, req.body)));
  }));

  app.post('/api/auth/login', wrap(async (req, res) => {
    res.json(await auth.login(parse(schemas.login, req.body)));
  }));

  app.post('/api/auth/logout', requireAuth, wrap(async (req, res) => {
    await auth.logout(req.user);
    io.in(`player:${req.user.playerId}`).disconnectSockets(true);
    res.json({ ok: true });
  }));

  app.get('/api/me', requireAuth, wrap(async (req, res) => {
    res.json(await players.profile(req.user.playerId));
  }));

  app.delete('/api/me', requireAuth, wrap(async (req, res) => {
    await auth.deleteAccount(req.user, parse(schemas.deleteAccount, req.body));
    io.in(`player:${req.user.playerId}`).disconnectSockets(true);
    res.json({ ok: true });
  }));

  // ---------- inventaire (UC-06)
  app.post('/api/inventory/equip', requireAuth, wrap(async (req, res) => {
    res.json(await players.equip(req.user.playerId, parse(schemas.equip, req.body)));
  }));
  app.post('/api/inventory/unequip', requireAuth, wrap(async (req, res) => {
    res.json(await players.unequip(req.user.playerId, parse(schemas.unequip, req.body)));
  }));
  app.post('/api/inventory/discard', requireAuth, wrap(async (req, res) => {
    res.json(await players.discard(req.user.playerId, parse(schemas.discard, req.body)));
  }));

  // ---------- sorts et apparence
  app.post('/api/character/skill', requireAuth, wrap(async (req, res) => {
    res.json(await players.upgradeSkill(req.user.playerId, parse(schemas.skillUpgrade, req.body)));
  }));
  app.post('/api/character/skills/reset', requireAuth, wrap(async (req, res) => {
    res.json(await players.resetSkills(req.user.playerId, parse(schemas.skillReset, req.body)));
  }));
  app.post('/api/character/path', requireAuth, wrap(async (req, res) => {
    res.json(await players.choosePath(req.user.playerId, parse(schemas.path, req.body)));
  }));
  app.post('/api/character/enchant', requireAuth, wrap(async (req, res) => {
    res.json(await players.enchant(req.user.playerId, parse(schemas.enchant, req.body)));
  }));
  app.post('/api/character/mastery', requireAuth, wrap(async (req, res) => {
    res.json(await players.upgradeMastery(req.user.playerId, parse(schemas.mastery, req.body)));
  }));
  app.post('/api/character/mastery/reset', requireAuth, wrap(async (req, res) => {
    res.json(await players.resetMastery(req.user.playerId, parse(schemas.masteryReset, req.body)));
  }));
  app.post('/api/character/skin', requireAuth, wrap(async (req, res) => {
    res.json(await players.setSkin(req.user.playerId, parse(schemas.skin, req.body)));
  }));

  app.post('/api/character/don/reroll', requireAuth, wrap(async (req, res) => {
    res.json(await players.rerollDon(req.user.playerId, parse(schemas.donReroll, req.body)));
  }));
  app.post('/api/backpack/upgrade', requireAuth, wrap(async (req, res) => {
    parse(schemas.backpack, req.body);
    res.json(await players.upgradeBackpack(req.user.playerId));
  }));

  // ---------- forge
  app.post('/api/craft/fuse', requireAuth, wrap(async (req, res) => {
    res.json(await players.fuse(req.user.playerId, parse(schemas.fuse, req.body)));
  }));

  // ---------- marchand (UC-07)
  app.get('/api/merchant', requireAuth, (_req, res) => res.json({ stock: players.stock(), sellRatio: data.rules.economy.sellRatio }));
  app.post('/api/merchant/buy', requireAuth, wrap(async (req, res) => {
    res.json(await players.buy(req.user.playerId, parse(schemas.buy, req.body)));
  }));
  app.post('/api/merchant/sell', requireAuth, wrap(async (req, res) => {
    res.json(await players.sell(req.user.playerId, parse(schemas.sell, req.body)));
  }));

  // ---------- classements (EF-17)
  app.get('/api/leaderboard/:type', requireAuth, wrap(async (req, res) => {
    const type = parse(schemas.leaderboardType, req.params.type);
    res.json(await leaderboard.top(type, 10, req.user.playerId));
  }));

  // ---------- parties (vérification / rejeu, UC-14)
  app.get('/api/games/:id', requireAuth, wrap(async (req, res) => {
    const g = await repo.getGame(req.params.id);
    if (!g) throw new GameError('NOT_FOUND', 'Partie introuvable', 404);
    res.json(g);
  }));

  // ---------- administration (UC-10)
  app.get('/api/admin/players', requireAuth, requireAdmin, wrap(async (req, res) => {
    const { q } = parse(schemas.adminSearch, req.query);
    const list = await repo.searchPlayers(q, 20);
    res.json({ players: list.map((p) => ({ id: p._id, pseudo: p.pseudo, suspended: !!p.suspended, role: p.role, bestScore: p.bestScore ?? 0, createdAt: p.createdAt })) });
  }));

  app.post('/api/admin/players/:id/suspend', requireAuth, requireAdmin, wrap(async (req, res) => {
    const { suspended } = parse(schemas.adminSuspend, req.body);
    if (req.params.id === req.user.playerId) throw new GameError('SELF', 'Impossible de se suspendre soi-même', 400);
    const p = await repo.setSuspended(req.params.id, suspended);
    if (!p) throw new GameError('NOT_FOUND', 'Pseudo introuvable', 404);
    let revoked = 0;
    if (suspended) {
      revoked = await sessions.revokeAll(p._id);
      io.in(`player:${p._id}`).disconnectSockets(true); // toutes instances, via l'adaptateur Redis
    }
    logger.info({ admin: req.user.playerId, target: p._id, suspended }, 'Suspension modifiée');
    res.json({ id: p._id, pseudo: p.pseudo, suspended: p.suspended, sessionsRevoked: revoked });
  }));

  app.get('/api/admin/balance', requireAuth, requireAdmin, (_req, res) => {
    res.json({ params: balance.get(), defaults: data.balanceDefaults, reloadSeconds: config.balanceReloadSeconds });
  });

  app.put('/api/admin/balance', requireAuth, requireAdmin, wrap(async (req, res) => {
    const patch = parse(schemas.balance, req.body);
    const params = await balance.update(patch, req.user.playerId);
    logger.info({ admin: req.user.playerId, patch }, 'Équilibrage modifié');
    res.json({ params });
  }));

  app.post('/api/admin/leaderboards/rebuild', requireAuth, requireAdmin, wrap(async (_req, res) => {
    res.json(await leaderboard.rebuild(repo));
  }));

  // ---------- client
  app.use(express.static(PUBLIC_DIR, { maxAge: '1h' }));

  // ---------- erreurs
  app.use('/api', (_req, _res, next) => next(new GameError('NOT_FOUND', 'Route inconnue', 404)));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof GameError) return res.status(err.status).json({ code: err.code, error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ code: 'TOO_LARGE', error: 'Requête trop volumineuse' });
    if (err instanceof SyntaxError) return res.status(400).json({ code: 'BAD_JSON', error: 'JSON invalide' });
    logger.error({ err: err.stack, url: req.url }, 'Erreur serveur');
    res.status(500).json({ code: 'SERVER_ERROR', error: 'Erreur serveur' });
  });

  return app;
}
