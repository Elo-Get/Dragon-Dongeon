// Simulation autoritaire d'une partie (sections 1, 3, 5, 6, 10 et 11 des règles).
// Le client n'envoie que des intentions ; tout est calculé ici, à pas fixe (20 Hz).
// La simulation est déterministe : graine + entrées horodatées (n° de tick) => même partie.
import { createRng, deriveSeed } from './rng.js';
import { generateRoom, publicRoom } from './dungeon.js';
import { computeDamage, roomFactor, coopHpFactor, computeScore, levelForXp } from './stats.js';
import { rollLoot, rollMaterials, rollItem, rollRelic, rollUnique } from './loot.js';
import { tierScaling, roomsForParty, partyScaling, normalizeMastery, normalizeEnchant, backpackCapacity } from './progression.js';
import { normalizeRanks, pointsAvailable, canUpgrade, skillValue, SLOTS, defaultSkin, resolveSkills, evolutionTier, evolutionTitle, weaponSkill } from './skills.js';
import { effectiveStats, normalizePaths, pathDef, pendingPathChoices, EQUIP_TYPES } from './mods.js';
import { normalizeDon } from './dons.js';
import { moveCircle, resolveStuck, circleBlocked, lineOfSight, flowField, flowStep, dist, normalize, angleBetween, isBlocked } from './physics.js';

const r2 = (v) => Math.round(v * 100) / 100;
const DEG = Math.PI / 180;
// effets différés qui blessent les joueurs (attaques ennemies annoncées au sol)
const HOSTILE = new Set(['nova', 'bmeteor', 'bslash', 'ecast', 'eblast']);

export class GameSimulation {
  /**
   * @param {object} o
   * @param {string} o.gameId
   * @param {number} o.seed
   * @param {Array<{playerId,pseudo,cls,xp,equipment,consumables,skillRanks?,skin?,bag?,paths?}>} o.players
   * @param {object} o.data   données de jeu chargées
   * @param {object} o.balance paramètres d'équilibrage (instantané au lancement)
   */
  constructor({ gameId, seed, players, data, balance, difficulty, tier = 1 }) {
    this.gameId = gameId;
    this.seed = seed >>> 0;
    this.data = data;
    this.rules = data.rules;
    this.balance = { ...balance };
    this.dt = 1 / this.rules.simulation.tickRate;
    this.tick = 0;
    this.rng = createRng(deriveSeed(this.seed, 'sim'));
    const gates = this.rules.gates;
    this.difficulty = gates.difficulties[difficulty] ? difficulty : gates.default;
    // les salles sont générées au fur et à mesure : leur contenu dépend du portail choisi
    this.dungeon = { seed: this.seed, rooms: [] };
    this.path = [];
    this.allies = [];
    this.chests = [];
    this.events = [];
    this.fx = [];
    this.inputLog = [];
    this.nextId = 1;
    this.phase = 'fight';
    this.roomIndex = 0;
    this.floor = 0;
    this.floors = 1;
    this.stairsSince = -1;
    this.roomsCleared = 0;
    this.bossKilled = false;
    this.bossDef = null;
    this.ended = false;
    this.result = null;
    // palier du donjon (progression longue) et taille du groupe (solo : moins de salles ; groupe : plus long et plus dur)
    this.tier = Math.max(1, Math.min(this.rules.tiers?.max ?? 1, Math.floor(tier) || 1));
    this.tierScale = tierScaling(this.rules, this.tier);
    this.partySize = players.length;
    this.roomsTotal = roomsForParty(this.rules, players.length);
    this.partyScale = partyScaling(this.rules, players.length);
    this.event = null;
    this.initialPlayers = structuredClone(players);
    this.players = players.map((p, idx) => this.#createPlayer(p, idx));
    this.byId = new Map(this.players.map((p) => [p.playerId, p]));
    this.pendingInputs = new Map();
    this.#enterRoom(0, true, gates.difficulties[this.difficulty].start);
  }

  // ------------------------------------------------------------------ joueurs

  #equipable(cls, id) {
    const it = this.data.itemsById.get(id);
    return !!it && EQUIP_TYPES.includes(it.type); // toute classe : hors domaine, l'objet est moins efficace
  }

