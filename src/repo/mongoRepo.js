// Dépôt MongoDB : collections, index (dont TTL), validation de schéma,
// verrouillage optimiste (champ version) et transaction multi-documents pour le marchand (ENF-07).
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { GameError } from '../game/errors.js';

const DAY = 24 * 3600;

class VersionConflict extends Error {}

export const INDEXES = {
  players: [
    { key: { pseudoLower: 1 }, name: 'pseudo_unique', unique: true },
    { key: { bestScore: -1 }, name: 'bestScore_desc', partialFilterExpression: { bestScore: { $gt: 0 } } },
  ],
  games: [
    { key: { endedAt: -1 }, name: 'endedAt_desc' },
    { key: { 'players.playerId': 1, endedAt: -1 }, name: 'player_history' },
  ],
  gameRecords: [
    { key: { createdAt: 1 }, name: 'ttl_30d', expireAfterSeconds: 30 * DAY },
  ],
  chat: [
    { key: { createdAt: 1 }, name: 'ttl_7d', expireAfterSeconds: 7 * DAY },
    { key: { party: 1, createdAt: -1 }, name: 'party_recent' },
    { key: { playerId: 1 }, name: 'by_player' },
  ],
  merchantLogs: [
    { key: { playerId: 1, at: -1 }, name: 'player_logs' },
  ],
};

const PLAYER_SCHEMA = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['_id', 'pseudo', 'pseudoLower', 'passwordHash', 'gold', 'inventory', 'characters', 'version'],
    properties: {
      pseudo: { bsonType: 'string', minLength: 3, maxLength: 16 },
      gold: { bsonType: ['int', 'long', 'double'], minimum: 0 },
      inventory: { bsonType: 'array', maxItems: 64 },
      version: { bsonType: ['int', 'long', 'double'], minimum: 1 },
    },
  },
};

export class MongoRepo {
  constructor(url, dbName, logger) {
    this.client = new MongoClient(url, { serverSelectionTimeoutMS: 5000, maxPoolSize: 50 });
    this.dbName = dbName;
    this.logger = logger;
  }

  async init({ createIndexes = true } = {}) {
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    const existing = new Set((await this.db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
    if (!existing.has('players')) {
      await this.db.createCollection('players', { validator: PLAYER_SCHEMA, validationLevel: 'moderate' });
    } else {
      // base existante : met à jour le validateur (inventaire agrandi à 48 emplacements)
      await this.db.command({ collMod: 'players', validator: PLAYER_SCHEMA, validationLevel: 'moderate' }).catch((err) => this.logger?.warn?.({ err: err.message }, 'collMod players'));
    }
    for (const name of Object.keys(INDEXES)) {
      if (!existing.has(name) && name !== 'players') await this.db.createCollection(name);
    }
    this.players = this.db.collection('players');
    this.games = this.db.collection('games');
    this.gameRecords = this.db.collection('gameRecords');
    this.chat = this.db.collection('chat');
    this.merchantLogs = this.db.collection('merchantLogs');
    this.settings = this.db.collection('settings');
    if (createIndexes) await this.createIndexes();
  }

  async createIndexes() {
    for (const [name, specs] of Object.entries(INDEXES)) {
      await this.db.collection(name).createIndexes(specs);
    }
  }

  async ping() {
    await this.db.command({ ping: 1 });
    return true;
  }

  async close() {
    await this.client.close();
  }

  async createPlayer(doc) {
    try {
      await this.players.insertOne(doc);
      return doc;
    } catch (err) {
      if (err.code === 11000) throw new GameError('PSEUDO_TAKEN', 'Pseudo déjà pris', 409);
      throw err;
    }
  }

  getPlayer(id) {
    return this.players.findOne({ _id: id });
  }

  getPlayerByPseudo(pseudo) {
    return this.players.findOne({ pseudoLower: pseudo.toLowerCase() });
  }

  /** Verrouillage optimiste : n'écrit que si la version n'a pas bougé depuis la lecture. */
  async replacePlayer(doc, expectedVersion, session) {
    const { _id, ...rest } = doc;
    const res = await this.players.replaceOne(
      { _id, version: expectedVersion },
      { ...rest, version: expectedVersion + 1 },
      { session },
    );
    return res.matchedCount === 1;
  }

  /** Achat / vente : débit de la monnaie + mouvement de l'objet + journal, en une transaction. */
  async merchantTransaction(doc, expectedVersion, log) {
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        const ok = await this.replacePlayer(doc, expectedVersion, session);
        // une exception annule la transaction : rien n'est écrit
        if (!ok) throw new VersionConflict();
        await this.merchantLogs.insertOne({ ...log, playerId: doc._id, at: new Date() }, { session });
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      return true;
    } catch (err) {
      if (err instanceof VersionConflict) return false;
      throw err;
    } finally {
      await session.endSession();
    }
  }

  /**
   * Échange entre joueurs : les deux documents sont écrits dans une même transaction,
   * chacun avec son verrou de version. Un conflit sur l'un annule tout.
   */
  async replacePlayers(entries, log = null) {
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        for (const { doc, expectedVersion } of entries) {
          const ok = await this.replacePlayer(doc, expectedVersion, session);
          if (!ok) throw new VersionConflict();
        }
        if (log) await this.merchantLogs.insertOne({ ...log, at: new Date() }, { session });
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      return true;
    } catch (err) {
      if (err instanceof VersionConflict) return false;
      throw err;
    } finally {
      await session.endSession();
    }
  }

