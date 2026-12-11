// Gestion des parties en cours sur cette instance et routage entre instances (ENF-17).
// - La partie est hébergée par l'instance du chef de groupe (état en mémoire) ;
// - les joueurs connectés à une autre instance lui envoient leurs intentions via pub/sub Redis ;
// - l'état est diffusé à la salle Socket.IO game:{id}, partagée entre instances par l'adaptateur Redis.
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { GameSimulation } from '../game/simulation.js';
import { publicRoom } from '../game/dungeon.js';
import { randomSeed } from '../game/rng.js';
import { countItem } from '../game/loot.js';
import { GameError } from '../game/errors.js';
import { characterRanks } from '../game/skills.js';
import { ensureCharacters } from '../game/player.js';
import { EQUIP_TYPES } from '../game/mods.js';
import { unlockedTier } from '../game/progression.js';
import { K } from '../redis/keys.js';
import { metrics } from '../util/metrics.js';

export class GameManager {
  constructor({ io, redis, subscriber, repo, parties, registry, leaderboard, saveService, balanceService, data, logger, instanceId }) {
    Object.assign(this, { io, redis, subscriber, repo, parties, registry, leaderboard, saveService, balanceService, data, logger, instanceId });
    this.games = new Map();
    this.period = 1000 / data.rules.simulation.tickRate;
  }

  async start() {
    await this.subscriber.subscribe(K.instanceChannel(this.instanceId));
    this.subscriber.on('message', (channel, raw) => {
      if (channel !== K.instanceChannel(this.instanceId)) return;
      try {
        this.#onRemote(JSON.parse(raw));
      } catch (err) {
        this.logger.warn({ err: err.message }, 'Message inter-instance invalide');
      }
    });
    this.heartbeat = setInterval(() => {
      for (const g of this.games.values()) this.registry.heartbeat(g.gameId, this.instanceId).catch(() => {});
    }, 10_000);
    this.heartbeat.unref?.();
  }

  stop() {
    clearInterval(this.heartbeat);
    for (const g of this.games.values()) clearTimeout(g.timer);
  }

  // ------------------------------------------------------------ lancement (UC-03)

  async launch(code, leaderId) {
    const party = await this.parties.get(code);
    if (!party) throw new GameError('PARTY_NOT_FOUND', 'Groupe introuvable', 404);
    if (party.leaderId !== leaderId) throw new GameError('NOT_LEADER', 'Seul le chef de groupe peut lancer la partie', 403);
    if (party.status !== 'lobby') throw new GameError('PARTY_IN_GAME', 'Partie déjà lancée', 409);
    if (!party.members.every((m) => m.ready)) throw new GameError('NOT_READY', 'Tous les joueurs doivent être prêts', 409);

    const players = [];
    let tier = party.tier ?? 1;
    for (const m of party.members) {
      if (await this.registry.getPlayerGame(m.playerId)) throw new GameError('PLAYER_IN_GAME', `${m.pseudo} est déjà en partie`, 409);
      const doc = ensureCharacters(await this.repo.getPlayer(m.playerId), this.data);
      if (!doc || doc.suspended) throw new GameError('PLAYER_UNAVAILABLE', `${m.pseudo} n'est pas disponible`, 409);
      const ch = doc.characters[m.cls];
      tier = Math.min(tier, unlockedTier(doc, this.data.rules)); // palier limité par le membre le moins avancé
      // sac : équipements de la classe déjà dans l'inventaire (le butin de la partie s'y ajoute)
      const bag = this.#bagOf(doc, m.cls);
      players.push({
        playerId: doc._id,
        pseudo: doc.pseudo,
        cls: m.cls,
        xp: ch.xp,
        equipment: ch.equipment,
        skillRanks: characterRanks(ch),
        paths: ch.paths ?? [null, null],
        mastery: ch.mastery ?? {},
        enchant: ch.enchant ?? {},
        don: ch.don ?? null,
        backpackLevel: doc.backpackLevel ?? 0,
        skin: ch.skin,
        bag,
        consumables: {
          'potion-soin': countItem(doc.inventory, 'potion-soin'),
          'elixir-force': countItem(doc.inventory, 'elixir-force'),
        },
      });
    }

    const gameId = randomUUID();
    const seed = randomSeed();
    const sim = new GameSimulation({ gameId, seed, players, data: this.data, balance: this.balanceService.get(), difficulty: party.difficulty, tier });
    const room = `game:${gameId}`;
    const g = { gameId, code, sim, room, playerIds: players.map((p) => p.playerId), startedAt: new Date(), saveChains: new Map(), timer: null };
    this.games.set(gameId, g);
    metrics.gauges.localGames = this.games.size;
    metrics.inc('gamesStarted');

    await this.registry.register(gameId, this.instanceId, g.playerIds, code);
    await this.parties.setStatus(code, 'ingame', gameId);
    await this.io.in(`party:${code}`).socketsJoin(room);
    // envoyé à la salle du groupe : l'ajout à game:{id} via l'adaptateur Redis est asynchrone
    this.io.to(`party:${code}`).emit('game:start', {
      gameId,
      seed,
      host: this.instanceId,
      players: sim.players.map((p) => ({ playerId: p.playerId, pseudo: p.pseudo, cls: p.cls, level: p.level, skin: p.skin })),
      roomIndex: 0,
      floor: sim.floor,
      floors: sim.floors,
      room: publicRoom(sim.room),
      difficulty: sim.difficulty,
      tier: sim.tier,
      total: sim.roomsTotal + 1,
      rank: sim.room.rank,
      path: [...sim.path],
    });
    this.logger.info({ gameId, seed, code, players: g.playerIds.length }, 'Partie lancée');
    this.#schedule(g);
    return { gameId, seed };
  }

