// Registre des parties en cours, partagé entre instances.
// L'instance hôte rafraîchit game:{id} toutes les 10 s : si elle tombe, la clé expire
// et les joueurs ne restent pas bloqués « en partie ».
import { K } from './keys.js';

const GAME_TTL = 30;
const PLAYER_GAME_TTL = 4 * 3600;

export class GameRegistry {
  constructor(redis) {
    this.redis = redis;
  }

  async register(gameId, host, playerIds, code) {
    const ref = JSON.stringify({ gameId, host, code });
    const m = this.redis.multi().set(K.game(gameId), host, 'EX', GAME_TTL);
    for (const pid of playerIds) m.set(K.playerGame(pid), ref, 'EX', PLAYER_GAME_TTL);
    await m.exec();
  }

  heartbeat(gameId, host) {
    return this.redis.set(K.game(gameId), host, 'EX', GAME_TTL);
  }

  async getPlayerGame(playerId) {
    const raw = await this.redis.get(K.playerGame(playerId));
    if (!raw) return null;
    const ref = JSON.parse(raw);
    if (!(await this.redis.exists(K.game(ref.gameId)))) {
      await this.redis.del(K.playerGame(playerId)); // hôte disparu : référence périmée
      return null;
    }
    return ref;
  }

  clearPlayer(playerId) {
    return this.redis.del(K.playerGame(playerId), K.reconnect(playerId));
  }

  async clearGame(gameId, playerIds) {
    const m = this.redis.multi().del(K.game(gameId));
    for (const pid of playerIds) m.del(K.playerGame(pid), K.reconnect(pid));
    await m.exec();
  }

  markReconnectWindow(playerId, ref, seconds) {
    return this.redis.set(K.reconnect(playerId), JSON.stringify(ref), 'EX', seconds);
  }
}
