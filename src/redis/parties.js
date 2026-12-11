// Groupes et salon d'attente (EF-09, EF-10) : code à 6 caractères valable 10 minutes.
import { randomInt } from 'node:crypto';
import { K } from './keys.js';
import { GameError } from '../game/errors.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans O/0/I/1, ambigus à l'oral

const JOIN_LUA = `
local party = KEYS[1]
local members = KEYS[2]
local playerParty = KEYS[3]
if redis.call('EXISTS', party) == 0 then return 'NOT_FOUND' end
if redis.call('HGET', party, 'status') ~= 'lobby' then return 'IN_GAME' end
local already = redis.call('HEXISTS', members, ARGV[1])
if already == 0 and redis.call('HLEN', members) >= tonumber(ARGV[3]) then return 'FULL' end
if already == 0 then redis.call('HSET', members, ARGV[1], ARGV[2]) end
local ttl = tonumber(ARGV[4])
redis.call('EXPIRE', party, ttl)
redis.call('EXPIRE', members, ttl)
redis.call('SET', playerParty, ARGV[5], 'EX', ttl)
return 'OK'`;

const LEAVE_LUA = `
local party = KEYS[1]
local members = KEYS[2]
redis.call('HDEL', members, ARGV[1])
redis.call('DEL', KEYS[3])
if redis.call('HLEN', members) == 0 then
  redis.call('DEL', party, members)
  return 'EMPTY'
end
if redis.call('HGET', party, 'leaderId') == ARGV[1] then
  local best, bestAt = nil, nil
  local all = redis.call('HGETALL', members)
  for i = 1, #all, 2 do
    local at = tonumber(string.match(all[i + 1], '"joinedAt":(%d+)'))
    if bestAt == nil or at < bestAt then best, bestAt = all[i], at end
  end
  redis.call('HSET', party, 'leaderId', best)
  return best
end
return 'OK'`;

export class PartyStore {
  constructor(redis, rules) {
    this.redis = redis;
    this.rules = rules;
    this.ttl = rules.coop.inviteTtlSeconds;
    redis.defineCommand('partyJoin', { numberOfKeys: 3, lua: JOIN_LUA });
    redis.defineCommand('partyLeave', { numberOfKeys: 3, lua: LEAVE_LUA });
  }

  #code() {
    let c = '';
    for (let i = 0; i < this.rules.coop.inviteCodeLength; i++) c += ALPHABET[randomInt(ALPHABET.length)];
    return c;
  }

  #member(player, cls = 'guerrier') {
    return JSON.stringify({ pseudo: player.pseudo, cls, ready: false, joinedAt: Date.now() });
  }

  async create(player, cls) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = this.#code();
      const ok = await this.redis.hsetnx(K.party(code), 'leaderId', player._id);
      if (!ok) continue;
      await this.redis
        .multi()
        .hset(K.party(code), 'status', 'lobby', 'createdAt', Date.now(), 'gameId', '')
        .hset(K.partyMembers(code), player._id, this.#member(player, cls))
        .expire(K.party(code), this.ttl)
        .expire(K.partyMembers(code), this.ttl)
        .set(K.playerParty(player._id), code, 'EX', this.ttl)
        .exec();
      return code;
    }
    throw new GameError('CODE_GENERATION', 'Impossible de générer un code', 500);
  }

  async join(code, player, cls) {
    const r = await this.redis.partyJoin(
      K.party(code), K.partyMembers(code), K.playerParty(player._id),
      player._id, this.#member(player, cls), this.rules.coop.maxPlayers, this.ttl, code,
    );
    if (r === 'NOT_FOUND') throw new GameError('PARTY_NOT_FOUND', 'Code inconnu ou expiré', 404);
    if (r === 'FULL') throw new GameError('PARTY_FULL', 'Groupe complet (4 joueurs maximum)', 409);
    if (r === 'IN_GAME') throw new GameError('PARTY_IN_GAME', 'La partie de ce groupe a déjà commencé', 409);
    return code;
  }

  /** Retourne 'EMPTY' (groupe dissous), l'id du nouveau chef, ou 'OK'. */
  async leave(code, playerId) {
    return this.redis.partyLeave(K.party(code), K.partyMembers(code), K.playerParty(playerId), playerId);
  }

  async get(code) {
    const [party, members] = await Promise.all([this.redis.hgetall(K.party(code)), this.redis.hgetall(K.partyMembers(code))]);
    if (!party || !party.leaderId) return null;
    const list = Object.entries(members)
      .map(([playerId, raw]) => ({ playerId, ...JSON.parse(raw) }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
    return { code, leaderId: party.leaderId, status: party.status, gameId: party.gameId || null, difficulty: party.difficulty || this.rules.gates?.default || 'normal', tier: Number(party.tier) || 1, members: list };
  }

  async playerPartyCode(playerId) {
    return this.redis.get(K.playerParty(playerId));
  }

  async updateMember(code, playerId, patch) {
    const raw = await this.redis.hget(K.partyMembers(code), playerId);
    if (!raw) throw new GameError('NOT_IN_PARTY', 'Vous n\'êtes pas dans ce groupe', 403);
    const m = { ...JSON.parse(raw), ...patch };
    await this.redis.hset(K.partyMembers(code), playerId, JSON.stringify(m));
    await this.touch(code);
  }

  async setTier(code, tier) {
    await this.redis.hset(K.party(code), 'tier', String(tier));
    await this.touch(code);
  }

  async setDifficulty(code, difficulty) {
    await this.redis.hset(K.party(code), 'difficulty', difficulty);
    await this.touch(code);
  }

  async setStatus(code, status, gameId = '') {
    await this.redis.hset(K.party(code), 'status', status, 'gameId', gameId);
    await this.touch(code);
  }

  async resetReady(code) {
    const members = await this.redis.hgetall(K.partyMembers(code));
    const m = this.redis.multi();
    for (const [pid, raw] of Object.entries(members)) m.hset(K.partyMembers(code), pid, JSON.stringify({ ...JSON.parse(raw), ready: false }));
    await m.exec();
  }

  // ----- échange d'objets dans le salon (un seul à la fois par groupe)
  async getTrade(code) {
    const raw = await this.redis.get(K.partyTrade(code));
    return raw ? JSON.parse(raw) : null;
  }

  async setTrade(code, trade) {
    await this.redis.set(K.partyTrade(code), JSON.stringify(trade), 'EX', this.ttl);
  }

  /** Retire l'échange et le renvoie : un seul appelant l'obtient (exécution unique quand les deux sont prêts). */
  async takeTrade(code) {
    const raw = await this.redis.getdel(K.partyTrade(code));
    return raw ? JSON.parse(raw) : null;
  }

  async clearTrade(code) {
    await this.redis.del(K.partyTrade(code));
  }

  /** Prolonge la durée de vie du groupe (activité dans le salon ou partie en cours). */
  async touch(code) {
    const members = await this.redis.hkeys(K.partyMembers(code));
    const m = this.redis.multi().expire(K.party(code), this.ttl).expire(K.partyMembers(code), this.ttl);
    for (const pid of members) m.set(K.playerParty(pid), code, 'EX', this.ttl);
    await m.exec();
  }
}