  searchPlayers(query, limit = 20) {
    const escaped = query.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.players
      .find({ pseudoLower: { $regex: `^${escaped}` } }, { projection: { pseudo: 1, suspended: 1, role: 1, bestScore: 1, createdAt: 1 } })
      .sort({ pseudoLower: 1 })
      .limit(limit)
      .toArray();
  }

  async setSuspended(id, suspended) {
    return this.players.findOneAndUpdate(
      { _id: id },
      { $set: { suspended }, $inc: { version: 1 } },
      { returnDocument: 'after' },
    );
  }

  /** Suppression du compte et des données associées (EF-02). */
  async deletePlayer(id) {
    const session = this.client.startSession();
    const anonId = `supprime-${randomUUID().slice(0, 8)}`;
    try {
      let deleted = false;
      await session.withTransaction(async () => {
        const res = await this.players.deleteOne({ _id: id }, { session });
        deleted = res.deletedCount === 1;
        await this.chat.deleteMany({ playerId: id }, { session });
        await this.merchantLogs.deleteMany({ playerId: id }, { session });
        await this.games.updateMany({ 'players.playerId': id }, { $pull: { players: { playerId: id } } }, { session });
        // l'enregistrement de rejeu est conservé (30 jours) mais anonymisé
        await this.gameRecords.updateMany(
          { 'players.playerId': id },
          { $set: { 'players.$[p].playerId': anonId, 'players.$[p].pseudo': 'Joueur supprimé', 'result.players.$[r].playerId': anonId, 'result.players.$[r].pseudo': 'Joueur supprimé' } },
          { session, arrayFilters: [{ 'p.playerId': id }, { 'r.playerId': id }] },
        );
      });
      return deleted;
    } finally {
      await session.endSession();
    }
  }

  insertGame(summary) { return this.games.insertOne(summary); }
  insertGameRecord(rec) { return this.gameRecords.insertOne(rec); }
  getGameRecord(gameId) { return this.gameRecords.findOne({ _id: gameId }); }
  getGame(gameId) { return this.games.findOne({ _id: gameId }); }

  listGamesOfPlayer(playerId, limit = 10) {
    return this.games.find({ 'players.playerId': playerId }).sort({ endedAt: -1 }).limit(limit).toArray();
  }

  insertChat(msg) { return this.chat.insertOne(msg); }

  async listChat(party, limit = 50) {
    const rows = await this.chat.find({ party }).sort({ createdAt: -1 }).limit(limit).toArray();
    return rows.reverse();
  }

  getBalance() { return this.settings.findOne({ _id: 'balance' }); }

  async setBalance(params, by) {
    const doc = { params, updatedAt: new Date(), updatedBy: by };
    await this.settings.updateOne({ _id: 'balance' }, { $set: doc }, { upsert: true });
    return doc;
  }

  bestScores() {
    return this.players.find({ bestScore: { $gt: 0 } }, { projection: { pseudo: 1, bestScore: 1 } }).toArray();
  }

  weeklyBestScores(from, to) {
    return this.games.aggregate([
      { $match: { endedAt: { $gte: from, $lt: to } } },
      { $unwind: '$players' },
      { $group: { _id: '$players.playerId', pseudo: { $first: '$players.pseudo' }, score: { $max: '$players.score' } } },
      { $project: { _id: 0, playerId: '$_id', pseudo: 1, score: 1 } },
    ]).toArray();
  }
}
