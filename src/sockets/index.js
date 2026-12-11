// Temps réel Socket.IO : authentification (jeton vérifié à la connexion), présence, salon, chat, intentions de jeu.
import { randomUUID } from 'node:crypto';
import { parse, schemas, validateInput } from '../services/validation.js';
import { GameError } from '../game/errors.js';
import { metrics } from '../util/metrics.js';
import { unlockedTier } from '../game/progression.js';
import { checkOffer, ensureCharacters } from '../game/player.js';

export function setupSockets(deps) {
  const { io, auth, sessions, parties, rateLimiter, repo, gameManager, registry, data, logger, players, instanceId } = deps;
  const heartbeatMs = data.rules.sessions.presenceHeartbeatSeconds * 1000;

  async function broadcastParty(code) {
    const party = await parties.get(code);
    if (party) io.to(`party:${code}`).emit('party:update', party);
    else io.to(`party:${code}`).emit('party:closed', { code });
    return party;
  }

  // ----- authentification à la connexion (ENF-10) + refus de la double connexion (EF-20)
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) throw new GameError('NO_TOKEN', 'Jeton manquant', 401);
      const user = await auth.authenticate(token);
      const claim = await sessions.claimPresence(user.playerId, user.sid, socket.id, instanceId);
      if (!claim.ok) throw new GameError('ALREADY_CONNECTED', 'Ce compte est déjà connecté (une seule session active)', 409);
      if (claim.takeover) io.in(claim.takeover.socketId).disconnectSockets(true); // même session : l'ancien onglet est remplacé
      socket.data.user = user;
      next();
    } catch (err) {
      const e = new Error(err.message);
      e.data = { code: err.code ?? 'AUTH' };
      next(e);
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.data.user;
    const pid = user.playerId;
    metrics.gauges.localSockets++;
    socket.join(`player:${pid}`);

    // ----- présence renouvelée ; contrôle de session (révocation) au passage
    const hb = setInterval(async () => {
      try {
        const [stillOwner, session] = await Promise.all([sessions.renewPresence(pid, socket.id), sessions.get(user.sid)]);
        if (!stillOwner || !session) socket.disconnect(true);
      } catch { /* Redis momentanément indisponible */ }
    }, heartbeatMs);

    // ----- contexte de partie mis en cache (revalidé toutes les 2 s)
    async function gameRef(force = false) {
      const c = socket.data.game;
      if (!force && c && Date.now() - c.at < 2000) return c.ref;
      const ref = await registry.getPlayerGame(pid);
      socket.data.game = { ref, at: Date.now() };
      return ref;
    }

    function handler(name, schema, fn) {
      socket.on(name, async (payload, ack) => {
        try {
          const input = schema ? parse(schema, payload) : payload;
          const result = await fn(input);
          if (typeof ack === 'function') ack({ ok: true, ...(result ?? {}) });
        } catch (err) {
          if (!(err instanceof GameError)) logger.error({ err: err.stack, event: name, pid }, 'Erreur de traitement');
          if (typeof ack === 'function') ack({ ok: false, code: err.code ?? 'ERROR', error: err instanceof GameError ? err.message : 'Erreur serveur' });
        }
      });
    }

    async function currentParty() {
      const code = await parties.playerPartyCode(pid);
      return code ? parties.get(code) : null;
    }

    async function leaveCurrentParty() {
      const party = await currentParty();
      if (!party) return;
      if (party.status === 'ingame') throw new GameError('IN_GAME', 'Impossible de quitter le groupe pendant une partie', 409);
      await parties.leave(party.code, pid);
      await io.in(`player:${pid}`).socketsLeave(`party:${party.code}`);
      await dropTradeOf(party.code);
      await broadcastParty(party.code);
    }

    /** Annule l'échange du salon si le joueur y participe (départ, lancement de partie). */
    async function dropTradeOf(code) {
      const t = await parties.getTrade(code).catch(() => null);
      if (t && (t.a === pid || t.b === pid)) {
        await parties.clearTrade(code);
        io.to(`party:${code}`).emit('trade:state', null);
      }
    }

    // ----- restauration : reconnexion à une partie (EF-13) ou retour dans le salon
    try {
      const ref = await gameRef(true);
      if (ref) {
        socket.join([`game:${ref.gameId}`, `party:${ref.code}`]);
        await gameManager.reconnect(pid, ref);
      } else {
        const party = await currentParty();
        if (party) {
          socket.join(`party:${party.code}`);
          socket.emit('party:update', party);
        }
      }
    } catch (err) {
      logger.warn({ err: err.message, pid }, 'Restauration de contexte impossible');
    }
    socket.emit('hello', { playerId: pid, pseudo: user.pseudo, instance: instanceId });

    // ----- groupe et salon (UC-02, UC-03)
    handler('party:create', schemas.partyCreate, async ({ cls }) => {
      if (await gameRef(true)) throw new GameError('IN_GAME', 'Déjà en partie', 409);
      await leaveCurrentParty();
      const code = await parties.create({ _id: pid, pseudo: user.pseudo }, cls ?? 'guerrier');
      socket.join(`party:${code}`);
      const party = await broadcastParty(code);
      return { party };
    });

    handler('party:join', schemas.partyJoin, async ({ code, cls }) => {
      if (await gameRef(true)) throw new GameError('IN_GAME', 'Déjà en partie', 409);
      const target = await parties.get(code);
      if (!target) throw new GameError('PARTY_NOT_FOUND', 'Code inconnu ou expiré', 404);
      const cur = await currentParty();
      if (cur && cur.code !== code) {
        // on vérifie la place AVANT de quitter le groupe actuel
        if (target.status !== 'lobby') throw new GameError('PARTY_IN_GAME', 'La partie de ce groupe a déjà commencé', 409);
        if (target.members.length >= data.rules.coop.maxPlayers) throw new GameError('PARTY_FULL', 'Groupe complet (4 joueurs maximum)', 409);
        await leaveCurrentParty();
      }
      await parties.join(code, { _id: pid, pseudo: user.pseudo }, cls ?? 'guerrier');
      socket.join(`party:${code}`);
      const party = await broadcastParty(code);
      const history = await repo.listChat(code, 50).catch(() => []);
      return { party, history };
    });

    handler('party:leave', null, async () => {
      await leaveCurrentParty();
      return {};
    });

    handler('party:class', schemas.partyClass, async ({ cls }) => {
      const party = await currentParty();
      if (!party || party.status !== 'lobby') throw new GameError('NOT_IN_LOBBY', 'Pas de salon d\'attente', 409);
      await parties.updateMember(party.code, pid, { cls, ready: false });
      await broadcastParty(party.code);
    });

    handler('party:ready', schemas.partyReady, async ({ ready }) => {
      const party = await currentParty();
      if (!party || party.status !== 'lobby') throw new GameError('NOT_IN_LOBBY', 'Pas de salon d\'attente', 409);
      await parties.updateMember(party.code, pid, { ready });
      await broadcastParty(party.code);
    });

    handler('party:difficulty', schemas.partyDifficulty, async ({ difficulty }) => {
      const party = await currentParty();
      if (!party || party.status !== 'lobby') throw new GameError('NOT_IN_LOBBY', 'Pas de salon d\'attente', 409);
      if (party.leaderId !== pid) throw new GameError('NOT_LEADER', 'Seul le chef de groupe choisit la difficulté', 403);
      await parties.setDifficulty(party.code, difficulty);
      await parties.resetReady(party.code);
      await broadcastParty(party.code);
    });

    handler('party:tier', schemas.partyTier, async ({ tier }) => {
      const party = await currentParty();
      if (!party || party.status !== 'lobby') throw new GameError('NOT_IN_LOBBY', 'Pas de salon d\'attente', 409);
      if (party.leaderId !== pid) throw new GameError('NOT_LEADER', 'Seul le chef de groupe choisit le palier', 403);
      const doc = await repo.getPlayer(pid);
      const max = unlockedTier(doc, data.rules);
      if (tier > max) throw new GameError('TIER_LOCKED', `Palier ${tier} verrouillé : battez le boss du palier ${max} pour progresser`, 409);
      await parties.setTier(party.code, tier);
      await parties.resetReady(party.code);
      await broadcastParty(party.code);
    });

    // ----- échange d'objets entre deux membres du salon : offres, validation des deux côtés, écriture atomique
    const emptyOffer = () => ({ items: [], gold: 0 });
    async function tradeContext() {
      const party = await currentParty();
      if (!party || party.status !== 'lobby') throw new GameError('NOT_IN_LOBBY', 'Les échanges se font dans le salon d\'attente', 409);
      return party;
    }
    async function broadcastTrade(code) {
      io.to(`party:${code}`).emit('trade:state', await parties.getTrade(code));
    }
    async function myTrade() {
      const party = await tradeContext();
      const t = await parties.getTrade(party.code);
      if (!t || (t.a !== pid && t.b !== pid)) throw new GameError('NO_TRADE', 'Aucun échange en cours', 409);
      return { party, t };
    }

    handler('trade:open', schemas.tradeOpen, async ({ with: other }) => {
      const party = await tradeContext();
      if (other === pid || !party.members.some((m) => m.playerId === other)) throw new GameError('BAD_TRADE', 'Ce joueur n\'est pas dans le salon', 409);
      const cur = await parties.getTrade(party.code);
      if (cur && party.members.some((m) => m.playerId === cur.a) && party.members.some((m) => m.playerId === cur.b)) {
        throw new GameError('TRADE_BUSY', 'Un échange est déjà en cours dans ce salon', 409);
      }
      await parties.setTrade(party.code, { a: pid, b: other, offers: { [pid]: emptyOffer(), [other]: emptyOffer() }, ready: { [pid]: false, [other]: false } });
      await broadcastTrade(party.code);
    });

    handler('trade:offer', schemas.tradeOffer, async (offer) => {
      const { party, t } = await myTrade();
      const doc = ensureCharacters(await repo.getPlayer(pid), data);
      t.offers[pid] = checkOffer(doc, offer, data); // refus immédiat d'un objet absent ou lié au compte
      t.ready = { [t.a]: false, [t.b]: false }; // toute modification demande une nouvelle validation
      await parties.setTrade(party.code, t);
      await broadcastTrade(party.code);
    });

    handler('trade:ready', schemas.tradeReady, async ({ ready }) => {
      const { party, t } = await myTrade();
      t.ready[pid] = ready;
      if (!(t.ready[t.a] && t.ready[t.b])) {
        await parties.setTrade(party.code, t);
        await broadcastTrade(party.code);
        return {};
      }
      await parties.setTrade(party.code, t);
      const taken = await parties.takeTrade(party.code);
      if (!taken) return {}; // l'autre joueur a déclenché l'échange au même instant
      try {
        const r = await players.trade(taken.a, taken.b, taken.offers[taken.a], taken.offers[taken.b]);
        io.to(`player:${taken.a}`).emit('profile:update', r.a);
        io.to(`player:${taken.b}`).emit('profile:update', r.b);
        io.to(`party:${party.code}`).emit('trade:done', { a: taken.a, b: taken.b });
      } catch (err) {
        io.to(`party:${party.code}`).emit('trade:failed', { error: err instanceof GameError ? err.message : 'Échange impossible' });
        throw err;
      } finally {
        await broadcastTrade(party.code);
      }
      return {};
    });

    handler('trade:cancel', null, async () => {
      const { party } = await myTrade();
      await parties.clearTrade(party.code);
      await broadcastTrade(party.code);
    });

    handler('party:launch', null, async () => {
      const party = await currentParty();
      if (!party) throw new GameError('NOT_IN_PARTY', 'Aucun groupe', 409);
      await parties.clearTrade(party.code);
      io.to(`party:${party.code}`).emit('trade:state', null);
      return gameManager.launch(party.code, pid);
    });

    // ----- chat de groupe (UC-11) : 200 caractères, 5 messages / 10 s partagés entre instances
    handler('chat:send', schemas.chat, async ({ text }) => {
      const code = await parties.playerPartyCode(pid);
      if (!code) throw new GameError('NOT_IN_PARTY', 'Rejoignez un groupe pour discuter', 409);
      if (!(await rateLimiter.allowChat(pid))) {
        metrics.inc('chatRateLimited');
        throw new GameError('RATE_LIMITED', 'Trop de messages : 5 maximum par 10 secondes', 429);
      }
      const msg = { _id: randomUUID(), party: code, playerId: pid, pseudo: user.pseudo, text, createdAt: new Date() };
      try {
        await repo.insertChat(msg);
      } catch (err) {
        logger.warn({ err: err.message }, 'Message de chat non enregistré (base indisponible)');
      }
      io.to(`party:${code}`).emit('chat:message', { id: msg._id, playerId: pid, pseudo: user.pseudo, text, at: msg.createdAt });
    });

    // ----- intentions de jeu (UC-04) : schéma strict, norme ≤ 1, 30 entrées/s
    socket.on('game:input', async (raw) => {
      const v = validateInput(raw);
      if (!v.ok) {
        metrics.inc('inputsRejected');
        logger.warn({ pid, reason: v.reason }, 'Entrée de jeu rejetée (anti-triche)');
        return;
      }
      try {
        if (!(await rateLimiter.allowInput(pid))) {
          metrics.inc('inputsRateLimited');
          return;
        }
        const ref = await gameRef();
        if (!ref) return;
        metrics.inc('inputsAccepted');
        gameManager.input(pid, ref, v.input);
      } catch (err) {
        logger.warn({ err: err.message }, 'Entrée de jeu non traitée');
      }
    });

    handler('game:leave', null, async () => {
      const ref = await gameRef(true);
      if (ref) await gameManager.leave(pid, ref);
    });

    socket.on('net:ping', (t, ack) => {
      if (typeof ack === 'function') ack({ t, server: Date.now() });
    });

    // ----- déconnexion
    socket.on('disconnect', async () => {
      clearInterval(hb);
      metrics.gauges.localSockets--;
      try {
        const owned = await sessions.releasePresence(pid, socket.id);
        if (!owned) return; // remplacé par une nouvelle connexion de la même session
        const ref = await registry.getPlayerGame(pid);
        if (ref) {
          await gameManager.disconnect(pid, ref);
        } else {
          const party = await currentParty();
          if (party && party.status === 'lobby') {
            await dropTradeOf(party.code);
            await parties.leave(party.code, pid);
            await broadcastParty(party.code);
          }
        }
      } catch (err) {
        logger.warn({ err: err.message, pid }, 'Nettoyage de déconnexion incomplet');
      }
    });
  });

  return { broadcastParty };
}