  /** Équipements de la classe présents dans l'inventaire (le « sac » utilisable en partie). */
  #bagOf(doc, cls) {
    const bag = [];
    for (const s of doc.inventory) {
      const it = this.data.itemsById.get(s.itemId);
      // tout équipement se porte (hors de sa classe, avec une efficacité réduite)
      if (it && EQUIP_TYPES.includes(it.type)) for (let i = 0; i < s.qty; i++) bag.push(s.itemId);
      // (les objets de niveau trop élevé sont filtrés par la simulation)
    }
    return bag;
  }

  /** Après un achat, une vente ou une fusion faits en partie : sac et potions remis à jour dans la simulation. */
  async syncInventory(playerId) {
    const g = [...this.games.values()].find((x) => x.playerIds.includes(playerId));
    if (g) return this.#localSync(g, playerId);
    // partie hébergée par une autre instance : on lui transmet la demande
    const ref = await this.registry.getPlayerGame(playerId);
    if (ref && ref.host !== this.instanceId) await this.#publish(ref.host, { t: 'sync', gameId: ref.gameId, playerId });
  }

  async #localSync(g, playerId) {
    if (g.sim.ended) return;
    await g.saveChains.get(playerId); // les gains de salle en cours d'écriture d'abord
    const doc = await this.repo.getPlayer(playerId);
    const p = g.sim.byId.get(playerId);
    if (!doc || !p) return;
    g.sim.syncInventory(playerId, {
      consumables: { 'potion-soin': countItem(doc.inventory, 'potion-soin'), 'elixir-force': countItem(doc.inventory, 'elixir-force') },
      bag: this.#bagOf(doc, p.cls),
    });
  }

  #schedule(g) {
    let next = performance.now();
    const run = () => {
      if (!this.games.has(g.gameId)) return;
      this.#tick(g);
      next += this.period;
      const now = performance.now();
      if (now - next > 500) next = now; // rattrapage limité après une pause du processus
      g.timer = setTimeout(run, Math.max(0, next - now));
    };
    g.timer = setTimeout(run, 0);
  }

  #tick(g) {
    const t0 = performance.now();
    let events;
    try {
      events = g.sim.step();
    } catch (err) {
      this.logger.error({ err: err.stack, gameId: g.gameId }, 'Erreur de simulation : partie interrompue');
      events = [];
      g.sim.ended = true;
      this.#finish(g, null).catch(() => {});
      return;
    }
    const snap = g.sim.snapshot();
    metrics.tickMs.push(performance.now() - t0);
    for (const ev of events) this.#handleEvent(g, ev);
    if (this.games.has(g.gameId)) this.io.to(g.room).volatile.emit('game:state', snap);
  }

  #save(g, playerId, rewards) {
    const prev = g.saveChains.get(playerId) ?? Promise.resolve();
    const p = prev.then(() => this.saveService.save(playerId, rewards)).catch((err) => {
      this.logger.error({ err: err.message, playerId }, 'Échec de sauvegarde');
    });
    g.saveChains.set(playerId, p);
    return p;
  }

  #handleEvent(g, ev) {
    switch (ev.type) {
      case 'roomStarted':
        this.io.to(g.room).emit('game:room', { roomIndex: ev.roomIndex, floor: ev.floor, floors: ev.floors, room: ev.room, rank: ev.rank, path: ev.path, total: ev.total, tier: ev.tier, event: ev.event });
        this.parties.touch(g.code).catch(() => {});
        break;
      case 'roomCleared': {
        const loot = {};
        for (const [pid, r] of Object.entries(ev.rewards)) {
          this.#save(g, pid, r);
          loot[pid] = { xp: r.xp, gold: r.gold, loot: r.loot, materials: r.materials ?? [] };
        }
        this.io.to(g.room).emit('game:event', { type: 'roomCleared', roomIndex: ev.roomIndex, floor: ev.floor, floors: ev.floors, stairs: ev.stairs, isBoss: ev.isBoss, rank: ev.rank, rewards: loot });
        break;
      }
      case 'playerEquipped':
        this.#save(g, ev.playerId, ev.save);
        break;
      case 'lootDropped':
        // objet abandonné : retiré de l'inventaire sauvegardé s'il y était déjà
        if (ev.save) this.#save(g, ev.playerId, ev.save);
        this.io.to(`player:${ev.playerId}`).emit('game:event', { type: 'lootDropped', itemId: ev.itemId });
        break;
      case 'packFull':
        this.io.to(`player:${ev.playerId}`).emit('game:event', ev);
        break;
      case 'loadout':
        // n'intéresse que le joueur concerné
        this.io.to(`player:${ev.playerId}`).emit('game:event', ev);
        break;
      case 'playerRemoved':
        this.#save(g, ev.playerId, ev.save);
        this.registry.clearPlayer(ev.playerId).catch(() => {});
        this.io.in(`player:${ev.playerId}`).socketsLeave(g.room);
        this.io.to(g.room).emit('game:event', { type: 'playerRemoved', playerId: ev.playerId, reason: ev.reason });
        this.io.to(`player:${ev.playerId}`).emit('game:removed', { reason: ev.reason });
        break;
      case 'gameEnded':
        this.#finish(g, ev.result).catch((err) => this.logger.error({ err: err.stack }, 'Erreur en fin de partie'));
        break;
      default:
        this.io.to(g.room).emit('game:event', ev);
    }
  }

  // ------------------------------------------------------------ fin de partie (UC-09)

  async #finish(g, result) {
    clearTimeout(g.timer);
    this.games.delete(g.gameId);
    metrics.gauges.localGames = this.games.size;
    metrics.inc('gamesEnded');
    const endedAt = new Date();

    if (result) {
      const publicResult = { ...result, players: result.players.map(({ finalSave, ...rest }) => rest) };
      this.io.to(g.room).emit('game:end', publicResult);
      await Promise.all(result.players.map((p) => this.#save(g, p.playerId, p.finalSave)));
      for (const p of result.players) {
        if (p.removed && p.score === 0) continue;
        await this.leaderboard.submit(p.playerId, p.pseudo, p.score, endedAt).catch((err) => {
          this.logger.warn({ err: err.message }, 'Classement indisponible : il sera reconstruit depuis MongoDB');
        });
      }
      const summary = {
        _id: g.gameId,
        seed: result.seed,
        party: g.code,
        startedAt: g.startedAt,
        endedAt,
        durationSeconds: result.durationSeconds,
        success: result.success,
        reason: result.reason,
        roomsCleared: result.roomsCleared,
        bossKilled: result.bossKilled,
        players: result.players.map((p) => ({ playerId: p.playerId, pseudo: p.pseudo, cls: p.cls, score: p.score, kills: p.kills, xp: p.xp, gold: p.gold, loot: p.loot })),
      };
      const record = { _id: g.gameId, createdAt: endedAt, ...g.sim.record(), result: summary };
      try {
        await this.repo.insertGame(summary);
        await this.repo.insertGameRecord(record);
      } catch (err) {
        this.logger.error({ err: err.message, gameId: g.gameId }, 'Enregistrement de la partie impossible');
      }
      this.logger.info({ gameId: g.gameId, success: result.success, durationSeconds: result.durationSeconds }, 'Partie terminée');
    }

    await this.registry.clearGame(g.gameId, g.playerIds).catch(() => {});
    await this.parties.setStatus(g.code, 'lobby', '').catch(() => {});
    await this.parties.resetReady(g.code).catch(() => {});
    this.io.in(g.room).socketsLeave(g.room);
    const party = await this.parties.get(g.code).catch(() => null);
    if (party) this.io.to(`party:${g.code}`).emit('party:update', party);
  }

  // ------------------------------------------------------------ routage des intentions

  #publish(host, msg) {
    return this.redis.publish(K.instanceChannel(host), JSON.stringify(msg));
  }

  #onRemote(msg) {
    const g = this.games.get(msg.gameId);
    if (!g) return;
    if (msg.t === 'input') g.sim.queueInput(msg.playerId, msg.input);
    else if (msg.t === 'disconnect') this.#localDisconnect(g, msg.playerId);
    else if (msg.t === 'reconnect') this.#localReconnect(g, msg.playerId);
    else if (msg.t === 'leave') g.sim.removePlayer(msg.playerId, 'left');
    else if (msg.t === 'sync') this.#localSync(g, msg.playerId).catch(() => {});
  }

  input(playerId, ref, input) {
    const g = this.games.get(ref.gameId);
    if (g) return g.sim.queueInput(playerId, input);
    if (ref.host !== this.instanceId) this.#publish(ref.host, { t: 'input', gameId: ref.gameId, playerId, input }).catch(() => {});
    return true;
  }

  async disconnect(playerId, ref) {
    await this.registry.markReconnectWindow(playerId, ref, this.data.rules.coop.reconnectWindowSeconds);
    const g = this.games.get(ref.gameId);
    if (g) this.#localDisconnect(g, playerId);
    else await this.#publish(ref.host, { t: 'disconnect', gameId: ref.gameId, playerId });
  }

  async reconnect(playerId, ref) {
    await this.redis.del(K.reconnect(playerId));
    const g = this.games.get(ref.gameId);
    if (g) this.#localReconnect(g, playerId);
    else await this.#publish(ref.host, { t: 'reconnect', gameId: ref.gameId, playerId });
  }

  async leave(playerId, ref) {
    const g = this.games.get(ref.gameId);
    if (g) g.sim.removePlayer(playerId, 'left');
    else await this.#publish(ref.host, { t: 'leave', gameId: ref.gameId, playerId });
  }

  #localDisconnect(g, playerId) {
    g.sim.setConnected(playerId, false);
  }

  async #localReconnect(g, playerId) {
    g.sim.setConnected(playerId, true);
    await this.io.in(`player:${playerId}`).socketsJoin([g.room, `party:${g.code}`]);
    this.io.to(`player:${playerId}`).emit('game:resume', {
      gameId: g.gameId,
      seed: g.sim.seed,
      host: this.instanceId,
      players: g.sim.players.map((p) => ({ playerId: p.playerId, pseudo: p.pseudo, cls: p.cls, level: p.level, skin: p.skin })),
      roomIndex: g.sim.roomIndex,
      room: publicRoom(g.sim.room),
      difficulty: g.sim.difficulty,
      tier: g.sim.tier,
      total: g.sim.roomsTotal + 1,
      rank: g.sim.room.rank,
      path: [...g.sim.path],
      loadout: g.sim.loadout(playerId),
    });
  }

  stats() {
    return { localGames: this.games.size, players: [...this.games.values()].reduce((s, g) => s + g.sim.activePlayers().length, 0) };
  }
}
