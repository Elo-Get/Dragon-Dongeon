// Sessions serveur révocables (EF-19) et présence en ligne / refus de double connexion (EF-20).
import { randomUUID } from 'node:crypto';
import { K } from './keys.js';

export class SessionStore {
  constructor(redis, rules) {
    this.redis = redis;
    this.ttl = rules.sessions.ttlSeconds;
    this.presenceTtl = rules.sessions.presenceTtlSeconds;
  }

  async create(player) {
    const sid = randomUUID();
    const value = JSON.stringify({ playerId: player._id, pseudo: player.pseudo, role: player.role });
    await this.redis
      .multi()
      .set(K.session(sid), value, 'EX', this.ttl)
      .sadd(K.playerSessions(player._id), sid)
      .expire(K.playerSessions(player._id), this.ttl)
      .exec();
    return sid;
  }

  async get(sid) {
    const raw = await this.redis.get(K.session(sid));
    return raw ? JSON.parse(raw) : null;
  }

  async revoke(sid, playerId) {
    const m = this.redis.multi().del(K.session(sid));
    if (playerId) m.srem(K.playerSessions(playerId), sid);
    await m.exec();
  }

  /** Suspension : toutes les sessions du joueur sont supprimées, ses jetons refusés immédiatement. */
  async revokeAll(playerId) {
    const sids = await this.redis.smembers(K.playerSessions(playerId));
    const m = this.redis.multi();
    for (const sid of sids) m.del(K.session(sid));
    m.del(K.playerSessions(playerId));
    await m.exec();
    return sids.length;
  }

  // ---------- présence ----------

  /** Réserve la présence (une seule connexion temps réel par compte). Même session = reprise autorisée. */
  async claimPresence(playerId, sid, socketId, instanceId) {
    const value = JSON.stringify({ sid, socketId, instanceId });
    const ok = await this.redis.set(K.presence(playerId), value, 'EX', this.presenceTtl, 'NX');
    if (ok) {
      await this.#markOnline(playerId);
      return { ok: true };
    }
    const cur = JSON.parse((await this.redis.get(K.presence(playerId))) ?? 'null');
    if (cur && cur.sid === sid) {
      await this.redis.set(K.presence(playerId), value, 'EX', this.presenceTtl);
      await this.#markOnline(playerId);
      return { ok: true, takeover: cur };
    }
    if (!cur) return this.claimPresence(playerId, sid, socketId, instanceId);
    return { ok: false };
  }

  async renewPresence(playerId, socketId) {
    const cur = JSON.parse((await this.redis.get(K.presence(playerId))) ?? 'null');
    if (!cur || cur.socketId !== socketId) return false;
    await this.redis.expire(K.presence(playerId), this.presenceTtl);
    await this.#markOnline(playerId);
    return true;
  }

  /** Libère la présence seulement si elle appartient encore à ce socket (script atomique). */
  async releasePresence(playerId, socketId) {
    const script = `
      local v = redis.call('GET', KEYS[1])
      if v and string.find(v, ARGV[1], 1, true) then
        redis.call('DEL', KEYS[1])
        redis.call('ZREM', KEYS[2], ARGV[2])
        return 1
      end
      return 0`;
    return this.redis.eval(script, 2, K.presence(playerId), K.online(), `"socketId":"${socketId}"`, playerId);
  }

  async isOnline(playerId) {
    return (await this.redis.exists(K.presence(playerId))) === 1;
  }

  async #markOnline(playerId) {
    await this.redis.zadd(K.online(), Date.now() + this.presenceTtl * 1000, playerId);
  }

  async countOnline() {
    const now = Date.now();
    await this.redis.zremrangebyscore(K.online(), '-inf', now);
    return this.redis.zcount(K.online(), now, '+inf');
  }
}