  /** Équipable maintenant : bonne classe et niveau requis atteint. */
  #wearable(p, id) {
    const it = this.data.itemsById.get(id);
    return this.#equipable(p.cls, id) && (it.minLevel ?? 1) <= p.level;
  }

  #createPlayer(p, idx) {
    const level = levelForXp(p.xp, this.rules);
    const classDef = this.data.classes[p.cls];
    const player = {
      idx,
      playerId: p.playerId,
      pseudo: p.pseudo,
      cls: p.cls,
      equipment: { ...p.equipment },
      skin: p.skin ?? defaultSkin(classDef),
      skillRanks: normalizeRanks(p.skillRanks),
      paths: normalizePaths(classDef, p.paths),
      prog: { mastery: normalizeMastery(this.rules, p.mastery), enchant: normalizeEnchant(p.enchant), don: normalizeDon(this.rules, p.don, `${p.playerId}:${p.cls}`) },
      backpackLevel: p.backpackLevel ?? 0,
      packCap: 0,
      runLoot: [],
      dropped: [],
      wskill: null,
      momentum: { stacks: 0, until: 0 },
      taunt: { until: 0, red: 0, thorns: 0 },
      blessings: [],
      skills: resolveSkills(classDef, level),
      tier: evolutionTier(level, this.rules),
      title: evolutionTitle(classDef, level, this.rules),
      bag: (p.bag ?? []).filter((id) => this.#equipable(p.cls, id) && (this.data.itemsById.get(id).minLevel ?? 1) <= level),
      pendingEquip: {},
      xp: p.xp,
      level,
      levelStart: level,
      stats: null,
      mods: {},
      x: 0,
      y: 0,
      hp: 0,
      healAcc: 0,
      alive: true,
      connected: true,
      disconnectedAt: null,
      removed: false,
      move: { x: 0, y: 0 },
      aim: { x: 1, y: 0 },
      facing: { x: 1, y: 0 },
      attacking: false,
      actions: [],
      ready: { basic: 0, q: 0, w: 0, e: 0, r: 0, x: 0, potion: 0 },
      buffs: { elixirUntil: 0, warcryUntil: 0, warcryRed: 0, shield: 0, shieldUntil: 0, hasteUntil: 0, haste: 0, stealthUntil: 0, ambush: 0, ambushRadius: 0, slow: 0, slowUntil: 0 },
      dash: null,
      spin: null,
      consumables: { 'potion-soin': p.consumables?.['potion-soin'] ?? 0, 'elixir-force': p.consumables?.['elixir-force'] ?? 0 },
      consumedSinceSave: {},
      pending: { xp: 0, gold: 0 },
      extraLoot: [],
      totals: { xp: 0, gold: 0, loot: [], materials: [] },
      kills: 0,
      doorVote: -1,
      doorSince: 0,
    };
    this.#recalc(player, true);
    return player;
  }

  /** Statistiques recalculées (niveau, équipement, voies, bénédictions), PV gardés en proportion. */
  #recalc(p, full = false) {
    const ratio = full || !p.stats ? 1 : p.hp / p.stats.maxHp;
    p.stats = effectiveStats(this.data, p.cls, p.level, p.equipment, p.paths, p.blessings.map((b) => b.mods), p.prog);
    p.mods = p.stats.mods;
    // compétence d'arme (arme d'une autre classe) et capacité du sac de donjon
    p.wskill = weaponSkill(this.data, p.cls, p.equipment);
    p.packCap = backpackCapacity(this.rules, p.backpackLevel, p.mods);
    if (full) p.hp = p.stats.maxHp;
    else if (p.alive) p.hp = Math.max(1, Math.round(ratio * p.stats.maxHp));
  }

  #heal(p, amount) {
    if (!p.alive || amount <= 0) return;
    p.healAcc += amount;
    const n = Math.floor(p.healAcc);
    if (n <= 0) return;
    p.healAcc -= n;
    p.hp = Math.min(p.stats.maxHp, p.hp + n);
  }

  get time() {
    return this.tick * this.dt;
  }

  activePlayers() {
    return this.players.filter((p) => !p.removed);
  }

  /** File une intention validée ; elle sera appliquée (et journalisée) au prochain tick. */
  queueInput(playerId, input) {
    const p = this.byId.get(playerId);
    if (!p || p.removed || this.ended) return false;
    const cur = this.pendingInputs.get(playerId) ?? {};
    const merged = { ...cur, ...input };
    for (const k of ['skill', 'use', 'upgrade', 'equip', 'path', 'drop']) if (input[k] || cur[k]) merged[k] = input[k] || cur[k];
    this.pendingInputs.set(playerId, merged);
    return true;
  }

  setConnected(playerId, connected) {
    const p = this.byId.get(playerId);
    if (!p || p.removed) return;
    this.inputLog.push([this.tick, p.idx, { sys: connected ? 'reconnect' : 'disconnect' }]);
    p.connected = connected;
    p.disconnectedAt = connected ? null : this.tick;
    if (!connected) { p.move = { x: 0, y: 0 }; p.attacking = false; }
    this.events.push({ type: connected ? 'playerReconnected' : 'playerDisconnected', playerId });
    if (connected) this.#loadoutEvent(p);
  }

  /** Équipement porté, en attente (prochaine salle), sac, voies et bonus : envoyé au joueur concerné. */
  #loadoutEvent(p) {
    this.events.push(this.loadout(p.playerId));
  }

  loadout(playerId) {
    const p = this.byId.get(playerId);
    if (!p) return null;
    const { mods, ...stats } = p.stats;
    return {
      type: 'loadout', playerId: p.playerId, equipment: { ...p.equipment }, pending: { ...p.pendingEquip }, bag: [...p.bag],
      paths: [...p.paths], blessings: p.blessings.map((b) => b.id), stats, mods: { ...mods }, tier: p.tier, level: p.level,
      runLoot: [...p.runLoot], packCap: p.packCap, wskill: p.wskill ? { id: p.wskill.id, name: p.wskill.name, icon: p.wskill.icon, rank: p.wskill.rank, domain: p.wskill.domain } : null,
      don: p.prog.don ? { id: p.prog.don.id, res: p.prog.don.res } : null,
    };
  }

  /**
   * Achats, ventes ou fusions faits dans le hub pendant la partie : le sac d'équipements et les
   * consommables du joueur sont remis en phase avec son inventaire (journalisé pour le rejeu).
   */
  syncInventory(playerId, { consumables = {}, bag = [] } = {}) {
    const p = this.byId.get(playerId);
    if (!p || p.removed || this.ended) return;
    this.inputLog.push([this.tick, p.idx, { sys: 'sync', consumables, bag }]);
    for (const id of Object.keys(p.consumables)) {
      p.consumables[id] = Math.max(0, (consumables[id] ?? 0) - (p.consumedSinceSave[id] ?? 0));
    }
    p.bag = bag.filter((id) => this.#wearable(p, id));
    for (const [type, id] of Object.entries(p.pendingEquip)) if (!p.bag.includes(id)) delete p.pendingEquip[type];
    this.#loadoutEvent(p);
  }

  removePlayer(playerId, reason = 'left') {
    const p = this.byId.get(playerId);
    if (!p || p.removed) return;
    this.inputLog.push([this.tick, p.idx, { sys: 'remove', reason }]);
    p.removed = true;
    p.alive = false;
    this.allies = this.allies.filter((a) => a.owner !== playerId);
    this.events.push({ type: 'playerRemoved', playerId, reason, save: this.#consumptionSave(p, `remove`) });
  }

  #applyInput(p, input) {
    this.inputLog.push([this.tick, p.idx, input]);
    if (input.move) p.move = { x: input.move.x, y: input.move.y };
    if (input.aim) p.aim = { x: input.aim.x, y: input.aim.y };
    if (typeof input.attack === 'boolean') p.attacking = input.attack;
    // amélioration de sort, choix d'équipement ou de voie : possibles même hors combat
    if (input.upgrade) this.#upgrade(p, input.upgrade);
    if (input.equip) this.#requestEquip(p, input.equip);
    if (input.path) this.#choosePath(p, input.path);
    if (input.drop) this.#dropLoot(p, input.drop);
    if (!p.alive) return; // hors combat : aucune action jusqu'à la fin de la salle
    if (input.skill && p.actions.length < 4) p.actions.push({ skill: input.skill });
    if (input.use && p.actions.length < 4) p.actions.push({ use: input.use });
  }

  #upgrade(p, slot) {
    const cls = this.data.classes[p.cls];
    if (!canUpgrade(p.skillRanks, slot, p.level, cls, this.rules)) return;
    p.skillRanks[slot]++;
    this.fx.push({ k: 'rankUp', id: p.playerId, x: r2(p.x), y: r2(p.y), s: slot });
  }

  /** Voie d'évolution choisie en partie (seulement pour un palier atteint et encore libre). */
  #choosePath(p, { t, id }) {
    const classDef = this.data.classes[p.cls];
    if (!(t < p.tier) || p.paths[t] || !pathDef(classDef, t, id)) return;
    p.paths[t] = id;
    this.#recalc(p);
    const def = pathDef(classDef, t, id);
    this.fx.push({ k: 'evolve', id: p.playerId, x: r2(p.x), y: r2(p.y), ev: t + 1 });
    this.events.push({ type: 'pathChosen', playerId: p.playerId, tier: t, path: id, name: def.name });
    this.#loadoutEvent(p);
  }

  /** Équiper un objet du sac : appliqué au début de la salle suivante (même objet une 2e fois = annuler). */
  #requestEquip(p, itemId) {
    const item = this.#item(itemId);
    if (!item || !this.#wearable(p, itemId) || !p.bag.includes(itemId)) return;
    if (p.pendingEquip[item.type] === itemId) delete p.pendingEquip[item.type];
    else p.pendingEquip[item.type] = itemId;
    this.#loadoutEvent(p);
  }

  #applyPendingEquip(p) {
    const changed = [];
    for (const type of EQUIP_TYPES) {
      const id = p.pendingEquip[type];
      if (!id) continue;
      const i = p.bag.indexOf(id);
      if (i === -1) continue;
      p.bag.splice(i, 1);
      if (p.equipment[type]) p.bag.push(p.equipment[type]);
      p.equipment[type] = id;
      changed.push(id);
    }
    p.pendingEquip = {};
    return changed;
  }

  /**
   * Butin reçu en partie : équipement dans le sac de donjon (capacité limitée, équipable à la salle suivante),
   * potions utilisables tout de suite. Retourne false si le sac est plein (objet laissé sur place).
   */
  #grantLoot(p, id) {
    const it = this.#item(id);
    if (!it) return false;
    if (EQUIP_TYPES.includes(it.type)) {
      if (p.runLoot.length >= p.packCap) {
        this.events.push({ type: 'packFull', playerId: p.playerId, itemId: id });
        return false;
      }
      p.runLoot.push(id);
      if (this.#wearable(p, id)) p.bag.push(id);
    } else if (it.type === 'consumable') p.consumables[id] = (p.consumables[id] ?? 0) + 1;
    p.totals.loot.push(id);
    return true;
  }

  /** Abandonne un objet trouvé pendant l'expédition pour libérer le sac (retiré aussi de l'inventaire sauvegardé). */
  #dropLoot(p, id) {
    const i = p.runLoot.indexOf(id);
    if (i === -1) return;
    p.runLoot.splice(i, 1);
    const b = p.bag.indexOf(id);
    if (b !== -1) p.bag.splice(b, 1);
    for (const [t, pid] of Object.entries(p.pendingEquip)) if (pid === id && !p.bag.includes(id)) delete p.pendingEquip[t];
    const j = p.totals.loot.indexOf(id);
    if (j !== -1) p.totals.loot.splice(j, 1);
    // gagné dans cette salle (coffre) : pas encore sauvegardé, il suffit de le retirer des gains en attente
    const k = p.extraLoot.indexOf(id);
    if (k !== -1) { p.extraLoot.splice(k, 1); this.events.push({ type: 'lootDropped', playerId: p.playerId, itemId: id }); this.#loadoutEvent(p); return; }
    this.events.push({
      type: 'lootDropped', playerId: p.playerId, itemId: id,
      save: { saveId: `${this.gameId}:drop${this.tick}:${p.playerId}:${id}`, cls: p.cls, xp: 0, gold: 0, loot: [], consumed: {}, discard: [id], skillRanks: { ...p.skillRanks }, paths: [...p.paths] },
    });
    this.#loadoutEvent(p);
  }

  // ------------------------------------------------------------------ salles

  /** Rang du portail en cours et ses multiplicateurs (puissance, butin). */
  get gate() {
    return this.rules.gates.def[this.room?.rank ?? 'D'];
  }

  #enterRoom(index, first = false, rank = 'D', mystery = null, floor = 0) {
    this.roomIndex = index;
    const isBoss = index >= this.roomsTotal;
    const ps = this.partyScale;
    const prevBiome = floor ? this.room?.biome : undefined;
    this.room = generateRoom(this.seed, index, this.data, isBoss, {
      rank, difficulty: this.difficulty, rooms: this.roomsTotal, event: mystery,
      eliteBonus: ps.elite, countMult: ps.count, bossRarity: ps.bossRarity, mysteryBonus: ps.mystery,
      floor, biome: prevBiome,
    });
    // étages : certaines salles descendent sur plusieurs niveaux reliés par un escalier
    this.floor = this.room.floor ?? 0;
    this.floors = this.room.floors ?? 1;
    this.stairsSince = -1;
    const M = this.rules.mystery?.events ?? {};
    this.event = this.room.event ? { id: this.room.event, wave: 0, waves: this.room.waves?.length ?? 0, escapeAt: null, done: false } : null;
    this.dungeon.rooms.push(this.room);
    if (!this.floor) this.path.push(rank);
    this.phase = 'fight';
    this.clearedAt = null;
    this.roomRewarded = false;
    this.enemies = [];
    this.boss = null;
    this.bossDef = null;
    this.projectiles = [];
    this.effects = [];
    this.allies = [];
    this.chests = (this.room.chests ?? []).map((c) => ({ ...c, opened: false }));
    const n = this.activePlayers().length;
    const gate = this.gate;
    this.factor = roomFactor(index, this.data) * gate.factor;
    this.coop = coopHpFactor(n, this.balance);
    for (const s of this.room.spawns) this.#spawnEnemy(s.type, s.x, s.y, this.factor, this.coop, false, { elite: s.elite, pack: s.pack, aggro: !!this.event && s.type === 'gobelinTresor' });
    if (this.event?.id === 'tresor') this.event.escapeAt = this.time + (M.tresor?.escapeAfter ?? 28);
    if (this.room.isBoss) {
      const def = this.data.enemies.bosses[this.room.boss];
      this.bossDef = def;
      const hp = Math.round(def.pv * gate.factor * this.coop * this.balance.multiplicateurPVEnnemis * this.tierScale.hp);
      this.boss = {
        id: 'boss', bid: this.room.boss, x: this.room.bossSpawn.x, y: this.room.bossSpawn.y, hp, maxHp: hp,
        attack: Math.round(def.attaque * Math.sqrt(gate.factor) * this.tierScale.attack), defense: def.defense, radius: def.radius, phase: 1, state: 'idle',
        next: this.#bossNext(def, 1), charge: null, lastHitBy: null, stunUntil: 0, slowUntil: 0, slow: 0, boss: true, aggro: true,
      };
    }

    let spawnIdx = 0;
    for (const p of this.players) {
      if (p.removed) continue;
      if (!first) {
        // montée de niveau et nouvel équipement pris en compte au début de la salle suivante
        const newLevel = levelForXp(p.xp, this.rules);
        const equipped = this.#applyPendingEquip(p);
        if (newLevel !== p.level || equipped.length) {
          if (newLevel !== p.level) this.fx.push({ k: 'lvl', id: p.playerId, x: r2(p.x), y: r2(p.y) });
          p.level = newLevel;
          // évolution du champion : ses sorts deviennent leur version supérieure, une voie est à choisir
          p.skills = resolveSkills(this.data.classes[p.cls], p.level);
          const tier = evolutionTier(p.level, this.rules);
          if (tier > p.tier) {
            p.tier = tier;
            p.title = evolutionTitle(this.data.classes[p.cls], p.level, this.rules);
            this.fx.push({ k: 'evolve', id: p.playerId, x: r2(p.x), y: r2(p.y), ev: tier });
            this.events.push({ type: 'evolved', playerId: p.playerId, tier, title: p.title, skills: p.skills.map((s) => s.name), choose: p.paths[tier - 1] ? null : tier - 1 });
          }
          this.#recalc(p);
        }
        if (equipped.length) {
          this.events.push({
            type: 'playerEquipped', playerId: p.playerId,
            save: { saveId: `${this.gameId}:equip${index}:${p.playerId}`, cls: p.cls, xp: 0, gold: 0, loot: [], consumed: {}, equip: equipped, skillRanks: { ...p.skillRanks }, paths: [...p.paths] },
          });
          this.#loadoutEvent(p);
        }
        if (p.alive) {
          p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(p.stats.maxHp * this.balance.soinEntreSalles));
        } else {
          p.alive = true;
          p.hp = Math.round(p.stats.maxHp * this.rules.coop.reviveRatio);
        }
      }
      const sp = this.room.playerSpawns[spawnIdx++ % this.room.playerSpawns.length];
      p.x = sp.x;
      p.y = sp.y;
      p.buffs.shield = 0;
      p.buffs.warcryUntil = 0;
      p.buffs.hasteUntil = 0;
      p.buffs.stealthUntil = 0;
      p.buffs.ambush = 0;
      p.buffs.slowUntil = 0;
      if (p.mods.shieldOnRoom) {
        p.buffs.shield = Math.round(p.stats.maxHp * p.mods.shieldOnRoom);
        p.buffs.shieldUntil = this.time + 12;
      }
      p.dash = null;
      p.spin = null;
    }
    if (first) for (const p of this.players) this.#loadoutEvent(p);
    this.events.push({ type: 'roomStarted', roomIndex: index, floor: this.floor, floors: this.floors, room: publicRoom(this.room), rank, path: [...this.path], total: this.roomsTotal + 1, tier: this.tier, event: this.room.event });
  }

  #spawnEnemy(type, x, y, factor, coop, summoned, { elite, pack = -1, aggro = false, summoner = null } = {}) {
    const t = this.data.enemies.types[type];
    const E = this.data.enemies.elites;
    const el = elite ? E.affixes[elite] : null;
    const T = this.tierScale;
    const hp = Math.round(t.pv * factor * coop * this.balance.multiplicateurPVEnnemis * T.hp * (el ? E.hpMult * (el.hp ?? 1) : 1));
    const reward = (el ? E.rewardMult : 1) * (summoned ? 0.5 : 1) * T.reward;
    const e = {
      id: `e${this.nextId++}`, type, behavior: t.behavior, x, y, hp, maxHp: hp,
      attack: Math.round(t.attaque * factor * T.attack * (el ? E.attackMult : 1)), defense: t.defense + (el?.defense ?? 0), range: t.range,
      cadence: t.cadence * (el?.cadence ?? 1), speed: t.speed * (el?.speed ?? 1), radius: r2(t.radius * (el ? E.radiusMult : 1)),
      ready: this.time + 0.5 + this.rng.next() * t.cadence,
      xp: t.xp * factor * reward, gold: t.or * factor * reward, summoned, lastHitBy: null, stunUntil: 0, slowUntil: 0, slow: 0,
      elite: elite ?? null, pack, aggro: aggro || summoned, summoner, state: null, stateUntil: 0,
      nextCharge: this.time + 2 + this.rng.next() * 2, nextBlink: this.time + 1.5 + this.rng.next() * 2,
      lifesteal: el?.lifesteal ?? 0, slowOnHit: el?.slowOnHit ?? t.slowOnHit ?? 0, deathBlast: el?.deathBlast ?? 0, blastMult: el?.blastMult ?? 1,
      regen: t.regen ?? 0, burn: null,
      iq: this.#enemyIq(t, !!elite), flank: this.nextId % 2 ? 1 : -1, nextDodge: 0, dodge: null, tauntBy: null, tauntUntil: 0,
    };
    this.enemies.push(e);
    return e;
  }

  #roomCleared() {
    const isBoss = this.room.isBoss;
    const first = !this.roomRewarded; // une mimique réveillée après coup ne redonne pas le butin de la salle
    this.roomRewarded = true;
    const gate = this.gate;
    const factor = this.factor;
    const context = isBoss ? 'boss' : 'salle';
    const lastFloor = this.floor >= this.floors - 1;
    const rewards = {};
    const rareMult = this.balance.multiplicateurButinRare * gate.loot * this.tierScale.loot * this.partyScale.loot;
    for (const p of this.activePlayers()) {
      const bonusXp = first && !isBoss ? this.rules.progression.roomBonusXp * factor * this.tierScale.reward * this.balance.multiplicateurXP * (1 + (p.mods.xp ?? 0)) : 0;
      const xp = Math.round(p.pending.xp + bonusXp);
      const gold = Math.round(p.pending.gold);
      let loot = [];
      let materials = [];
      const pm = rareMult * (1 + (p.mods.lootQuality ?? 0)) * (this.floors > 1 ? this.rules.dungeon.floors?.lootMult ?? 1 : 1);
      if (first) {
        const lootRng = createRng(deriveSeed(this.seed, 'loot', this.roomIndex, p.idx, ...(this.floor ? [this.floor] : []))); // indice : rejeu possible même anonymisé
        loot = rollLoot(lootRng, this.data, p.cls, context, pm, p.level);
        if (isBoss) {
          // butin supplémentaire selon la rareté du boss (relique garantie pour les boss mythiques et légendaires)
          const bl = this.data.enemies.bossRarities.loot[this.bossDef.rarity] ?? {};
          for (let i = 0; i < (bl.rolls ?? 0); i++) loot.push(rollItem(lootRng, this.data, p.cls, 'boss', pm * (bl.rare ?? 1), { forceEquipment: true, minRarity: 'rare', level: p.level }));
          if (lootRng.chance(bl.relic ?? 0)) loot.push(rollRelic(lootRng, this.data, bl.relicMin ?? 'rare', pm * (bl.rare ?? 1)));
          if (lootRng.chance(bl.destin ?? 0)) loot.push(this.rules.dons?.rerollItem ?? 'pierre-destin');
          // objet unique propre à ce boss
          const ud = this.bossDef.uniqueDrop;
          if (ud && lootRng.chance(ud.chance * (1 + (p.mods.uniqueDrop ?? 0)) * this.tierScale.loot)) loot.push(ud.item);
        } else if (lootRng.chance((this.rules.loot.relicChance?.salle ?? 0) * gate.loot)) {
          loot.push(rollRelic(lootRng, this.data, 'commun', pm));
        }
        materials = rollMaterials(createRng(deriveSeed(this.seed, 'mat', this.roomIndex, p.idx, ...(this.floor ? [this.floor] : []))), this.data, context, gate.loot, this.tier);
      }
      p.xp += xp;
      p.totals.xp += xp;
      p.totals.gold += gold;
      p.totals.materials.push(...materials);
      // l'équipement gagné rejoint le sac de donjon (s'il reste de la place) : équipable à la salle suivante
      const kept = [];
      for (const id of loot) {
        const it = this.#item(id);
        if (it?.type === 'material') { materials.push(id); p.totals.materials.push(id); continue; }
        if (this.#grantLoot(p, id)) kept.push(id);
      }
      const all = [...p.extraLoot, ...kept];
      p.extraLoot = [];
      const R = this.rules.dons?.resonance ?? {};
      const resonance = first ? (isBoss ? R.boss ?? 0 : lastFloor ? R.room ?? 0 : R.floor ?? 0) + (this.room.event ? R.mystery ?? 0 : 0) : 0;
      rewards[p.playerId] = {
        saveId: `${this.gameId}:room${this.roomIndex}${this.floor ? `f${this.floor}` : ''}${first ? '' : `b${this.tick}`}:${p.playerId}`,
        cls: p.cls, xp, gold, loot: all, materials, consumed: p.consumedSinceSave, skillRanks: { ...p.skillRanks }, paths: [...p.paths],
        ...(resonance ? { resonance } : {}),
      };
      p.pending = { xp: 0, gold: 0 };
      p.consumedSinceSave = {};
    }
    for (const p of this.activePlayers()) this.#loadoutEvent(p);
    if (first) {
      if (isBoss) this.bossKilled = true;
      else if (lastFloor) this.roomsCleared++;
    }
    this.events.push({ type: 'roomCleared', roomIndex: this.roomIndex, floor: this.floor, floors: this.floors, stairs: !lastFloor, isBoss, rank: this.room.rank, rewards, bonus: !first, event: this.room.event });
    // arène du Système terminée : un coffre mystère apparaît au centre
    if (first && this.event?.id === 'arene') {
      this.chests.push({ id: `m${this.roomIndex}`, x: this.room.width / 2, y: this.room.height / 2, kind: 'mystere', opened: false });
      this.events.push({ type: 'mystery', event: 'arene', state: 'won' });
    }
    if (this.event?.id === 'sanctuaire' && first) this.events.push({ type: 'mystery', event: 'sanctuaire', state: 'won' });
    if (isBoss) {
      this.#end(true);
    } else {
      // étage intermédiaire : l'escalier s'ouvre ; dernier étage : les portails
      this.phase = lastFloor ? 'cleared' : 'stairs';
      this.clearedAt = this.tick;
      this.projectiles = this.projectiles.filter((pr) => pr.from === 'player');
      this.effects = this.effects.filter((ef) => !HOSTILE.has(ef.kind));
    }
  }

  #consumptionSave(p, tag) {
    const save = {
      saveId: `${this.gameId}:${tag}:${p.playerId}`, cls: p.cls, xp: 0, gold: 0, loot: [], consumed: p.consumedSinceSave,
      skillRanks: { ...p.skillRanks }, paths: [...p.paths],
    };
    p.consumedSinceSave = {};
    return save;
  }

  #end(success, reason = success ? 'victory' : 'defeat') {
    if (this.ended) return;
    this.ended = true;
    this.phase = 'ended';
    const durationSeconds = Math.round(this.time);
    const players = this.players.map((p) => {
      const score = computeScore({ kills: p.kills, roomsCleared: this.roomsCleared, bossKilled: this.bossKilled, durationSeconds }, this.rules);
      return {
        playerId: p.playerId, pseudo: p.pseudo, cls: p.cls, kills: p.kills, score,
        xp: p.totals.xp, gold: p.totals.gold, loot: p.totals.loot, materials: p.totals.materials,
        levelBefore: p.levelStart, levelAfter: levelForXp(p.xp, this.rules),
        paths: [...p.paths], blessings: p.blessings.map((b) => b.id),
        removed: p.removed,
        finalSave: { ...this.#consumptionSave(p, 'end'), score, gameEnded: true, ...(this.bossKilled ? { tierCleared: this.tier } : {}) },
      };
    });
    this.result = {
      gameId: this.gameId, seed: this.seed, difficulty: this.difficulty, tier: this.tier, partySize: this.partySize, path: [...this.path], boss: this.room.isBoss ? this.room.boss : null,
      success, reason, durationSeconds, roomsCleared: this.roomsCleared, bossKilled: this.bossKilled, ticks: this.tick, players,
    };
    this.events.push({ type: 'gameEnded', result: this.result });
  }

  // ------------------------------------------------------------------ boucle

  step() {
    if (this.ended) return this.#flush();
    // 1. intentions
    for (const p of this.players) {
      const inp = this.pendingInputs.get(p.playerId);
      if (inp) this.#applyInput(p, inp);
    }
    this.pendingInputs.clear();

    // 2. déconnexions longues : retrait après 60 s
    const window = this.rules.coop.reconnectWindowSeconds * this.rules.simulation.tickRate;
    for (const p of this.players) {
      if (!p.removed && !p.connected && this.tick - p.disconnectedAt >= window) this.removePlayer(p.playerId, 'timeout');
    }
    if (this.activePlayers().length === 0) {
      this.#end(false, 'abandon');
      return this.#flush();
    }

    // 3. joueurs (ils traversent les monstres en les poussant), invocations et coffres
    for (const p of this.players) if (p.alive && !p.removed) this.#updatePlayer(p);
    this.#updateAllies();
    this.#pushEnemies();
    this.#updateChests();

    // 4. ennemis + boss (un joueur furtif n'est pas pris pour cible)
    if (this.phase === 'fight') {
      const targets = this.players.filter((p) => p.alive && !p.removed && p.buffs.stealthUntil <= this.time);
      if (targets.length) {
        this.field = flowField(this.room, targets);
        for (const e of [...this.enemies]) this.#updateEnemy(e, targets);
        if (this.boss) this.#updateBoss(targets);
      }
      this.#separateEnemies();
      this.#pushEnemies();
    }
    this.#updateBurns();
    this.#unstick();

    // 5. projectiles et effets différés
    this.#updateProjectiles();
    this.#updateEffects();

    // 6. morts et récompenses
    this.#collectDeaths();

    // 7. fin de salle / transition / échec
    if (this.phase === 'fight' && this.event?.id === 'tresor' && !this.event.done && this.time >= this.event.escapeAt) {
      // le gobelin du trésor s'échappe dans un portail
      const g = this.enemies.find((e) => e.type === 'gobelinTresor');
      if (g) { g.escaped = true; g.hp = 0; }
      this.event.done = true;
    }
    if (this.phase === 'fight' && this.enemies.length === 0 && this.event?.id === 'arene' && this.event.wave < this.event.waves - 1) {
      this.event.wave++;
      for (const sp of this.room.waves[this.event.wave]) this.#spawnEnemy(sp.type, sp.x, sp.y, this.factor * (1 + 0.1 * this.event.wave), this.coop, false, { elite: sp.elite, pack: sp.pack, aggro: true });
      this.fx.push({ k: 'roar', x: r2(this.room.width / 2), y: r2(this.room.height / 2), small: 1 });
      this.events.push({ type: 'mystery', event: 'arene', state: 'wave', wave: this.event.wave + 1, waves: this.event.waves });
    } else if (this.phase === 'fight' && this.enemies.length === 0 && (!this.boss || this.boss.hp <= 0)) {
      this.#roomCleared();
    } else if (this.phase === 'stairs') {
      // descente : un joueur reste sur l'escalier, ou le délai expire
      const F = this.rules.dungeon.floors ?? {};
      const st = this.room.stairs;
      const on = st && this.players.some((p) => p.alive && !p.removed && Math.hypot(p.x - st.x, p.y - st.y) <= 1.3);
      if (!on) this.stairsSince = -1;
      else if (this.stairsSince < 0) this.stairsSince = this.tick;
      const held = this.stairsSince >= 0 && (this.tick - this.stairsSince) * this.dt >= (F.holdSeconds ?? 1);
      const waited = (this.tick - this.clearedAt) * this.dt >= (F.waitSeconds ?? 20);
      if (held || waited) {
        this.events.push({ type: 'floorDescend', roomIndex: this.roomIndex, floor: this.floor + 1, floors: this.floors });
        this.#enterRoom(this.roomIndex, false, this.room.rank, null, this.floor + 1);
      }
    } else if (this.phase === 'cleared') {
      // vote : tous les joueurs devant le même portail ; sinon, au bout du délai, le plus choisi (ou le plus facile)
      // un vote compte après 1 s passée devant le portail (pas de choix involontaire en fin de combat)
      const alive = this.players.filter((p) => p.alive && !p.removed && p.connected);
      const hold = Math.round((this.rules.simulation.doorHoldSeconds ?? 1) / this.dt);
      for (const p of this.players) {
        const v = this.#doorOf(p);
        if (v !== p.doorVote) { p.doorVote = v; p.doorSince = this.tick; }
      }
      const votes = alive.map((p) => (p.doorVote >= 0 && this.tick - p.doorSince >= hold ? p.doorVote : -1));
      const unanimous = alive.length > 0 && votes.every((v) => v >= 0 && v === votes[0]);
      const waited = (this.tick - this.clearedAt) * this.dt >= this.rules.simulation.doorWaitSeconds;
      if (unanimous || waited) {
        let pick = unanimous ? votes[0] : 0;
        if (!unanimous) {
          const count = this.room.doors.map((_, i) => votes.filter((v) => v === i).length);
          pick = count.indexOf(Math.max(...count));
        }
        const door = this.room.doors[pick] ?? this.room.doors[0];
        for (const p of this.players) p.doorVote = -1;
        this.events.push({ type: 'gateChosen', roomIndex: this.roomIndex, rank: door.rank, boss: door.boss, mystery: door.mystery ?? null });
        this.#enterRoom(this.roomIndex + 1, false, door.rank, door.mystery ?? null);
      }
    }
    if (!this.ended && this.phase === 'fight' && this.activePlayers().every((p) => !p.alive)) {
      this.#end(false, 'defeat');
    }
    this.tick++;
    return this.#flush();
  }

  #flush() {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** Indice du portail devant lequel se tient le joueur, ou -1. */
  #doorOf(p) {
    if (!p.alive || p.x < this.room.width - 2) return -1;
    return this.room.doors.findIndex((d) => p.y >= d.y - 0.6 && p.y <= d.y + d.h + 0.6);
  }

  // ------------------------------------------------------------------ coffres

  #updateChests() {
    if (!this.chests.length) return;
    const r = this.rules.chests.openRadius;
    for (const c of this.chests) {
      if (c.opened || (c.locked && this.phase === 'fight')) continue;
      const p = this.players.find((q) => q.alive && !q.removed && dist(q, c) <= r);
      if (p) this.#openChest(c, p);
    }
  }

  #openChest(c, opener) {
    c.opened = true;
    if (c.mimic) {
      // piège : le coffre était une mimique
      const e = this.#spawnEnemy('mimique', c.x, c.y, this.factor, this.coop, false, { aggro: true });
      e.ready = this.time + 0.8;
      if (this.phase === 'cleared' || this.phase === 'stairs') this.phase = 'fight';
      this.fx.push({ k: 'mimic', x: r2(c.x), y: r2(c.y) });
      this.events.push({ type: 'chestOpened', chestId: c.id, kind: c.kind, by: opener.playerId, mimic: true, gains: {} });
      return;
    }
    const kind = this.rules.chests.kinds[c.kind];
    const baseMult = (kind.rare ?? 1) * this.gate.loot * this.balance.multiplicateurButinRare * this.tierScale.loot * this.partyScale.loot;
    const gains = {};
    for (const p of this.activePlayers()) {
      const rareMult = baseMult * (1 + (p.mods.lootQuality ?? 0));
      const rng = createRng(deriveSeed(this.seed, 'chest', c.id, p.idx));
      const gold = Math.round(rng.int(kind.gold[0], kind.gold[1]) * this.gate.loot * this.tierScale.reward * (1 + (p.mods.gold ?? 0)));
      p.pending.gold += gold;
      const loot = [];
      if (rng.chance(kind.item ?? 0)) loot.push(rollItem(rng, this.data, p.cls, 'salle', rareMult, kind.minRarity ? { forceEquipment: true, minRarity: kind.minRarity, level: p.level } : { level: p.level }));
      if (rng.chance(kind.relic ?? 0)) loot.push(rollRelic(rng, this.data, kind.relicMin ?? 'commun', rareMult));
      if (kind.unique && rng.chance(Math.min(1, kind.unique * (1 + (p.mods.uniqueDrop ?? 0))))) {
        const u = rollUnique(rng, this.data, p.cls, p.level);
        if (u) loot.push(u);
      }
      if (kind.destin && rng.chance(kind.destin)) loot.push(this.rules.dons?.rerollItem ?? 'pierre-destin');
      for (const id of [...loot]) {
        if (this.#item(id)?.type === 'material') { p.extraLoot.push(id); p.totals.materials.push(id); continue; }
        if (this.#grantLoot(p, id)) p.extraLoot.push(id);
        else loot.splice(loot.indexOf(id), 1);
      }
      let blessing = null;
      if (kind.blessing) {
        const owned = new Set(p.blessings.map((b) => b.id));
        const pool = this.rules.blessings.filter((b) => !owned.has(b.id));
        if (pool.length) {
          blessing = rng.pick(pool);
          p.blessings.push(blessing);
          this.#recalc(p);
        }
      }
      gains[p.playerId] = { gold, loot, blessing: blessing?.id ?? null };
      if (loot.length || blessing) this.#loadoutEvent(p);
    }
    this.fx.push({ k: 'chest', x: r2(c.x), y: r2(c.y), c: c.kind });
    this.events.push({ type: 'chestOpened', chestId: c.id, kind: c.kind, by: opener.playerId, gains });
  }

  // ------------------------------------------------------------------ joueur

  #attackValue(p) {
    let a = p.stats.attack * (p.buffs.elixirUntil > this.time ? 1 + this.#item('elixir-force').effect.ratio : 1);
    const m = p.mods;
    // bonus conditionnels des dons et objets (loup solitaire, meute, berserk, élan)
    if (m.lone || m.pack) {
      const near = this.#alliesNear(p, 7);
      if (m.lone && near === 0) a *= 1 + m.lone;
      if (m.pack) a *= 1 + m.pack * Math.min(3, near);
    }
    if (m.lowHpAtk && p.hp < p.stats.maxHp * 0.5) a *= 1 + m.lowHpAtk;
    if (m.momentum && p.momentum.until > this.time) a *= 1 + m.momentum * p.momentum.stacks;
    return a;
  }

  /** Nombre d'alliés vivants à moins de r cases. */
  #alliesNear(p, r) {
    let n = 0;
    for (const q of this.players) if (q !== p && q.alive && !q.removed && dist(p, q) <= r) n++;
    return n;
  }

  #item(id) {
    return this.data.itemsById.get(id);
  }

  #aimDir(p) {
    const d = normalize(p.aim.x - p.x, p.aim.y - p.y);
    if (d.x === 0 && d.y === 0) return p.facing;
    return d;
  }

  #updatePlayer(p) {
    // envol : insensible aux ralentissements ; élan : plus rapide après chaque élimination
    const slowed = p.buffs.slowUntil > this.time && !p.mods.flight ? 1 - p.buffs.slow : 1;
    const rush = p.mods.momentum && p.momentum.until > this.time ? 1 + p.mods.momentum * p.momentum.stacks * 0.5 : 1;
    const speed = p.stats.speed * slowed * rush;
    p.facing = this.#aimDir(p);
    if (p.buffs.shieldUntil <= this.time) p.buffs.shield = 0;
    if (p.mods.regen && p.hp < p.stats.maxHp) this.#heal(p, p.stats.maxHp * p.mods.regen * this.dt);
    if (p.mods.allyRegen) { // aura de soin : alliés à moins de 6 cases
      for (const q of this.players) if (q !== p && q.alive && !q.removed && q.hp < q.stats.maxHp && dist(p, q) <= 6) this.#heal(q, q.stats.maxHp * p.mods.allyRegen * this.dt);
    }
    if (p.dash) {
      this.#updateDash(p);
      return; // pendant une charge ou une roulade : ni déplacement libre ni attaque
    }
    const mv = p.connected ? p.move : { x: 0, y: 0 };
    if (mv.x || mv.y) {
      moveCircle(this.room, p, mv.x * speed * this.dt, mv.y * speed * this.dt, this.rules.player.radius);
    }

    const cls = this.data.classes[p.cls];
    for (const a of p.actions.splice(0)) {
      if (a.use) this.#useConsumable(p, a.use);
      if (a.skill) this.#useSkill(p, cls, a.skill);
      if (p.dash) return;
    }
    if (p.spin) {
      this.#updateSpin(p);
      return; // le tourbillon remplace l'attaque de base
    }
    if (p.attacking && p.connected && this.time >= p.ready.basic) {
      const haste = p.buffs.hasteUntil > this.time ? 1 - p.buffs.haste : 1;
      p.ready.basic = this.time + cls.basicAttack.cadence * haste * (1 - (p.mods.atkSpeed ?? 0));
      this.#basicAttack(p, cls.basicAttack);
    }
  }

  #useConsumable(p, itemId) {
    const item = this.#item(itemId);
    if (!item || item.type !== 'consumable' || (p.consumables[itemId] ?? 0) <= 0) return;
    if (item.effect.kind === 'heal') {
      if (this.time < p.ready.potion || p.mods.noPotion) return; // don « Vampire » : les potions n'ont aucun effet
      p.ready.potion = this.time + item.effect.cooldown;
      p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(p.stats.maxHp * item.effect.ratio * (1 + (p.mods.potionPower ?? 0))));
      this.fx.push({ k: 'heal', id: p.playerId, x: r2(p.x), y: r2(p.y) });
    } else if (item.effect.kind === 'attackBuff') {
      p.buffs.elixirUntil = this.time + item.effect.duration;
      this.fx.push({ k: 'buff', id: p.playerId, x: r2(p.x), y: r2(p.y) });
    }
    p.consumables[itemId]--;
    p.consumedSinceSave[itemId] = (p.consumedSinceSave[itemId] ?? 0) + 1;
  }

  /** n = 1..4 (q, w, e, r), 5 = compétence d'arme (arme d'une autre classe). Un sort de rang 0 n'est pas appris. */
  #useSkill(p, cls, n) {
    const slot = n === 5 ? 'x' : SLOTS[n - 1];
    const skill = n === 5 ? p.wskill : slot && p.skills.find((s) => s.slot === slot);
    const rank = n === 5 ? p.wskill?.rank ?? 0 : p.skillRanks[slot] ?? 0;
    if (!skill || rank < 1) return;
    if (this.time < p.ready[slot]) return;
    const v = (key) => skillValue(skill, key, rank);
    p.ready[slot] = this.time + v('cooldown') * (1 - (p.mods.cdr ?? 0));
    // écho : le sort se recharge parfois instantanément
    if (p.mods.echo && this.rng.next() < p.mods.echo) {
      p.ready[slot] = this.time + 0.3;
      this.fx.push({ k: 'echo', id: p.playerId, x: r2(p.x), y: r2(p.y) });
    }
    const dir = this.#aimDir(p);
    const a = r2(Math.atan2(dir.y, dir.x));
    const id = p.playerId;
    const ev = skill.tier;
    // éventail de n directions autour de la visée (sorts évolués à plusieurs projectiles)
    const fan = (count, spreadDeg) => {
      const base = Math.atan2(dir.y, dir.x);
      return Array.from({ length: count }, (_, i) => {
        const ang = base + (count > 1 ? (i - (count - 1) / 2) * (spreadDeg / (count - 1)) * DEG : 0);
        return { x: Math.cos(ang), y: Math.sin(ang) };
      });
    };
    switch (skill.type) {
      case 'arc': {
        for (const t of this.#targetsInArc(p, dir, skill.range, skill.arc)) {
          this.#hitEnemy(p, t, v('multiplier'));
          if (skill.stun) this.#stunEnemy(t, v('stun'));
        }
        this.fx.push({ k: 'slash', id, x: r2(p.x), y: r2(p.y), a, r: skill.range, w: skill.arc, big: 1, ev });
        break;
      }
      case 'groupBuff':
        for (const q of this.players) {
          if (!q.alive || q.removed) continue;
          q.buffs.warcryUntil = this.time + v('duration');
          q.buffs.warcryRed = v('damageReduction');
          if (skill.heal) {
            q.hp = Math.min(q.stats.maxHp, q.hp + Math.round(q.stats.maxHp * skill.heal));
            this.fx.push({ k: 'heal', id: q.playerId, x: r2(q.x), y: r2(q.y) });
          }
        }
        if (skill.shoutRadius) {
          for (const e of this.#allTargets()) if (dist(p, e) <= skill.shoutRadius + e.radius) this.#stunEnemy(e, skill.shoutStun);
        }
        this.fx.push({ k: 'warcry', id, x: r2(p.x), y: r2(p.y), ev });
        break;
      case 'shield':
        for (const q of skill.group ? this.players : [p]) {
          if (!q.alive || q.removed) continue;
          q.buffs.shield = Math.round(q.stats.maxHp * v('absorbRatio'));
          q.buffs.shieldUntil = this.time + v('duration');
          this.fx.push({ k: 'shield', id: q.playerId, x: r2(q.x), y: r2(q.y), ev });
        }
        break;
      case 'explosive': {
        const target = this.#clampAim(p, skill.range);
        const d = dist(p, target);
        for (const fd of fan(skill.count ?? 1, skill.spread ?? 0)) {
          this.#spawnProjectile(p, fd, skill.speed, Math.max(0.5, d), v('multiplier'), 'fireball', { radius: skill.radius, ev });
        }
        this.fx.push({ k: 'cast', id, a, c: 'fire', ev });
        break;
      }
      case 'piercing':
        for (const fd of fan(skill.count ?? 1, skill.spread ?? 0)) {
          this.#spawnProjectile(p, fd, skill.speed, skill.range, v('multiplier'), skill.proj ?? 'pierce', { pierce: true, ev });
        }
        this.fx.push({ k: 'cast', id, a, c: skill.proj ?? 'bow', ev });
        break;
      case 'rain': {
        const target = this.#clampAim(p, skill.range);
        const every = Math.round(skill.interval / this.dt);
        for (let i = 0; i < skill.impacts; i++) {
          // orage : les impacts se dispersent dans la zone (déterministe)
          const off = skill.fx === 'storm' && i > 0 ? { x: (this.rng.next() - 0.5) * skill.radius * 1.2, y: (this.rng.next() - 0.5) * skill.radius * 1.2 } : { x: 0, y: 0 };
          this.effects.push({ kind: 'rain', x: target.x + off.x, y: target.y + off.y, radius: skill.fx === 'storm' ? skill.radius * 0.6 : skill.radius, at: this.tick + 4 + i * every, owner: id, mult: v('multiplier'), fx: skill.fx });
        }
        this.fx.push({ k: 'cast', id, a, c: skill.fx === 'storm' ? 'storm' : 'sky' });
        break;
      }
      case 'chain': {
        // éclair : la cible la plus proche du point visé, puis rebonds sur les ennemis voisins
        const aimPt = this.#clampAim(p, skill.range);
        const all = this.#allTargets().filter((e) => dist(p, e) <= skill.range + e.radius && lineOfSight(this.room, p.x, p.y, e.x, e.y));
        let cur = null;
        let bd = Infinity;
        for (const e of all) { const d = dist(aimPt, e); if (d < bd) { bd = d; cur = e; } }
        const pts = [[r2(p.x), r2(p.y)]];
        const hit = new Set();
        let mult = v('multiplier');
        const jumps = v('jumps') ?? 0;
        for (let j = 0; cur && j <= jumps; j++) {
          hit.add(cur.id);
          this.#hitEnemy(p, cur, mult);
          if (skill.stun) this.#stunEnemy(cur, skill.stun);
          pts.push([r2(cur.x), r2(cur.y)]);
          mult *= 0.85;
          let next = null;
          let nd = Infinity;
          for (const e of this.#allTargets()) {
            if (hit.has(e.id)) continue;
            const d = dist(cur, e);
            if (d <= skill.jumpRange + e.radius && d < nd) { nd = d; next = e; }
          }
          cur = next;
        }
        if (pts.length === 1) pts.push([r2(aimPt.x), r2(aimPt.y)]);
        this.fx.push({ k: 'chain', id, pts, ev });
        break;
      }
      case 'taunt': {
        // provocation : les ennemis proches attaquent le lanceur, qui encaisse mieux (et renvoie les coups évolué)
        const dur = v('duration');
        p.taunt = { until: this.time + dur, red: v('reduction'), thorns: skill.thorns ?? 0 };
        for (const e of this.#allTargets()) {
          if (dist(p, e) > skill.radius + e.radius) continue;
          e.tauntBy = p.playerId;
          e.tauntUntil = this.time + (e.boss ? dur / 2 : dur);
          if (!e.boss) this.#aggroPack(e);
        }
        this.fx.push({ k: 'taunt', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      }
      case 'blink': {
        // transfert : téléportation au point visé (place libre la plus proche sur le trajet), onde de givre à l'arrivée
        const target = this.#clampAim(p, skill.range);
        const from = [r2(p.x), r2(p.y)];
        const d0 = dist(p, target);
        const dirB = normalize(target.x - p.x, target.y - p.y);
        for (let t = d0; t >= 0; t -= 0.25) {
          const x = p.x + dirB.x * t;
          const y = p.y + dirB.y * t;
          if (!circleBlocked(this.room, x, y, this.rules.player.radius)) { p.x = x; p.y = y; break; }
        }
        for (const e of this.#allTargets()) {
          if (dist(p, e) > skill.radius + e.radius) continue;
          this.#hitEnemy(p, e, v('multiplier'));
          if (skill.freeze) this.#stunEnemy(e, skill.freeze);
          this.#slowEnemy(e, skill.slow, v('slowDuration'));
        }
        this.fx.push({ k: 'blinkP', id, x: r2(p.x), y: r2(p.y), from, r: skill.radius, ev });
        break;
      }
      case 'dash': {
        const target = this.#clampAim(p, skill.range);
        const len = dist(p, target);
        p.dash = { dx: dir.x, dy: dir.y, remaining: Math.max(1, len), speed: skill.speed, kind: 'charge', hit: new Set(), mult: v('multiplier'), stun: v('stun'), hitRadius: skill.hitRadius, endRadius: skill.endRadius ?? 0 };
        this.fx.push({ k: 'dash', id, x: r2(p.x), y: r2(p.y), a, c: 'charge' });
        break;
      }
      case 'roll': {
        // vers le déplacement en cours, sinon vers l'arrière (dos à la visée)
        const m = normalize(p.move.x, p.move.y);
        const rd = m.x || m.y ? m : { x: -dir.x, y: -dir.y };
        p.dash = { dx: rd.x, dy: rd.y, remaining: skill.range, speed: skill.speed, kind: 'roll' };
        p.buffs.hasteUntil = this.time + v('hasteDuration') + skill.range / skill.speed;
        p.buffs.haste = skill.haste;
        p.ready.basic = Math.min(p.ready.basic, this.time);
        this.fx.push({ k: 'dash', id, x: r2(p.x), y: r2(p.y), a: r2(Math.atan2(rd.y, rd.x)), c: 'roll' });
        break;
      }
      case 'spin':
        p.spin = { until: this.time + v('duration'), next: this.time, every: skill.tickEvery, radius: skill.radius, mult: v('multiplier') };
        this.fx.push({ k: 'spinStart', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      case 'frostNova': {
        for (const e of this.#allTargets()) {
          if (dist(p, e) > skill.radius + e.radius) continue;
          this.#hitEnemy(p, e, v('multiplier'));
          if (skill.freeze) this.#stunEnemy(e, skill.freeze);
          this.#slowEnemy(e, skill.slow, v('slowDuration') + (skill.freeze ?? 0));
        }
        this.fx.push({ k: 'frost', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      }
      case 'meteor': {
        const target = this.#clampAim(p, skill.range);
        const n = skill.count ?? 1;
        for (let i = 0; i < n; i++) {
          // 1er météore au centre, les suivants en couronne, décalés de 0,25 s
          const ang = (i / Math.max(1, n - 1)) * Math.PI * 2;
          const off = i === 0 ? 0 : skill.radius * 0.9;
          const x = Math.min(this.room.width - 0.5, Math.max(0.5, target.x + Math.cos(ang) * off));
          const y = Math.min(this.room.height - 0.5, Math.max(0.5, target.y + Math.sin(ang) * off));
          const delay = skill.delay + i * 0.25;
          this.effects.push({ kind: 'meteor', x, y, radius: skill.radius, at: this.tick + Math.round(delay / this.dt), owner: id, mult: v('multiplier'), total: delay, ev });
        }
        this.fx.push({ k: 'cast', id, a, c: 'meteor', ev });
        break;
      }
      case 'volley': {
        const waves = skill.waves ?? 1;
        for (let w = 0; w < waves; w++) {
          this.effects.push({ kind: 'volley', at: this.tick + w * 5, owner: id, dir: { ...dir }, n: v('arrows'), spread: skill.spread, speed: skill.speed, range: skill.range, mult: v('multiplier'), ev });
        }
        this.fx.push({ k: 'cast', id, a, c: 'volley', ev });
        break;
      }
      case 'stealth': {
        const dur = v('duration');
        p.buffs.stealthUntil = this.time + dur;
        p.buffs.ambush = v('ambush');
        p.buffs.ambushRadius = skill.ambushRadius ?? 0;
        p.buffs.hasteUntil = this.time + dur + 1;
        p.buffs.haste = skill.haste;
        if (skill.heal) p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(p.stats.maxHp * skill.heal));
        this.fx.push({ k: 'stealth', id, x: r2(p.x), y: r2(p.y), ev });
        break;
      }
      case 'flurry': {
        const pts = [[r2(p.x), r2(p.y)]];
        const victims = this.#allTargets().filter((e) => dist(p, e) <= skill.range + e.radius)
          .sort((a1, b1) => dist(p, a1) - dist(p, b1)).slice(0, skill.targets);
        let last = null;
        for (const e of victims) {
          const low = e.hp / e.maxHp < skill.executeAt;
          this.#hitEnemy(p, e, v('multiplier') * (low ? 1 + skill.execute : 1));
          pts.push([r2(e.x), r2(e.y)]);
          last = e;
        }
        if (last) { // réapparaît derrière la dernière cible, si la place est libre
          const d = normalize(last.x - p.x, last.y - p.y);
          const nx = last.x + d.x * (last.radius + 0.4);
          const ny = last.y + d.y * (last.radius + 0.4);
          if (!circleBlocked(this.room, nx, ny, this.rules.player.radius)) { p.x = nx; p.y = ny; }
        }
        this.fx.push({ k: 'flurry', id, pts, ev });
        break;
      }
      case 'drain': {
        let dealt = 0;
        for (const e of this.#allTargets()) {
          if (dist(p, e) > skill.radius + e.radius) continue;
          dealt += this.#damageEnemy(e, this.#attackValue(p), v('multiplier'), p.playerId);
          if (skill.slow) this.#slowEnemy(e, skill.slow, 2);
        }
        if (dealt > 0) p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(dealt * skill.lifesteal));
        this.fx.push({ k: 'drain', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      }
      case 'summon':
        this.#summon(p, skill.kind, v('count') + (p.mods.summon ?? 0), v('duration'), v('multiplier'));
        this.fx.push({ k: 'arise', id, x: r2(p.x), y: r2(p.y), ev });
        break;
      case 'domain': {
        for (const e of this.#allTargets()) if (dist(p, e) <= skill.radius + e.radius) this.#stunEnemy(e, v('fear'));
        this.#summon(p, skill.kind, v('count') + (p.mods.summon ?? 0), v('duration'), v('multiplier'));
        this.fx.push({ k: 'domain', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ invocations (ombres)

  #summon(p, kind, count, duration, mult) {
    const def = this.rules.summons[kind];
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
      let x = p.x + Math.cos(ang) * 1.1;
      let y = p.y + Math.sin(ang) * 1.1;
      if (circleBlocked(this.room, x, y, def.radius)) { x = p.x; y = p.y; }
      this.allies.push({
        id: `a${this.nextId++}`, owner: p.playerId, kind, x, y, radius: def.radius, speed: def.speed, range: def.range,
        cadence: def.cadence, arc: def.arc ?? 0, mult, until: this.time + duration, ready: this.time + 0.4, f: 0, swing: 0,
      });
    }
    // au plus 10 ombres par joueur : les plus anciennes se dissipent
    const mine = this.allies.filter((a) => a.owner === p.playerId);
    if (mine.length > 10) {
      const drop = new Set(mine.slice(0, mine.length - 10).map((a) => a.id));
      this.allies = this.allies.filter((a) => !drop.has(a.id));
    }
  }

  #updateAllies() {
    if (!this.allies.length) return;
    const keep = [];
    const targets = this.phase === 'fight' ? this.#allTargets() : [];
    for (const a of this.allies) {
      const owner = this.byId.get(a.owner);
      if (!owner || owner.removed || this.time >= a.until) {
        this.fx.push({ k: 'unsummon', x: r2(a.x), y: r2(a.y) });
        continue;
      }
      keep.push(a);
      let best = null;
      let bd = Infinity;
      for (const t of targets) {
        const d = dist(a, t);
        if (d < bd && (d < 2 || lineOfSight(this.room, a.x, a.y, t.x, t.y))) { bd = d; best = t; }
      }
      if (best && bd <= a.range + best.radius) {
        a.f = Math.atan2(best.y - a.y, best.x - a.x);
        if (this.time >= a.ready) {
          a.ready = this.time + a.cadence;
          a.swing = this.tick;
          const atk = this.#attackValue(owner);
          if (a.arc) {
            const dir = { x: Math.cos(a.f), y: Math.sin(a.f) };
            for (const e of targets) {
              if (e.hp <= 0 || dist(a, e) > a.range + e.radius) continue;
              if (dist(a, e) > e.radius + 0.1 && angleBetween(dir.x, dir.y, e.x - a.x, e.y - a.y) > (a.arc / 2) * DEG) continue;
              this.#damageEnemy(e, atk, a.mult, owner.playerId, { ally: true });
            }
          } else {
            this.#damageEnemy(best, atk, a.mult, owner.playerId, { ally: true });
          }
          this.fx.push({ k: 'ally', id: a.id, x: r2(a.x), y: r2(a.y), a: r2(a.f), big: a.arc ? 1 : 0 });
        }
      } else {
        const goal = best ?? (dist(a, owner) > 1.8 ? owner : null);
        if (goal) {
          const dir = normalize(goal.x - a.x, goal.y - a.y);
          a.f = Math.atan2(dir.y, dir.x);
          moveCircle(this.room, a, dir.x * a.speed * this.dt, dir.y * a.speed * this.dt, a.radius);
        }
      }
    }
    this.allies = keep;
    // les ombres s'écartent un peu les unes des autres
    for (let i = 0; i < this.allies.length; i++) {
      for (let j = i + 1; j < this.allies.length; j++) {
        const a = this.allies[i];
        const b = this.allies[j];
        const d = dist(a, b);
        const min = a.radius + b.radius;
        if (d >= min || d < 1e-6) continue;
        const push = (min - d) / 2;
        const nx = (a.x - b.x) / d;
        const ny = (a.y - b.y) / d;
        moveCircle(this.room, a, nx * push, ny * push, a.radius);
        moveCircle(this.room, b, -nx * push, -ny * push, b.radius);
      }
    }
  }

  #updateDash(p) {
    const d = p.dash;
    let travel = d.speed * this.dt;
    while (travel > 0 && d.remaining > 0) {
      const step = Math.min(0.25, travel, d.remaining);
      travel -= step;
      d.remaining -= step;
      if (!moveCircle(this.room, p, d.dx * step, d.dy * step, this.rules.player.radius)) { d.remaining = 0; break; }
      if (d.kind === 'charge') {
        for (const e of this.#allTargets()) {
          if (d.hit.has(e.id) || dist(p, e) > d.hitRadius + e.radius) continue;
          d.hit.add(e.id);
          this.#hitEnemy(p, e, d.mult);
          this.#stunEnemy(e, d.stun);
        }
      }
    }
    if (d.remaining <= 0) {
      p.dash = null;
      if (d.kind === 'charge') {
        if (d.endRadius) { // onde sismique en fin de charge
          for (const e of this.#allTargets()) {
            if (dist(p, e) > d.endRadius + e.radius) continue;
            if (!d.hit.has(e.id)) this.#hitEnemy(p, e, d.mult);
            this.#stunEnemy(e, d.stun);
          }
        }
        this.fx.push({ k: 'impact', id: p.playerId, x: r2(p.x), y: r2(p.y), r: d.endRadius || 0 });
      }
    }
  }

  #updateSpin(p) {
    const s = p.spin;
    if (this.time >= s.until) { p.spin = null; return; }
    if (this.time < s.next) return;
    s.next = this.time + s.every;
    for (const e of this.#allTargets()) {
      if (dist(p, e) <= s.radius + e.radius) this.#hitEnemy(p, e, s.mult);
    }
  }

  #stunEnemy(e, duration) {
    if (e.boss) return; // les boss sont insensibles aux étourdissements
    e.stunUntil = Math.max(e.stunUntil, this.time + duration);
    e.state = e.state === 'fuse' ? 'fuse' : null; // une charge annoncée est interrompue
  }

  #slowEnemy(e, ratio, duration) {
    e.slow = e.boss ? ratio / 2 : ratio; // effet réduit de moitié sur les boss
    e.slowUntil = Math.max(e.slowUntil, this.time + duration);
  }

  #speedMult(e) {
    return e.slowUntil > this.time ? 1 - e.slow : 1;
  }

  #clampAim(p, range) {
    const dx = p.aim.x - p.x;
    const dy = p.aim.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d <= range) return { x: p.aim.x, y: p.aim.y };
    return { x: p.x + (dx / d) * range, y: p.y + (dy / d) * range };
  }

  #basicAttack(p, ba) {
    const dir = this.#aimDir(p);
    if (ba.type === 'melee') {
      const targets = this.#targetsInArc(p, dir, ba.range, ba.arc ?? 120);
      if (targets.length) {
        targets.sort((a, b) => dist(p, a) - dist(p, b));
        const dealt = this.#hitEnemy(p, targets[0], ba.multiplier);
        if (ba.lifesteal && dealt > 0) p.hp = Math.min(p.stats.maxHp, p.hp + Math.max(1, Math.round(dealt * ba.lifesteal)));
      }
      this.fx.push({ k: 'slash', id: p.playerId, x: r2(p.x), y: r2(p.y), a: r2(Math.atan2(dir.y, dir.x)), r: ba.range, w: ba.arc ?? 120 });
    } else {
      const kind = ba.proj ?? (p.cls === 'mage' ? 'orb' : 'arrow');
      this.#spawnProjectile(p, dir, ba.speed, ba.range, ba.multiplier, kind);
      this.fx.push({ k: 'cast', id: p.playerId, a: r2(Math.atan2(dir.y, dir.x)), c: kind === 'arrow' ? 'bow' : kind });
    }
  }

  #allTargets() {
    const t = this.enemies.filter((e) => e.hp > 0);
    if (this.boss && this.boss.hp > 0) t.push(this.boss);
    return t;
  }

  #targetsInArc(p, dir, range, arcDeg) {
    return this.#allTargets().filter((e) => {
      const d = dist(p, e);
      if (d > range + e.radius) return false;
      if (d < e.radius + 0.1) return true;
      return angleBetween(dir.x, dir.y, e.x - p.x, e.y - p.y) <= (arcDeg / 2) * DEG;
    });
  }

  #hitEnemy(p, e, mult) {
    // embuscade : le premier coup porté en étant furtif est amplifié et met fin à la furtivité
    if (p.buffs.ambush > 0 && e.hp > 0) {
      const bonus = p.buffs.ambush;
      const radius = p.buffs.ambushRadius;
      p.buffs.ambush = 0;
      p.buffs.stealthUntil = 0;
      const dealt = this.#damageEnemy(e, this.#attackValue(p), mult * bonus, p.playerId, { ambush: true });
      if (radius) {
        for (const o of this.#allTargets()) {
          if (o !== e && dist(o, e) <= radius + o.radius) this.#damageEnemy(o, this.#attackValue(p), mult * bonus * 0.6, p.playerId, { ambush: true });
        }
      }
      this.fx.push({ k: 'ambush', id: p.playerId, x: r2(e.x), y: r2(e.y), r: radius });
      return dealt;
    }
    return this.#damageEnemy(e, this.#attackValue(p), mult, p.playerId);
  }

  /**
   * Inflige des dégâts ; renvoie les dégâts réellement retirés (utile pour le vol de vie).
   * Les bonus passifs du joueur s'appliquent ici : critique, exécution, dégâts aux boss, vol de vie, brûlure.
   */
  #damageEnemy(e, attack, mult, ownerId, opts = {}) {
    if (e.hp <= 0) return 0;
    const p = ownerId ? this.byId.get(ownerId) : null;
    const M = this.rules.mods;
    let m = mult;
    let crit = !!opts.ambush;
    if (p && !opts.raw) {
      const md = p.mods;
      if (opts.ally) m *= 1 + (md.summonDmg ?? 0);
      if (md.crit && this.rng.next() < md.crit) { m *= M.critBase + (md.critDmg ?? 0); crit = true; }
      if (md.execute && e.hp / e.maxHp < M.executeBelow) m *= 1 + md.execute;
      if (md.bossDmg && e.boss) m *= 1 + md.bossDmg;
      if (md.eliteDmg && e.elite) m *= 1 + md.eliteDmg;
      if (md.firstStrike && e.hp >= e.maxHp) m *= 1 + md.firstStrike;
    }
    const dmg = computeDamage(attack, m, e.defense, this.rules, this.balance.multiplicateurDegats);
    const dealt = Math.min(dmg, e.hp);
    e.hp -= dmg;
    e.lastHitBy = ownerId ?? null;
    if (!e.aggro) this.#aggroPack(e);
    this.fx.push({ k: 'dmg', id: e.id, x: r2(e.x), y: r2(e.y - 0.6), v: dmg, t: opts.raw ? 'b' : crit ? 'c' : 'e' });
    if (p && !opts.raw) {
      if (p.mods.lifesteal && dealt > 0) this.#heal(p, dealt * p.mods.lifesteal);
      if (p.mods.burn && e.hp > 0 && this.rng.next() < p.mods.burn) {
        e.burn = { until: this.time + M.burnDuration, dps: attack * M.burnRatio, owner: p.playerId, next: this.time + 0.5 };
      }
    }
    return dealt;
  }

  /** Brûlures (bonus « brûlure ») : dégâts toutes les 0,5 s, sans critique. */
  #updateBurns() {
    for (const e of this.#allTargets()) {
      const b = e.burn;
      if (!b) continue;
      if (this.time >= b.until) { e.burn = null; continue; }
      if (this.time >= b.next) {
        b.next += 0.5;
        this.#damageEnemy(e, b.dps * 0.5, 1, b.owner, { raw: true });
      }
    }
  }

  /** Coup reçu par un joueur ; src = monstre ou boss à l'origine (épines, vol de vie des élites). */
  #hitPlayer(p, attack, mult, src = null, opts = {}) {
    if (!p.alive || p.removed) return 0;
    if (p.mods.dodge && this.rng.next() < p.mods.dodge) {
      this.fx.push({ k: 'dodge', id: p.playerId, x: r2(p.x), y: r2(p.y - 0.6) });
      return 0;
    }
    let dmg = computeDamage(attack, mult, p.stats.defense, this.rules, 1);
    if (p.buffs.warcryUntil > this.time) {
      dmg = Math.max(1, Math.round(dmg * (1 - p.buffs.warcryRed)));
    }
    const taunting = p.taunt.until > this.time;
    if (taunting) dmg = Math.max(1, Math.round(dmg * (1 - p.taunt.red)));
    if (p.mods.lowHpDef && p.hp < p.stats.maxHp * 0.35) dmg = Math.max(1, Math.round(dmg * (1 - p.mods.lowHpDef)));
    if (p.mods.lone && this.#alliesNear(p, 7) === 0) dmg = Math.max(1, Math.round(dmg * (1 - p.mods.lone * 0.5)));
    if (p.buffs.shield > 0) {
      const abs = Math.min(p.buffs.shield, dmg);
      p.buffs.shield -= abs;
      dmg -= abs;
    }
    if (opts.slow && !p.mods.flight) {
      p.buffs.slow = opts.slow;
      p.buffs.slowUntil = Math.max(p.buffs.slowUntil, this.time + 1.5);
    }
    if (dmg <= 0) return 0;
    p.hp -= dmg;
    this.fx.push({ k: 'dmg', id: p.playerId, x: r2(p.x), y: r2(p.y - 0.6), v: dmg, t: 'p' });
    if (src && src.hp > 0) {
      const thorns = (p.mods.thorns ?? 0) + (taunting ? p.taunt.thorns : 0);
      if (thorns) {
        const back = Math.max(1, Math.round(dmg * thorns));
        src.hp -= back;
        src.lastHitBy = p.playerId;
        this.fx.push({ k: 'dmg', id: src.id, x: r2(src.x), y: r2(src.y - 0.6), v: back, t: 't' });
      }
      if (src.lifesteal) src.hp = Math.min(src.maxHp, src.hp + dmg * src.lifesteal);
    }
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      p.move = { x: 0, y: 0 };
      p.dash = null;
      p.spin = null;
      this.events.push({ type: 'playerDown', playerId: p.playerId });
    }
    return dmg;
  }

  // ------------------------------------------------------------------ projectiles

  #spawnProjectile(owner, dir, speed, range, mult, kind, extra = {}) {
    const fromPlayer = owner.playerId !== undefined;
    this.projectiles.push({
      id: `p${this.nextId++}`,
      from: fromPlayer ? 'player' : 'enemy',
      ownerId: fromPlayer ? owner.playerId : owner.id,
      attack: fromPlayer ? this.#attackValue(owner) : owner.attack,
      x: owner.x, y: owner.y, dx: dir.x, dy: dir.y, speed, remaining: range, mult, kind,
      hit: new Set(), r: this.rules.projectileRadius?.[kind] ?? 0.2, ...extra,
    });
  }

  #enemyById(id) {
    if (id === 'boss') return this.boss;
    return this.enemies.find((e) => e.id === id) ?? null;
  }

  #updateProjectiles() {
    const keep = [];
    for (const pr of this.projectiles) {
      let alive = true;
      let travel = pr.speed * this.dt;
      while (alive && travel > 0) {
        const step = Math.min(0.25, travel, pr.remaining);
        travel -= step;
        pr.x += pr.dx * step;
        pr.y += pr.dy * step;
        pr.remaining -= step;
        if (isBlocked(this.room, pr.x, pr.y)) {
          alive = false;
          if (pr.kind === 'fireball') this.#explode(pr);
          break;
        }
        if (pr.from === 'player') {
          for (const e of this.#allTargets()) {
            if (pr.hit.has(e.id) || dist(pr, e) > e.radius + pr.r) continue;
            if (pr.kind === 'fireball') { this.#explode(pr); alive = false; break; }
            pr.hit.add(e.id);
            this.#damageEnemy(e, pr.attack, pr.mult, this.byId.get(pr.ownerId)?.playerId);
            if (!pr.pierce) { alive = false; break; }
          }
        } else {
          for (const p of this.players) {
            if (!p.alive || p.removed || dist(pr, p) > this.rules.player.radius + pr.r) continue;
            this.#hitPlayer(p, pr.attack, pr.mult, this.#enemyById(pr.ownerId), { slow: pr.slow });
            alive = false;
            break;
          }
        }
        if (alive && pr.remaining <= 0) {
          alive = false;
          if (pr.kind === 'fireball') this.#explode(pr);
        }
      }
      if (alive) keep.push(pr);
    }
    this.projectiles = keep;
  }

  #explode(pr) {
    const owner = this.byId.get(pr.ownerId);
    for (const e of this.#allTargets()) {
      if (dist(pr, e) <= pr.radius + e.radius) this.#damageEnemy(e, pr.attack, pr.mult, owner?.playerId);
    }
    this.fx.push({ k: 'boom', x: r2(pr.x), y: r2(pr.y), r: pr.radius });
  }

  #updateEffects() {
    const keep = [];
    for (const ef of this.effects) {
      if (ef.at > this.tick) { keep.push(ef); continue; }
      if (ef.kind === 'rain') {
        const owner = this.byId.get(ef.owner);
        if (owner) {
          for (const e of this.#allTargets()) {
            if (dist(ef, e) <= ef.radius + e.radius) this.#hitEnemy(owner, e, ef.mult);
          }
        }
        this.fx.push({ k: 'rain', x: r2(ef.x), y: r2(ef.y), r: ef.radius, ...(ef.fx ? { c: ef.fx } : {}) });
      } else if (ef.kind === 'volley') {
        const owner = this.byId.get(ef.owner);
        if (owner && owner.alive && !owner.removed) {
          const base = Math.atan2(ef.dir.y, ef.dir.x);
          for (let i = 0; i < ef.n; i++) {
            const ang = base + (i - (ef.n - 1) / 2) * (ef.spread / (ef.n - 1)) * DEG;
            this.#spawnProjectile(owner, { x: Math.cos(ang), y: Math.sin(ang) }, ef.speed, ef.range, ef.mult, 'volley');
          }
        }
        continue;
      } else if (ef.kind === 'meteor') {
        const owner = this.byId.get(ef.owner);
        if (owner) {
          for (const e of this.#allTargets()) {
            if (dist(ef, e) <= ef.radius + e.radius) this.#hitEnemy(owner, e, ef.mult);
          }
        }
        this.fx.push({ k: 'meteor', x: r2(ef.x), y: r2(ef.y), r: ef.radius, ev: ef.ev });
      } else if (HOSTILE.has(ef.kind)) {
        // attaque ennemie annoncée au sol : touche les joueurs encore dans la zone
        if (this.phase === 'fight') {
          const src = ef.src ? this.#enemyById(ef.src) : null;
          for (const p of this.players) {
            if (p.alive && !p.removed && dist(ef, p) <= ef.radius + this.rules.player.radius * 0.5) this.#hitPlayer(p, ef.attack, ef.mult, src, { slow: ef.slow });
          }
        }
        if (ef.kind === 'bslash') this.fx.push({ k: 'bslash', x: r2(ef.x), y: r2(ef.y), r: ef.radius });
        else if (ef.kind === 'bmeteor') this.fx.push({ k: 'meteor', x: r2(ef.x), y: r2(ef.y), r: ef.radius, c: ef.fx ?? 'fire' });
        else this.fx.push({ k: 'boom', x: r2(ef.x), y: r2(ef.y), r: ef.radius, fire: 1, c: ef.fx });
        if (ef.kind === 'nova' && this.boss) this.boss.state = 'idle';
      }
    }
    this.effects = keep;
  }

  // ------------------------------------------------------------------ ennemis

  /** Intelligence d'un monstre (0 Instinct … 3 Stratège) : rang de la salle, palier, type et élite. */
  #enemyIq(t, elite) {
    const A = this.rules.ai ?? {};
    const base = A.iqByRank?.[this.room?.rank] ?? 0;
    const fromTier = Math.floor((this.tier - 1) / (A.tierStep ?? 15));
    return Math.max(0, Math.min(A.max ?? 3, base + fromTier + (t.iq ?? 0) + (elite ? 1 : 0)));
  }

  /** Cible : le provocateur s'il y en a un ; sinon la plus proche ; les monstres rusés visent le plus fragile à portée. */
  #pickTarget(e, targets) {
    if (e.tauntBy && e.tauntUntil > this.time) {
      const t = targets.find((p) => p.playerId === e.tauntBy);
      if (t) return { target: t, d: dist(e, t) };
    }
    const near = this.#nearest(e, targets);
    if ((e.iq ?? 0) < 2 || targets.length < 2) return near;
    let best = near;
    let score = Infinity;
    for (const t of targets) {
      const d = dist(e, t);
      if (d > near.d + 4) continue;
      const sc = d * (0.55 + 0.45 * (t.hp / t.stats.maxHp));
      if (sc < score) { score = sc; best = { target: t, d }; }
    }
    return best;
  }

  /** Esquive (iq ≥ 2) : un pas de côté face à un projectile de joueur qui arrive. */
  #tryDodge(e) {
    const A = this.rules.ai ?? {};
    if (e.dodge && e.dodge.until > this.time) {
      this.#moveToward(e, e.x + e.dodge.x, e.y + e.dodge.y, 1.7);
      return true;
    }
    e.dodge = null;
    if ((e.iq ?? 0) < 2 || this.time < e.nextDodge || e.boss) return false;
    for (const pr of this.projectiles) {
      if (pr.from !== 'player' || pr.hit.has(e.id)) continue;
      const rx = e.x - pr.x;
      const ry = e.y - pr.y;
      const along = rx * pr.dx + ry * pr.dy;
      if (along <= 0 || along > 3) continue;
      const side = rx * -pr.dy + ry * pr.dx;
      if (Math.abs(side) > e.radius + pr.r + 0.4) continue;
      e.nextDodge = this.time + (A.dodgeCooldown ?? 1.4);
      if (!this.rng.chance(A.dodgeChance?.[e.iq] ?? 0)) return false;
      const sgn = side >= 0 ? 1 : -1;
      e.dodge = { x: -pr.dy * sgn, y: pr.dx * sgn, until: this.time + 0.25 };
      this.#moveToward(e, e.x + e.dodge.x, e.y + e.dodge.y, 1.7);
      return true;
    }
    return false;
  }

  #nearest(e, targets) {
    let best = null;
    let bd = Infinity;
    for (const t of targets) {
      const d = dist(e, t);
      if (d < bd) { bd = d; best = t; }
    }
    return { target: best, d: bd };
  }

  #moveToward(e, tx, ty, speedMult = 1) {
    const dir = normalize(tx - e.x, ty - e.y);
    const sp = e.speed * speedMult * this.#speedMult(e);
    moveCircle(this.room, e, dir.x * sp * this.dt, dir.y * sp * this.dt, e.radius);
  }

  #chase(e, target) {
    if (lineOfSight(this.room, e.x, e.y, target.x, target.y)) {
      // contournement (iq ≥ 1) : les monstres tactiques prennent la cible de flanc au lieu de s'empiler
      const d = dist(e, target);
      if ((e.iq ?? 0) >= 1 && !e.boss && d > 1.6 && d < 7) {
        const nx = (target.x - e.x) / d;
        const ny = (target.y - e.y) / d;
        const off = Math.min(1.8, (d - 1.2) * 0.5) * e.flank;
        this.#moveToward(e, target.x - ny * off, target.y + nx * off);
        return;
      }
      this.#moveToward(e, target.x, target.y);
    } else {
      const s = flowStep(this.room, this.field, e.x, e.y, false);
      if (s) this.#moveToward(e, s.x, s.y);
    }
  }

  #flee(e, from) {
    const s = flowStep(this.room, this.field, e.x, e.y, true);
    if (s) this.#moveToward(e, s.x, s.y);
    else this.#moveToward(e, e.x + (e.x - from.x), e.y + (e.y - from.y));
  }

  #enemyShoot(e, target, speed) {
    const def = this.data.enemies.types[e.type];
    // tir anticipé (iq 3) : vise là où la cible se dirige
    let tx = target.x;
    let ty = target.y;
    if ((e.iq ?? 0) >= 3 && target.move && target.stats) {
      const m = normalize(target.move.x, target.move.y);
      const lead = Math.min(1.2, dist(e, target) / speed) * (target.stats.speed ?? 4) * 0.7;
      if (!circleBlocked(this.room, tx + m.x * lead, ty + m.y * lead, 0.1)) { tx += m.x * lead; ty += m.y * lead; }
    }
    const dir = normalize(tx - e.x, ty - e.y);
    this.#spawnProjectile(e, dir, speed, e.range + 2, 1, def.proj ?? 'ash', e.slowOnHit ? { slow: e.slowOnHit } : {});
    this.fx.push({ k: 'cast', id: e.id, a: r2(Math.atan2(dir.y, dir.x)) });
  }

  /** Une meute réagit d'un bloc : quand un monstre repère (ou subit) un joueur, ses voisins aussi. */
  #aggroPack(e) {
    if (e.boss) return;
    e.aggro = true;
    if (e.pack < 0) return;
    for (const o of this.enemies) {
      if (!o.aggro && o.pack === e.pack) { o.aggro = true; o.ready = Math.max(o.ready, this.time + 0.3); }
    }
  }

  #updateEnemy(e, targets) {
    if (e.hp <= 0 || targets.length === 0) return;
    const def = this.data.enemies.types[e.type];
    if (e.regen && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * e.regen * this.dt);
    if (e.stunUntil > this.time) return; // étourdi : ni déplacement ni attaque
    const { target, d } = this.#pickTarget(e, targets);
    if (!e.aggro) {
      // au repos jusqu'à ce qu'un joueur approche (salles plus grandes : on choisit ses combats)
      if (d <= this.data.enemies.aggroRange && (d < 4 || lineOfSight(this.room, e.x, e.y, target.x, target.y))) this.#aggroPack(e);
      else return;
    }
    const canAct = this.time >= e.ready;
    const reach = e.range + this.rules.player.radius;
    if (e.state == null && e.behavior !== 'flee' && this.#tryDodge(e)) return;
    switch (e.behavior) {
      case 'flee': // gobelin du trésor : fuit sans jamais attaquer
        if (d < 9) this.#flee(e, target);
        break;
      case 'charger':
        if (this.#chargerStep(e, def, target, d)) return;
        this.#melee(e, target, d, reach, canAct);
        break;
      case 'blinker':
        if (this.time >= e.nextBlink && d > 2.5 && d <= def.blinkRange && this.#blink(e, target)) return;
        this.#melee(e, target, d, reach, canAct);
        break;
      case 'bomber':
        if (e.state === 'fuse') {
          if (this.time >= e.stateUntil) this.#explodeEnemy(e, def.blastRadius, def.blastMult);
          return;
        }
        if (d <= reach + 0.4) {
          e.state = 'fuse';
          e.stateUntil = this.time + def.fuse;
          this.fx.push({ k: 'fuse', id: e.id, x: r2(e.x), y: r2(e.y) });
          return;
        }
        this.#chase(e, target);
        break;
      case 'ranged': {
        const los = lineOfSight(this.room, e.x, e.y, target.x, target.y);
        if (d < def.keepMin) this.#flee(e, target);
        else if (d > def.keepMax || !los) this.#chase(e, target);
        else if ((e.iq ?? 0) >= 1) {
          // tireur tactique : se décale latéralement pour ne pas rester une cible fixe
          const nx = (target.x - e.x) / d;
          const ny = (target.y - e.y) / d;
          this.#moveToward(e, e.x - ny * e.flank, e.y + nx * e.flank, 0.45);
          if (this.tick % 60 === 0) e.flank = -e.flank;
        }
        if (canAct && los && d <= e.range) {
          e.ready = this.time + e.cadence;
          this.#enemyShoot(e, target, def.projectileSpeed);
        }
        break;
      }
      case 'caster': {
        const los = lineOfSight(this.room, e.x, e.y, target.x, target.y);
        if (d < 4) this.#flee(e, target);
        else if (d > e.range - 1 || !los) this.#chase(e, target);
        if (canAct && los && d <= e.range) {
          e.ready = this.time + e.cadence;
          this.effects.push({ kind: 'ecast', x: target.x, y: target.y, radius: def.castRadius, at: this.tick + Math.round(def.castDelay / this.dt), attack: e.attack, mult: 1.3, src: e.id, slow: e.slowOnHit || undefined, fx: e.type });
          this.fx.push({ k: 'cast', id: e.id, a: r2(Math.atan2(target.y - e.y, target.x - e.x)) });
        }
        break;
      }
      case 'summoner': {
        if (d < 5) this.#flee(e, target);
        else if (d > e.range + 2) this.#chase(e, target);
        if (canAct) {
          const mine = this.enemies.filter((x) => x.summoner === e.id && x.hp > 0).length;
          if (mine < def.summonMax) {
            for (let i = 0; i < Math.min(2, def.summonMax - mine); i++) {
              const ang = this.rng.next() * Math.PI * 2;
              let x = e.x + Math.cos(ang) * 1.2;
              let y = e.y + Math.sin(ang) * 1.2;
              if (circleBlocked(this.room, x, y, 0.4)) { x = e.x; y = e.y; }
              this.#spawnEnemy(def.summonType, x, y, this.factor, this.coop, true, { summoner: e.id });
            }
            this.fx.push({ k: 'summon', x: r2(e.x), y: r2(e.y), small: 1 });
            e.ready = this.time + e.cadence;
          } else e.ready = this.time + 1;
        }
        break;
      }
      case 'support': {
        // soigne l'allié le plus blessé, reste derrière les autres ennemis
        let wounded = null;
        for (const a of this.enemies) {
          if (a === e || a.hp <= 0 || a.hp >= a.maxHp) continue;
          if (!wounded || a.hp / a.maxHp < wounded.hp / wounded.maxHp) wounded = a;
        }
        if (canAct && wounded && dist(e, wounded) <= e.range) {
          e.ready = this.time + e.cadence;
          wounded.hp = Math.min(wounded.maxHp, wounded.hp + Math.round(wounded.maxHp * def.healRatio));
          this.fx.push({ k: 'heal', id: e.id, x: r2(wounded.x), y: r2(wounded.y), from: [r2(e.x), r2(e.y)] });
        } else if (canAct && !wounded && d <= e.range && lineOfSight(this.room, e.x, e.y, target.x, target.y)) {
          e.ready = this.time + e.cadence;
          this.#enemyShoot(e, target, def.projectileSpeed);
        }
        if (d < e.range) this.#flee(e, target);
        else if (wounded && dist(e, wounded) > e.range - 1) this.#moveToward(e, wounded.x, wounded.y);
        else if (d > e.range + 3) this.#chase(e, target);
        break;
      }
      default:
        this.#melee(e, target, d, reach, canAct);
    }
  }

  #melee(e, target, d, reach, canAct) {
    if (d <= reach) {
      if (canAct) {
        e.ready = this.time + e.cadence;
        this.#hitPlayer(target, e.attack, 1, e, { slow: e.slowOnHit });
        this.fx.push({ k: 'claw', id: e.id, x: r2(target.x), y: r2(target.y), a: r2(Math.atan2(target.y - e.y, target.x - e.x)) });
      }
    } else {
      this.#chase(e, target);
    }
  }

  /** Charge annoncée (0,5 à 0,7 s d'élan, direction figée) puis ruée qui blesse au passage. */
  #chargerStep(e, def, target, d) {
    if (e.state === 'windup') {
      if (this.time >= e.stateUntil) { e.state = 'charging'; e.stateUntil = this.time + 1; e.hit = new Set(); }
      return true;
    }
    if (e.state === 'charging') {
      const step = def.chargeSpeed * this.#speedMult(e) * this.dt;
      const moved = moveCircle(this.room, e, e.cdir.x * step, e.cdir.y * step, e.radius);
      for (const p of this.players) {
        if (!p.alive || p.removed || e.hit.has(p.playerId) || dist(e, p) > e.radius + this.rules.player.radius + 0.15) continue;
        e.hit.add(p.playerId);
        this.#hitPlayer(p, e.attack, 1.4, e, { slow: e.slowOnHit });
      }
      if (!moved || this.time >= e.stateUntil) {
        e.state = null;
        e.nextCharge = this.time + def.chargeEvery;
        e.ready = Math.max(e.ready, this.time + 0.6);
      }
      return true;
    }
    if (this.time >= e.nextCharge && d >= 2.2 && d <= 7 && lineOfSight(this.room, e.x, e.y, target.x, target.y)) {
      e.state = 'windup';
      e.stateUntil = this.time + def.windup;
      e.cdir = normalize(target.x - e.x, target.y - e.y);
      return true;
    }
    return false;
  }

  /** Téléportation derrière la cible (diablotins, rôdeurs du vide). */
  #blink(e, target) {
    const back = normalize(target.x - e.x, target.y - e.y);
    const tries = [[back.x, back.y], [-back.y, back.x], [back.y, -back.x], [-back.x, -back.y]];
    for (const [dx, dy] of tries) {
      const x = target.x + dx * 1.1;
      const y = target.y + dy * 1.1;
      if (x < 0.5 || y < 0.5 || x > this.room.width - 0.5 || y > this.room.height - 0.5) continue;
      if (circleBlocked(this.room, x, y, e.radius)) continue;
      this.fx.push({ k: 'blink', id: e.id, x: r2(x), y: r2(y), from: [r2(e.x), r2(e.y)] });
      e.x = x;
      e.y = y;
      e.nextBlink = this.time + this.data.enemies.types[e.type].blinkEvery;
      e.ready = Math.max(e.ready, this.time + 0.35);
      return true;
    }
    e.nextBlink = this.time + 1;
    return false;
  }

  /** Explosion d'un monstre kamikaze : il meurt en blessant les joueurs autour (moitié de la récompense). */
  #explodeEnemy(e, radius, mult) {
    for (const p of this.players) {
      if (p.alive && !p.removed && dist(e, p) <= radius + this.rules.player.radius * 0.5) this.#hitPlayer(p, e.attack, mult, null);
    }
    this.fx.push({ k: 'boom', x: r2(e.x), y: r2(e.y), r: radius, fire: 1 });
    e.hp = 0;
    e.exploded = true;
    e.lastHitBy = null;
  }

  /**
   * Poussée douce façon MOBA : un joueur n'est jamais bloqué par un monstre, il le repousse
   * (les boss, trop lourds, se laissent simplement traverser). La poussée passe par moveCircle :
   * un monstre ne peut pas être poussé dans un mur.
   */
  #pushEnemies() {
    const pr = this.rules.player.radius;
    const k = this.rules.player.pushStrength ?? 0.6;
    for (const p of this.players) {
      if (!p.alive || p.removed) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.state === 'charging') continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const d = Math.hypot(dx, dy);
        const min = pr + e.radius;
        if (d >= min) continue;
        // centres confondus : direction déterministe (celle du déplacement du joueur, sinon vers la droite)
        const n = d > 1e-6 ? { x: dx / d, y: dy / d } : normalize(p.move.x || 1, p.move.y);
        const push = (min - d) * k;
        moveCircle(this.room, e, n.x * push, n.y * push, e.radius);
      }
    }
  }

  /** Aucune entité ne doit rester dans un obstacle (apparition sur un bloc, cas limites de poussée). */
  #unstick() {
    for (const p of this.players) if (!p.removed) resolveStuck(this.room, p, this.rules.player.radius);
    for (const e of this.enemies) resolveStuck(this.room, e, e.radius);
    if (this.boss && !this.boss.dead) resolveStuck(this.room, this.boss, this.boss.radius);
    for (const a of this.allies) resolveStuck(this.room, a, a.radius);
  }

  #separateEnemies() {
    const list = this.boss ? [...this.enemies, this.boss] : this.enemies;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const d = dist(a, b);
        const min = a.radius + b.radius;
        if (d >= min || d < 1e-6) continue;
        const push = (min - d) / 2;
        const nx = (a.x - b.x) / d;
        const ny = (a.y - b.y) / d;
        if (a !== this.boss) moveCircle(this.room, a, nx * push, ny * push, a.radius);
        if (b !== this.boss) moveCircle(this.room, b, -nx * push, -ny * push, b.radius);
      }
    }
  }

  // ------------------------------------------------------------------ boss

  #bossNext(def, phase) {
    return Object.fromEntries(def.phases[String(phase)].map((a) => [a.id, this.time + (a.first ?? a.interval)]));
  }

  #bossMove(b, def, target, speedMult) {
    const sp = def.speed * speedMult * this.dt;
    if (lineOfSight(this.room, b.x, b.y, target.x, target.y)) {
      const dir = normalize(target.x - b.x, target.y - b.y);
      moveCircle(this.room, b, dir.x * sp, dir.y * sp, b.radius);
    } else {
      const s = flowStep(this.room, this.field, b.x, b.y, false);
      if (s) {
        const dir = normalize(s.x - b.x, s.y - b.y);
        moveCircle(this.room, b, dir.x * sp, dir.y * sp, b.radius);
      }
    }
  }

  #bossProjectiles(b, angles, a) {
    for (const ang of angles) {
      this.#spawnProjectile(b, { x: Math.cos(ang), y: Math.sin(ang) }, a.speed, a.range, a.multiplier, a.proj ?? 'ember', a.slow ? { slow: a.slow } : {});
    }
  }

  /**
   * Boss générique piloté par les données (enemies.json) : chaque phase liste ses attaques
   * (charge, salve, anneau, spirale, nova, pluie de météores, téléportation, invocation).
   */
  #updateBoss(targets) {
    const b = this.boss;
    if (b.hp <= 0 || targets.length === 0) return;
    const def = this.bossDef;
    if (b.phase === 1 && b.hp < b.maxHp * def.phase2Threshold) {
      b.phase = 2;
      b.state = 'idle';
      b.charge = null;
      b.next = this.#bossNext(def, 2);
      this.events.push({ type: 'bossPhase2', boss: b.bid });
      this.fx.push({ k: 'phase2', x: r2(b.x), y: r2(b.y), c: b.bid });
    }
    const speedMult = (b.phase === 2 ? 1 + def.phase2SpeedBonus : 1) * this.#speedMult(b);

    if (b.state === 'charging') {
      const c = b.charge;
      const step = c.speed * this.dt;
      const moved = moveCircle(this.room, b, c.dx * step, c.dy * step, b.radius);
      for (const p of targets) {
        if (!c.hit.has(p.playerId) && dist(b, p) <= c.hitRange) {
          c.hit.add(p.playerId);
          this.#hitPlayer(p, b.attack, c.mult, b);
        }
      }
      if (!moved || this.time >= c.until) { b.state = 'idle'; b.charge = null; }
      return;
    }
    if (b.state === 'novaWindup') return; // immobile pendant l'annonce au sol
    if (b.state === 'blinkWindup') {
      if (this.time >= b.stateUntil) b.state = 'idle';
      return;
    }
    if (b.state === 'spiral') {
      if (this.time >= b.spiral.until) { b.state = 'idle'; b.spiral = null; return; }
      const s = b.spiral;
      s.acc += s.a.rate * this.dt;
      while (s.acc >= 1) {
        s.acc -= 1;
        const angles = Array.from({ length: s.a.arms }, (_, k) => s.angle + (k * Math.PI * 2) / s.a.arms);
        this.#bossProjectiles(b, angles, s.a);
        s.angle += (s.a.turn ?? 2) / s.a.rate;
      }
      return;
    }

    const { target, d } = this.#pickTarget(b, targets);
    for (const a of def.phases[String(b.phase)]) {
      if (this.time < (b.next[a.id] ?? Infinity)) continue;
      b.next[a.id] = this.time + a.interval;
      switch (a.id) {
        case 'nova':
          b.state = 'novaWindup';
          this.effects.push({ kind: 'nova', x: b.x, y: b.y, radius: a.radius, at: this.tick + Math.round(a.telegraph / this.dt), mult: a.multiplier, attack: b.attack, src: 'boss', total: a.telegraph });
          return;
        case 'charge': {
          const victim = targets[Math.floor(this.rng.next() * targets.length)];
          const dir = normalize(victim.x - b.x, victim.y - b.y);
          b.state = 'charging';
          b.charge = { dx: dir.x, dy: dir.y, speed: a.chargeSpeed, until: this.time + a.maxDuration, hit: new Set(), hitRange: a.hitRange, mult: a.multiplier };
          return;
        }
        case 'blink': {
          const victim = targets[Math.floor(this.rng.next() * targets.length)];
          const back = normalize(victim.x - b.x, victim.y - b.y);
          for (const [dx, dy] of [[back.x, back.y], [-back.y, back.x], [back.y, -back.x]]) {
            const x = victim.x + dx * (b.radius + 0.9);
            const y = victim.y + dy * (b.radius + 0.9);
            if (circleBlocked(this.room, x, y, b.radius)) continue;
            this.fx.push({ k: 'blink', id: 'boss', x: r2(x), y: r2(y), from: [r2(b.x), r2(b.y)], big: 1 });
            b.x = x;
            b.y = y;
            break;
          }
          b.state = 'blinkWindup';
          b.stateUntil = this.time + a.telegraph;
          this.effects.push({ kind: 'bslash', x: b.x, y: b.y, radius: a.radius, at: this.tick + Math.round(a.telegraph / this.dt), mult: a.multiplier, attack: b.attack, src: 'boss', total: a.telegraph });
          return;
        }
        case 'spiral':
          b.state = 'spiral';
          b.spiral = { until: this.time + a.duration, acc: 0, angle: Math.atan2(target.y - b.y, target.x - b.x), a };
          this.fx.push({ k: 'roar', x: r2(b.x), y: r2(b.y) });
          return;
        case 'salve': {
          const base = Math.atan2(target.y - b.y, target.x - b.x);
          const n = a.projectiles;
          this.#bossProjectiles(b, Array.from({ length: n }, (_, i) => base + (n > 1 ? (i - (n - 1) / 2) * (a.spread / (n - 1)) * DEG : 0)), a);
          break;
        }
        case 'ring': {
          const base = this.rng.next() * Math.PI * 2;
          this.#bossProjectiles(b, Array.from({ length: a.projectiles }, (_, i) => base + (i * Math.PI * 2) / a.projectiles), a);
          this.fx.push({ k: 'roar', x: r2(b.x), y: r2(b.y), small: 1 });
          break;
        }
        case 'meteors': {
          for (let i = 0; i < a.count; i++) {
            const t = targets[i % targets.length];
            const off = i < targets.length ? 0 : 1 + this.rng.next() * 2.5;
            const ang = this.rng.next() * Math.PI * 2;
            const x = Math.min(this.room.width - 0.8, Math.max(0.8, t.x + Math.cos(ang) * off));
            const y = Math.min(this.room.height - 0.8, Math.max(0.8, t.y + Math.sin(ang) * off));
            this.effects.push({ kind: 'bmeteor', x, y, radius: a.radius, at: this.tick + Math.round((a.delay + i * 0.12) / this.dt), mult: a.multiplier, attack: b.attack, src: 'boss', fx: a.fx, total: a.delay });
          }
          break;
        }
        case 'invocation': {
          const factor = roomFactor(def.summonFactorRoom, this.data) * this.gate.factor;
          for (let i = 0; i < a.count; i++) {
            const angle = this.rng.next() * Math.PI * 2;
            let x = b.x + Math.cos(angle) * 2;
            let y = b.y + Math.sin(angle) * 2;
            if (circleBlocked(this.room, x, y, 0.45)) { x = b.x; y = b.y; }
            this.#spawnEnemy(a.type, x, y, factor, this.coop, true);
          }
          this.fx.push({ k: 'summon', x: r2(b.x), y: r2(b.y) });
          break;
        }
        default:
          break;
      }
    }
    if (d > 2.5) this.#bossMove(b, def, target, speedMult);
  }

  // ------------------------------------------------------------------ morts

  #collectDeaths() {
    const mXp = this.balance.multiplicateurXP;
    const survivors = [];
    const E = this.data.enemies.elites;
    for (const e of this.enemies) {
      if (e.hp > 0) { survivors.push(e); continue; }
      if (e.escaped) {
        this.fx.push({ k: 'blink', id: e.id, x: r2(e.x), y: r2(e.y), from: [r2(e.x), r2(e.y)], big: 1 });
        this.events.push({ type: 'mystery', event: 'tresor', state: 'escaped' });
        continue;
      }
      if (e.type === 'gobelinTresor') {
        if (this.event) this.event.done = true;
        this.chests.push({ id: `g${e.id}`, x: e.x, y: e.y, kind: 'mystere', opened: false });
        this.fx.push({ k: 'chest', x: r2(e.x), y: r2(e.y), c: 'or' });
        this.events.push({ type: 'mystery', event: 'tresor', state: 'won' });
      }
      const killer = this.byId.get(e.lastHitBy);
      if (killer) {
        killer.kills++;
        if (killer.mods.onKillHeal) this.#heal(killer, killer.stats.maxHp * killer.mods.onKillHeal);
        if (killer.mods.momentum) {
          const st = killer.momentum.until > this.time ? killer.momentum.stacks : 0;
          killer.momentum = { stacks: Math.min(5, st + 1), until: this.time + 4 };
        }
      }
      const share = e.exploded ? 0.5 : 1;
      for (const p of this.activePlayers()) {
        p.pending.xp += e.xp * mXp * share * (1 + (p.mods.xp ?? 0));
        p.pending.gold += e.gold * share * (1 + (p.mods.gold ?? 0));
      }
      this.fx.push({ k: 'death', id: e.id, x: r2(e.x), y: r2(e.y), type: e.type, el: e.elite ? 1 : 0 });
      if (e.deathBlast) {
        this.effects.push({ kind: 'eblast', x: e.x, y: e.y, radius: e.deathBlast, at: this.tick + 14, attack: e.attack, mult: e.blastMult, total: 0.7 });
      }
      // une élite vaincue laisse parfois un coffre
      if (e.elite && this.rng.next() < E.chestChance) {
        this.chests.push({ id: `d${e.id}`, x: e.x, y: e.y, kind: this.rng.next() < 0.75 ? 'argent' : 'or', opened: false });
      }
    }
    this.enemies = survivors;
    if (this.boss && this.boss.hp <= 0 && !this.boss.dead) {
      this.boss.dead = true;
      this.boss.hp = 0;
      const def = this.bossDef;
      const killer = this.byId.get(this.boss.lastHitBy);
      if (killer) killer.kills++;
      for (const p of this.activePlayers()) {
        p.pending.xp += def.xp * mXp * (1 + (p.mods.xp ?? 0));
        p.pending.gold += def.or * (1 + (p.mods.gold ?? 0));
      }
      this.enemies = []; // les invocations disparaissent avec le boss
      this.effects = this.effects.filter((ef) => !HOSTILE.has(ef.kind));
      this.projectiles = this.projectiles.filter((pr) => pr.from === 'player');
      this.fx.push({ k: 'death', x: r2(this.boss.x), y: r2(this.boss.y), type: 'boss' });
    }
  }

  // ------------------------------------------------------------------ état diffusé

  snapshot() {
    const fx = this.fx;
    this.fx = [];
    const t = this.time;
    const enemyState = (e) => (e.state === 'windup' ? 'w' : e.state === 'charging' ? 'c' : e.state === 'fuse' ? 'f' : undefined);
    return {
      t: this.tick,
      room: this.roomIndex,
      rw: this.room.width,
      rh: this.room.height,
      phase: this.phase,
      door: this.phase === 'cleared',
      ...(this.floors > 1 ? { fl: this.floor, fn: this.floors } : {}),
      ...(this.phase === 'stairs' ? { sl: Math.max(0, r2((this.rules.dungeon.floors?.waitSeconds ?? 20) - (this.tick - this.clearedAt) * this.dt)) } : {}),
      rank: this.room.rank,
      tier: this.tier,
      ev: this.event ? { id: this.event.id, w: this.event.wave + 1, n: this.event.waves, esc: this.event.escapeAt && !this.event.done ? Math.max(0, Math.ceil(this.event.escapeAt - t)) : 0 } : undefined,
      dl: this.phase === 'cleared' ? Math.max(0, r2(this.rules.simulation.doorWaitSeconds - (this.tick - this.clearedAt) * this.dt)) : 0,
      players: this.players.filter((p) => !p.removed).map((p) => ({
        id: p.playerId, n: p.pseudo, c: p.cls, x: r2(p.x), y: r2(p.y), hp: Math.ceil(p.hp), mhp: p.stats.maxHp,
        a: p.alive ? 1 : 0, on: p.connected ? 1 : 0, lv: p.level,
        f: r2(Math.atan2(p.facing.y, p.facing.x)),
        sh: p.buffs.shield, el: p.buffs.elixirUntil > t ? 1 : 0, wc: p.buffs.warcryUntil > t ? 1 : 0,
        cd: [...SLOTS.map((s) => Math.max(0, r2(p.ready[s] - t))), Math.max(0, r2(p.ready.potion - t)), p.wskill ? Math.max(0, r2((p.ready.x ?? 0) - t)) : -1],
        ...(p.momentum.until > t && p.momentum.stacks ? { mo: p.momentum.stacks } : {}), ...(p.taunt && p.taunt.until > t ? { tn: 1 } : {}),
        rk: SLOTS.map((s) => p.skillRanks[s]),
        sp: pointsAvailable(p.skillRanks, p.level),
        it: [p.consumables['potion-soin'], p.consumables['elixir-force']],
        k: p.kills,
        ds: p.dash ? (p.dash.kind === 'roll' ? 2 : 1) : 0,
        sn: p.spin ? 1 : 0,
        hs: p.buffs.hasteUntil > t ? 1 : 0,
        sl: p.buffs.slowUntil > t ? 1 : 0,
        ev: p.tier,
        st: p.buffs.stealthUntil > t ? 1 : 0,
        dr: this.phase === 'cleared' ? p.doorVote ?? -1 : -1,
        dh: this.phase === 'cleared' && p.doorVote >= 0 ? Math.min(1, r2((this.tick - p.doorSince) / Math.round((this.rules.simulation.doorHoldSeconds ?? 1) / this.dt))) : 0,
        ti: p.title,
        pc: pendingPathChoices(this.data.classes[p.cls], p.paths, p.level, this.rules),
        bl: p.blessings.length,
      })),
      allies: this.allies.map((a) => ({ id: a.id, o: a.owner, k: a.kind, x: r2(a.x), y: r2(a.y), f: r2(a.f), at: this.tick - a.swing < 6 ? 1 : 0, ttl: r2(a.until - t) })),
      enemies: this.enemies.map((e) => ({
        id: e.id, ty: e.type, x: r2(e.x), y: r2(e.y), hp: Math.ceil(e.hp), mhp: e.maxHp,
        sn: e.stunUntil > t ? 1 : 0, sl: e.slowUntil > t ? 1 : 0,
        ...(e.elite ? { el: e.elite } : {}),
        ...(enemyState(e) ? { st: enemyState(e) } : {}),
        ...(e.state === 'windup' || e.state === 'charging' ? { ca: r2(Math.atan2(e.cdir.y, e.cdir.x)) } : {}),
        ...(e.burn ? { bu: 1 } : {}),
        ...(e.iq >= 2 ? { q: e.iq } : {}),
        ...(e.tauntUntil > t ? { tb: 1 } : {}),
        ...(e.aggro ? {} : { z: 1 }),
      })),
      boss: this.boss && !this.boss.dead ? { bid: this.boss.bid, x: r2(this.boss.x), y: r2(this.boss.y), hp: Math.ceil(this.boss.hp), mhp: this.boss.maxHp, ph: this.boss.phase, st: this.boss.state, sl: this.boss.slowUntil > t ? 1 : 0, bu: this.boss.burn ? 1 : 0 } : null,
      proj: this.projectiles.map((p) => ({ id: p.id, k: p.kind, x: r2(p.x), y: r2(p.y), a: r2(Math.atan2(p.dy, p.dx)), ...(p.ev ? { ev: p.ev } : {}) })),
      tele: this.effects.filter((e) => e.kind !== 'volley').map((e) => ({ k: e.kind, x: r2(e.x), y: r2(e.y), r: e.radius, in: r2((e.at - this.tick) * this.dt), ...(e.total ? { tt: e.total } : {}), ...(e.fx ? { c: e.fx } : {}) })),
      ch: this.chests.map((c) => ({ id: c.id, x: r2(c.x), y: r2(c.y), k: c.kind, o: c.opened ? 1 : 0, ...(c.locked && this.phase === 'fight' ? { l: 1 } : {}) })),
      fx,
    };
  }

  /** Données pour rejouer et vérifier la partie (UC-14). */
  record() {
    return { gameId: this.gameId, seed: this.seed, difficulty: this.difficulty, tier: this.tier, balance: this.balance, players: this.initialPlayers, inputs: this.inputLog };
  }
}
