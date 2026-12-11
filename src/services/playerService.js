// Profil, inventaire, équipement et marchand (UC-06, UC-07).
// Écritures avec verrouillage optimiste : un conflit de version annule l'opération (aucune modification).
import { GameError } from '../game/errors.js';
import { ensureCharacters, publicProfile, equip, unequip, discard, buy, sell, merchantStock, upgradeSkill, resetSkills, setSkin, fuse, choosePath, enchant, upgradeMastery, resetMastery, rerollDon, upgradeBackpack, trade } from '../game/player.js';

export class PlayerService {
  constructor({ repo, registry, data }) {
    Object.assign(this, { repo, registry, data });
  }

  async #load(playerId) {
    const p = await this.repo.getPlayer(playerId);
    if (!p) throw new GameError('NOT_FOUND', 'Joueur introuvable', 404);
    return ensureCharacters(p, this.data);
  }

  async #assertNotInGame(playerId) {
    if (await this.registry.getPlayerGame(playerId)) {
      throw new GameError('IN_GAME', 'Pendant une partie, changez d\'équipement avec l\'inventaire de jeu (touche I)', 409);
    }
  }

  /** Boutique et forge restent ouvertes en partie : la simulation est ensuite resynchronisée. */
  async #afterInventoryChange(playerId) {
    if (!this.onInventoryChange) return;
    if (await this.registry.getPlayerGame(playerId)) await this.onInventoryChange(playerId).catch(() => {});
  }

  async profile(playerId) {
    const p = await this.#load(playerId);
    const history = await this.repo.listGamesOfPlayer(playerId, 5);
    return {
      ...publicProfile(p, this.data),
      history: history.map((g) => {
        const me = g.players.find((x) => x.playerId === playerId);
        return { gameId: g._id, endedAt: g.endedAt, success: g.success, score: me?.score ?? 0, cls: me?.cls, roomsCleared: g.roomsCleared };
      }),
    };
  }

  async #mutate(playerId, fn) {
    await this.#assertNotInGame(playerId);
    const p = await this.#load(playerId);
    const next = fn(p);
    const ok = await this.repo.replacePlayer(next, p.version);
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : opération annulée, réessayez', 409);
    return publicProfile({ ...next, version: p.version + 1 }, this.data);
  }

  equip(playerId, { cls, slotIndex }) {
    return this.#mutate(playerId, (p) => equip(p, cls, slotIndex, this.data));
  }

  unequip(playerId, { cls, type }) {
    return this.#mutate(playerId, (p) => unequip(p, cls, type, this.data));
  }

  discard(playerId, { slotIndex, qty }) {
    return this.#mutate(playerId, (p) => discard(p, slotIndex, qty, this.data));
  }

  upgradeSkill(playerId, { cls, slot }) {
    return this.#mutate(playerId, (p) => upgradeSkill(p, cls, slot, this.data));
  }

  resetSkills(playerId, { cls }) {
    return this.#mutate(playerId, (p) => resetSkills(p, cls, this.data));
  }

  choosePath(playerId, { cls, tier, path }) {
    return this.#mutate(playerId, (p) => choosePath(p, cls, tier, path, this.data));
  }

  upgradeMastery(playerId, { cls, node }) {
    return this.#mutate(playerId, (p) => upgradeMastery(p, cls, node, this.data));
  }

  resetMastery(playerId, { cls }) {
    return this.#mutate(playerId, (p) => resetMastery(p, cls, this.data));
  }

  /** Enchantement d'un emplacement : coût payé même en cas d'échec (hors partie). */
  async enchant(playerId, { cls, slot }) {
    await this.#assertNotInGame(playerId);
    const p = await this.#load(playerId);
    const { player, success, plan } = enchant(p, cls, slot, this.data);
    const ok = await this.repo.replacePlayer(player, p.version);
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : enchantement annulé, réessayez', 409);
    return { success, from: plan.from, to: success ? plan.to : plan.from, chance: plan.chance, profile: publicProfile(player, this.data) };
  }

  setSkin(playerId, { cls, skin }) {
    return this.#mutate(playerId, (p) => setSkin(p, cls, skin, this.data));
  }

  /** Forge : 3 objets → 1 objet de rareté supérieure (or et matériaux consommés). */
  async fuse(playerId, { slots }) {
    const p = await this.#load(playerId);
    const { player, log } = fuse(p, slots, this.data);
    const ok = await this.repo.replacePlayer(player, p.version);
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : fusion annulée, réessayez', 409);
    await this.#afterInventoryChange(playerId);
    return { profile: publicProfile({ ...player, version: p.version + 1 }, this.data), log };
  }

  /** Relance du don (passif unique) avec une Pierre du destin. */
  async rerollDon(playerId, { cls }) {
    await this.#assertNotInGame(playerId);
    const p = await this.#load(playerId);
    const { player, don } = rerollDon(p, cls, this.data);
    const ok = await this.repo.replacePlayer(player, p.version);
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : relance annulée, réessayez', 409);
    return { don, profile: publicProfile({ ...player, version: p.version + 1 }, this.data) };
  }

  upgradeBackpack(playerId) {
    return this.#mutate(playerId, (p) => upgradeBackpack(p, this.data));
  }

  /**
   * Échange entre deux joueurs (hors partie) : vérifié sur les documents à jour, écrit en une transaction.
   * Retourne les deux profils publics.
   */
  async trade(aId, bId, offerA, offerB) {
    if (aId === bId) throw new GameError('BAD_TRADE', 'Échange avec soi-même impossible', 400);
    for (const id of [aId, bId]) {
      if (await this.registry.getPlayerGame(id)) throw new GameError('IN_GAME', 'Échange impossible pendant une partie', 409);
    }
    const a = await this.#load(aId);
    const b = await this.#load(bId);
    const r = trade(a, b, offerA, offerB, this.data);
    const ok = await this.repo.replacePlayers(
      [{ doc: r.a, expectedVersion: a.version }, { doc: r.b, expectedVersion: b.version }],
      { kind: 'trade', playerId: aId, with: bId, give: r.offerA, get: r.offerB },
    );
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : échange annulé, aucune modification', 409);
    return {
      a: publicProfile({ ...r.a, version: a.version + 1 }, this.data),
      b: publicProfile({ ...r.b, version: b.version + 1 }, this.data),
    };
  }

  stock() {
    return merchantStock(this.data);
  }

  async #merchant(playerId, fn) {
    const p = await this.#load(playerId);
    const { player, log } = fn(p);
    const ok = await this.repo.merchantTransaction(player, p.version, log);
    if (!ok) throw new GameError('VERSION_CONFLICT', 'Conflit de version : transaction annulée, aucune modification', 409);
    await this.#afterInventoryChange(playerId);
    return { profile: publicProfile({ ...player, version: p.version + 1 }, this.data), log };
  }

  buy(playerId, { itemId, qty }) {
    return this.#merchant(playerId, (p) => buy(p, itemId, qty, this.data));
  }

  sell(playerId, { slotIndex, qty }) {
    return this.#merchant(playerId, (p) => sell(p, slotIndex, qty, this.data));
  }
}
