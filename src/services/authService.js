// Inscription, connexion (bcrypt + JWT à durée limitée), sessions révocables, suppression de compte.
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { GameError } from '../game/errors.js';
import { newPlayerDoc, publicProfile } from '../game/player.js';

export class AuthService {
  constructor({ repo, sessions, leaderboard, data, config }) {
    Object.assign(this, { repo, sessions, leaderboard, data, config });
  }

  #token(player, sid) {
    return jwt.sign({ sub: player._id, sid, role: player.role }, this.config.jwtSecret, { expiresIn: this.config.jwtTtl });
  }

  async register({ pseudo, password }, role = 'player') {
    const passwordHash = await bcrypt.hash(password, this.config.bcryptRounds);
    const doc = newPlayerDoc({ id: randomUUID(), pseudo, passwordHash, role }, this.data);
    await this.repo.createPlayer(doc);
    const sid = await this.sessions.create(doc);
    return { token: this.#token(doc, sid), player: publicProfile(doc, this.data) };
  }

  async login({ pseudo, password }) {
    const player = await this.repo.getPlayerByPseudo(pseudo);
    // même message pour pseudo inconnu et mauvais mot de passe
    if (!player || !(await bcrypt.compare(password, player.passwordHash))) {
      throw new GameError('BAD_CREDENTIALS', 'Pseudo ou mot de passe incorrect', 401);
    }
    if (player.suspended) throw new GameError('SUSPENDED', 'Compte suspendu', 403);
    if (await this.sessions.isOnline(player._id)) {
      throw new GameError('ALREADY_CONNECTED', 'Ce compte est déjà connecté ailleurs (une seule session active)', 409);
    }
    const sid = await this.sessions.create(player);
    return { token: this.#token(player, sid), player: publicProfile(player, this.data) };
  }

  /** Vérifie le jeton ET l'existence de la session : un jeton révoqué est refusé immédiatement. */
  async authenticate(token) {
    let payload;
    try {
      payload = jwt.verify(token, this.config.jwtSecret);
    } catch {
      throw new GameError('BAD_TOKEN', 'Jeton invalide ou expiré', 401);
    }
    const session = await this.sessions.get(payload.sid);
    if (!session || session.playerId !== payload.sub) throw new GameError('SESSION_REVOKED', 'Session expirée ou révoquée', 401);
    return { playerId: payload.sub, sid: payload.sid, role: session.role, pseudo: session.pseudo };
  }

  async logout(user) {
    await this.sessions.revoke(user.sid, user.playerId);
  }

  async deleteAccount(user, { password }) {
    const player = await this.repo.getPlayer(user.playerId);
    if (!player) throw new GameError('NOT_FOUND', 'Compte introuvable', 404);
    if (!(await bcrypt.compare(password, player.passwordHash))) throw new GameError('BAD_CREDENTIALS', 'Mot de passe incorrect', 401);
    await this.repo.deletePlayer(player._id);
    await this.sessions.revokeAll(player._id);
    await this.leaderboard.remove(player._id);
  }

  /** Crée (ou promeut) le compte administrateur indiqué par ADMIN_PSEUDO / ADMIN_PASSWORD. */
  async ensureAdmin(pseudo, password) {
    const existing = await this.repo.getPlayerByPseudo(pseudo);
    if (existing) {
      if (existing.role !== 'admin') {
        await this.repo.replacePlayer({ ...existing, role: 'admin' }, existing.version);
      }
      return existing._id;
    }
    const passwordHash = await bcrypt.hash(password, this.config.bcryptRounds);
    const doc = newPlayerDoc({ id: randomUUID(), pseudo, passwordHash, role: 'admin' }, this.data);
    await this.repo.createPlayer(doc);
    return doc._id;
  }
}
