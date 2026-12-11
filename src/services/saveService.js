// Sauvegarde automatique en fin de salle et de partie (EF-16).
// - verrouillage optimiste : relecture + nouvelle tentative en cas de conflit, puis alerte dans les journaux ;
// - résilience (ENF-18) : si MongoDB est indisponible, la sauvegarde est mise en file (Redis, sinon mémoire)
//   et rejouée plus tard ; le saveId rend l'application idempotente (aucun gain en double).
import { applyRewards, ensureCharacters } from '../game/player.js';
import { K } from '../redis/keys.js';
import { metrics } from '../util/metrics.js';

export class SaveService {
  constructor({ repo, redis, data, logger, retryMs = 5000 }) {
    Object.assign(this, { repo, redis, data, logger });
    this.memoryQueue = [];
    this.timer = setInterval(() => this.flushPending().catch(() => {}), retryMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  /** Applique des gains ; retourne { ok, queued, levelAfter }. */
  async save(playerId, rewards) {
    try {
      return await this.#apply(playerId, rewards);
    } catch (err) {
      this.logger.error({ err: err.message, playerId, saveId: rewards.saveId }, 'Sauvegarde impossible : mise en file d\'attente');
      metrics.inc('saveFailuresQueued');
      await this.#enqueue({ playerId, rewards });
      return { ok: false, queued: true };
    }
  }

  async #apply(playerId, rewards, attempts = 5) {
    for (let i = 0; i < attempts; i++) {
      const raw = await this.repo.getPlayer(playerId);
      if (!raw) return { ok: false, reason: 'deleted' };
      const doc = ensureCharacters(raw, this.data);
      const r = applyRewards(doc, rewards, this.data);
      if (r.alreadyApplied) return { ok: true, duplicate: true };
      if (await this.repo.replacePlayer(r.player, doc.version)) {
        metrics.inc('savesOk');
        return { ok: true, levelAfter: r.levelAfter, convertedGold: r.convertedGold };
      }
      metrics.inc('saveConflictsRetried');
      this.logger.warn({ playerId, saveId: rewards.saveId, attempt: i + 1 }, 'Conflit de version à la sauvegarde : nouvelle tentative');
    }
    this.logger.error({ playerId, saveId: rewards.saveId, alert: 'SAVE_CONFLICT' }, 'ALERTE : sauvegarde en conflit après plusieurs tentatives');
    throw new Error('Conflit de version persistant');
  }

  async #enqueue(job) {
    try {
      await this.redis.rpush(K.pendingSaves(), JSON.stringify(job));
    } catch {
      this.memoryQueue.push(job);
    }
  }

  async pendingCount() {
    let n = this.memoryQueue.length;
    try { n += await this.redis.llen(K.pendingSaves()); } catch { /* Redis indisponible */ }
    return n;
  }

  /** Rejoue les sauvegardes en attente (appelé périodiquement). */
  async flushPending() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      await this.repo.ping();
      while (this.memoryQueue.length) {
        const job = this.memoryQueue[0];
        await this.#apply(job.playerId, job.rewards);
        this.memoryQueue.shift();
      }
      for (;;) {
        const raw = await this.redis.lindex(K.pendingSaves(), 0);
        if (!raw) break;
        const job = JSON.parse(raw);
        await this.#apply(job.playerId, job.rewards);
        await this.redis.lpop(K.pendingSaves());
        this.logger.info({ playerId: job.playerId, saveId: job.rewards.saveId }, 'Sauvegarde en attente appliquée');
      }
    } finally {
      this.flushing = false;
    }
  }
}
