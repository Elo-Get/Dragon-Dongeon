// Classements (EF-17) : ZSET Redis servis en mémoire (rang < 2 ms), reconstructibles depuis MongoDB.
import { K } from './keys.js';

/** Semaine ISO 8601 : "2026-W50". */
export function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Bornes [lundi 00:00 UTC, lundi suivant) de la semaine contenant `date`. */
export function weekBounds(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  const from = new Date(d.getTime() - (day - 1) * 86400000);
  return { from, to: new Date(from.getTime() + 7 * 86400000) };
}

export class Leaderboard {
  constructor(redis, rules) {
    this.redis = redis;
    this.weeklyTtl = rules.sessions.weeklyLeaderboardTtlWeeks * 7 * 86400;
  }

  #key(type, date) {
    return type === 'weekly' ? K.lbWeekly(isoWeek(date)) : K.lbGlobal();
  }

  /** Garde le meilleur score de chaque joueur (ZADD GT). */
  async submit(playerId, pseudo, score, date = new Date()) {
    const weekly = this.#key('weekly', date);
    await this.redis
      .multi()
      .zadd(K.lbGlobal(), 'GT', score, playerId)
      .zadd(weekly, 'GT', score, playerId)
      .expire(weekly, this.weeklyTtl)
      .hset(K.lbNames(), playerId, pseudo)
      .exec();
  }

  async top(type, n = 10, playerId = null) {
    const key = this.#key(type);
    const raw = await this.redis.zrevrange(key, 0, n - 1, 'WITHSCORES');
    const ids = [];
    for (let i = 0; i < raw.length; i += 2) ids.push({ playerId: raw[i], score: Number(raw[i + 1]) });
    const names = ids.length ? await this.redis.hmget(K.lbNames(), ...ids.map((x) => x.playerId)) : [];
    const top = ids.map((x, i) => ({ rank: i + 1, playerId: x.playerId, pseudo: names[i] ?? '?', score: x.score }));
    let me = null;
    if (playerId) {
      const [rank, score] = await Promise.all([this.redis.zrevrank(key, playerId), this.redis.zscore(key, playerId)]);
      me = rank === null ? null : { rank: rank + 1, score: Number(score) };
    }
    return { type, top, me };
  }

  async remove(playerId) {
    // les classements hebdomadaires conservés (12 semaines) sont calculables : pas de KEYS en production
    const weeks = Math.ceil(this.weeklyTtl / (7 * 86400)) + 1;
    const m = this.redis.multi().zrem(K.lbGlobal(), playerId).hdel(K.lbNames(), playerId);
    for (let i = 0; i < weeks; i++) m.zrem(K.lbWeekly(isoWeek(new Date(Date.now() - i * 7 * 86400000))), playerId);
    await m.exec();
  }

  async exists() {
    return (await this.redis.exists(K.lbGlobal())) === 1;
  }

  /** Reconstruction depuis MongoDB (après perte de Redis par exemple). */
  async rebuild(repo, date = new Date()) {
    const best = await repo.bestScores();
    const { from, to } = weekBounds(date);
    const weekly = await repo.weeklyBestScores(from, to);
    const wKey = this.#key('weekly', date);
    const m = this.redis.multi().del(K.lbGlobal()).del(wKey);
    for (const p of best) {
      m.zadd(K.lbGlobal(), p.bestScore, p._id);
      m.hset(K.lbNames(), p._id, p.pseudo);
    }
    for (const p of weekly) {
      m.zadd(wKey, p.score, p.playerId);
      m.hset(K.lbNames(), p.playerId, p.pseudo);
    }
    m.expire(wKey, this.weeklyTtl);
    await m.exec();
    return { global: best.length, weekly: weekly.length };
  }
}
