// Dépôt en mémoire : même interface que MongoRepo. Sert aux tests et à la démo sans MongoDB.
// Il reproduit le verrouillage optimiste (champ version) et l'atomicité du marchand.
import { GameError } from '../game/errors.js';

const clone = (x) => structuredClone(x);

export class MemoryRepo {
  constructor() {
    this.players = new Map();
    this.byPseudo = new Map();
    this.games = [];
    this.records = new Map();
    this.chat = [];
    this.merchantLogs = [];
    this.balance = null;
    this.down = false; // simulation de panne (tests de résilience)
  }

  #check() {
    if (this.down) throw new Error('MemoryRepo indisponible (panne simulée)');
  }

  async init() {}
  async ping() { this.#check(); return true; }
  async close() {}

  async createPlayer(doc) {
    this.#check();
    if (this.byPseudo.has(doc.pseudoLower)) throw new GameError('PSEUDO_TAKEN', 'Pseudo déjà pris', 409);
    this.players.set(doc._id, clone(doc));
    this.byPseudo.set(doc.pseudoLower, doc._id);
    return clone(doc);
  }

  async getPlayer(id) {
    this.#check();
    const p = this.players.get(id);
    return p ? clone(p) : null;
  }

  async getPlayerByPseudo(pseudo) {
    this.#check();
    const id = this.byPseudo.get(pseudo.toLowerCase());
    return id ? this.getPlayer(id) : null;
  }

  async replacePlayer(doc, expectedVersion) {
    this.#check();
    const cur = this.players.get(doc._id);
    if (!cur || cur.version !== expectedVersion) return false;
    this.players.set(doc._id, { ...clone(doc), version: expectedVersion + 1 });
    return true;
  }

  async merchantTransaction(doc, expectedVersion, log) {
    this.#check();
    const ok = await this.replacePlayer(doc, expectedVersion);
    if (!ok) return false;
    this.merchantLogs.push({ ...log, playerId: doc._id, at: new Date() });
    return true;
  }

  /** Écriture groupée tout-ou-rien (échange entre joueurs). */
  async replacePlayers(entries, log = null) {
    this.#check();
    for (const { doc, expectedVersion } of entries) {
      const cur = this.players.get(doc._id);
      if (!cur || cur.version !== expectedVersion) return false;
    }
    for (const { doc, expectedVersion } of entries) this.players.set(doc._id, { ...clone(doc), version: expectedVersion + 1 });
    if (log) this.merchantLogs.push({ ...log, at: new Date() });
    return true;
  }

  async searchPlayers(query, limit = 20) {
    this.#check();
    const q = query.toLowerCase();
    return [...this.players.values()]
      .filter((p) => p.pseudoLower.startsWith(q))
      .sort((a, b) => a.pseudoLower.localeCompare(b.pseudoLower))
      .slice(0, limit)
      .map(({ _id, pseudo, suspended, role, bestScore, createdAt }) => ({ _id, pseudo, suspended, role, bestScore, createdAt }));
  }

  async setSuspended(id, suspended) {
    this.#check();
    const p = this.players.get(id);
    if (!p) return null;
    p.suspended = suspended;
    p.version++;
    return clone(p);
  }

  async deletePlayer(id) {
    this.#check();
    const p = this.players.get(id);
    if (!p) return false;
    this.players.delete(id);
    this.byPseudo.delete(p.pseudoLower);
    this.chat = this.chat.filter((m) => m.playerId !== id);
    this.merchantLogs = this.merchantLogs.filter((m) => m.playerId !== id);
    for (const g of this.games) g.players = g.players.filter((x) => x.playerId !== id);
    const anonId = `supprime-${Math.random().toString(36).slice(2, 10)}`;
    const anon = (x) => (x.playerId === id ? { ...x, playerId: anonId, pseudo: 'Joueur supprimé' } : x);
    for (const r of this.records.values()) {
      r.players = r.players.map(anon);
      if (r.result) r.result.players = r.result.players.map(anon);
    }
    return true;
  }

  async insertGame(summary) { this.#check(); this.games.push(clone(summary)); }
  async insertGameRecord(rec) { this.#check(); this.records.set(rec._id, clone(rec)); }
  async getGameRecord(gameId) { this.#check(); const r = this.records.get(gameId); return r ? clone(r) : null; }
  async getGame(gameId) { this.#check(); const g = this.games.find((x) => x._id === gameId); return g ? clone(g) : null; }

  async listGamesOfPlayer(playerId, limit = 10) {
    this.#check();
    return this.games
      .filter((g) => g.players.some((p) => p.playerId === playerId))
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, limit)
      .map(clone);
  }

  async insertChat(msg) { this.#check(); this.chat.push(clone(msg)); }
  async listChat(party, limit = 50) {
    this.#check();
    return this.chat.filter((m) => m.party === party).slice(-limit).map(clone);
  }

  async getBalance() { this.#check(); return this.balance ? clone(this.balance) : null; }
  async setBalance(params, by) {
    this.#check();
    this.balance = { params: clone(params), updatedAt: new Date(), updatedBy: by };
    return clone(this.balance);
  }

  async bestScores() {
    this.#check();
    return [...this.players.values()].filter((p) => p.bestScore > 0).map((p) => ({ _id: p._id, pseudo: p.pseudo, bestScore: p.bestScore }));
  }

  async weeklyBestScores(from, to) {
    this.#check();
    const best = new Map();
    for (const g of this.games) {
      if (g.endedAt < from || g.endedAt >= to) continue;
      for (const p of g.players) {
        const cur = best.get(p.playerId);
        if (!cur || p.score > cur.score) best.set(p.playerId, { playerId: p.playerId, pseudo: p.pseudo, score: p.score });
      }
    }
    return [...best.values()];
  }
}
