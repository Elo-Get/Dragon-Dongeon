// Limitation de débit partagée entre instances (EF-21) :
//  - chat : fenêtre glissante, 5 messages par 10 s ;
//  - entrées de jeu : fenêtre fixe d'1 s, 30 entrées par seconde.
import { K } from './keys.js';

const SLIDING_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return 1`;

const FIXED_LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
if c > tonumber(ARGV[2]) then return 0 end
return 1`;

/** Logique pure de la fenêtre glissante (utilisée par l'implémentation mémoire et les tests). */
export function slidingWindowCheck(timestamps, now, windowMs, limit) {
  const kept = timestamps.filter((t) => t > now - windowMs);
  if (kept.length >= limit) return { allowed: false, timestamps: kept };
  kept.push(now);
  return { allowed: true, timestamps: kept };
}

export class RedisRateLimiter {
  constructor(redis, rules) {
    this.redis = redis;
    this.limits = rules.limits;
    this.seq = 0;
    redis.defineCommand('rlSliding', { numberOfKeys: 1, lua: SLIDING_LUA });
    redis.defineCommand('rlFixed', { numberOfKeys: 1, lua: FIXED_LUA });
  }

  async allowChat(playerId, now = Date.now()) {
    const r = await this.redis.rlSliding(
      K.rlChat(playerId), now, this.limits.chatWindowSeconds * 1000, this.limits.chatMessages, `${now}-${this.seq++}`,
    );
    return r === 1;
  }

  async allowInput(playerId, now = Date.now()) {
    const sec = Math.floor(now / 1000);
    const r = await this.redis.rlFixed(K.rlInput(playerId, sec), 1500, this.limits.inputsPerSecond);
    return r === 1;
  }
}

/** Même interface, en mémoire (tests unitaires, une seule instance). */
export class MemoryRateLimiter {
  constructor(rules) {
    this.limits = rules.limits;
    this.chat = new Map();
    this.inputs = new Map();
  }

  async allowChat(playerId, now = Date.now()) {
    const r = slidingWindowCheck(this.chat.get(playerId) ?? [], now, this.limits.chatWindowSeconds * 1000, this.limits.chatMessages);
    this.chat.set(playerId, r.timestamps);
    return r.allowed;
  }

  async allowInput(playerId, now = Date.now()) {
    const sec = Math.floor(now / 1000);
    const cur = this.inputs.get(playerId);
    const count = cur && cur.sec === sec ? cur.count + 1 : 1;
    this.inputs.set(playerId, { sec, count });
    return count <= this.limits.inputsPerSecond;
  }
}
