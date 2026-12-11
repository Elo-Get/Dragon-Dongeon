// Simulation autoritaire d'une partie (sections 1, 3, 5, 6, 10 et 11 des règles).
// Le client n'envoie que des intentions ; tout est calculé ici, à pas fixe (20 Hz).
// La simulation est déterministe : graine + entrées horodatées (n° de tick) => même partie.
import { createRng, deriveSeed } from './rng.js';
import { generateRoom, publicRoom } from './dungeon.js';
import { playerStats, computeDamage, roomFactor, coopHpFactor, computeScore, levelForXp } from './stats.js';
import { rollLoot, rollMaterials } from './loot.js';
import { normalizeRanks, pointsAvailable, canUpgrade, skillValue, SLOTS, defaultSkin, resolveSkills, evolutionTier, evolutionTitle } from './skills.js';
import { moveCircle, resolveStuck, circleBlocked, lineOfSight, flowField, flowStep, dist, normalize, angleBetween, isBlocked } from './physics.js';

const r2 = (v) => Math.round(v * 100) / 100;
const DEG = Math.PI / 180;

export class GameSimulation {
  /**
   * @param {object} o
   * @param {string} o.gameId
   * @param {number} o.seed
   * @param {Array<{playerId,pseudo,cls,xp,equipment,consumables,skillRanks?,skin?,bag?}>} o.players
   * @param {object} o.data   données de jeu chargées
   * @param {object} o.balance paramètres d'équilibrage (instantané au lancement)
   */
  constructor({ gameId, seed, players, data, balance, difficulty }) {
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
    this.events = [];
    this.fx = [];
    this.inputLog = [];
    this.nextId = 1;
    this.phase = 'fight';
    this.roomIndex = 0;
    this.roomsCleared = 0;
    this.bossKilled = false;
    this.ended = false;
    this.result = null;
    this.initialPlayers = structuredClone(players);
    this.players = players.map((p, idx) => this.#createPlayer(p, idx));
    this.byId = new Map(this.players.map((p) => [p.playerId, p]));
    this.pendingInputs = new Map();
    this.#enterRoom(0, true, gates.difficulties[this.difficulty].start);
  }

  // ------------------------------------------------------------------ joueurs

  #createPlayer(p, idx) {
    const level = levelForXp(p.xp, this.rules);
    const stats = playerStats(this.data, p.cls, level, p.equipment);
    const bag = (p.bag ?? []).filter((id) => {
      const it = this.data.itemsById.get(id);
      return it && it.type !== 'consumable' && it.class === p.cls;
    });
    return {
      idx,
      playerId: p.playerId,
      pseudo: p.pseudo,
      cls: p.cls,
      equipment: { ...p.equipment },
      skin: p.skin ?? defaultSkin(this.data.classes[p.cls]),
      skillRanks: normalizeRanks(p.skillRanks),
      skills: resolveSkills(this.data.classes[p.cls], level),
      tier: evolutionTier(level, this.rules),
      title: evolutionTitle(this.data.classes[p.cls], level, this.rules),
      bag,
      pendingEquip: {},
      xp: p.xp,
      level,
      levelStart: level,
      stats,
      x: 0,
      y: 0,
      hp: stats.maxHp,
      alive: true,
      connected: true,
      disconnectedAt: null,
      removed: false,
      move: { x: 0, y: 0 },
      aim: { x: 1, y: 0 },
      facing: { x: 1, y: 0 },
      attacking: false,
      actions: [],
      ready: { basic: 0, q: 0, w: 0, e: 0, r: 0, potion: 0 },
      buffs: { elixirUntil: 0, warcryUntil: 0, warcryRed: 0, shield: 0, shieldUntil: 0, hasteUntil: 0, haste: 0, stealthUntil: 0, ambush: 0, ambushRadius: 0 },
      dash: null,
      spin: null,
      consumables: { 'potion-soin': p.consumables?.['potion-soin'] ?? 0, 'elixir-force': p.consumables?.['elixir-force'] ?? 0 },
      consumedSinceSave: {},
      pending: { xp: 0, gold: 0 },
      totals: { xp: 0, gold: 0, loot: [], materials: [] },
      kills: 0,
    };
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
    if (input.skill || cur.skill) merged.skill = input.skill || cur.skill;
    if (input.use || cur.use) merged.use = input.use || cur.use;
    if (input.upgrade || cur.upgrade) merged.upgrade = input.upgrade || cur.upgrade;
    if (input.equip || cur.equip) merged.equip = input.equip || cur.equip;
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

  /** Équipement porté, en attente (prochaine salle) et sac d'équipements de la classe : envoyé au joueur concerné. */
  #loadoutEvent(p) {
    this.events.push(this.loadout(p.playerId));
  }

  loadout(playerId) {
    const p = this.byId.get(playerId);
    if (!p) return null;
    return { type: 'loadout', playerId: p.playerId, equipment: { ...p.equipment }, pending: { ...p.pendingEquip }, bag: [...p.bag] };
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
    p.bag = bag.filter((id) => {
      const it = this.#item(id);
      return it && (it.type === 'weapon' || it.type === 'armor') && it.class === p.cls;
    });
    for (const [type, id] of Object.entries(p.pendingEquip)) if (!p.bag.includes(id)) delete p.pendingEquip[type];
    this.#loadoutEvent(p);
  }

  removePlayer(playerId, reason = 'left') {
    const p = this.byId.get(playerId);
    if (!p || p.removed) return;
    this.inputLog.push([this.tick, p.idx, { sys: 'remove', reason }]);
    p.removed = true;
    p.alive = false;
    this.events.push({ type: 'playerRemoved', playerId, reason, save: this.#consumptionSave(p, `remove`) });
  }

  #applyInput(p, input) {
    this.inputLog.push([this.tick, p.idx, input]);
    if (input.move) p.move = { x: input.move.x, y: input.move.y };
    if (input.aim) p.aim = { x: input.aim.x, y: input.aim.y };
    if (typeof input.attack === 'boolean') p.attacking = input.attack;
    // amélioration de sort et choix d'équipement : possibles même hors combat
    if (input.upgrade) this.#upgrade(p, input.upgrade);
    if (input.equip) this.#requestEquip(p, input.equip);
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

  /** Équiper un objet du sac : appliqué au début de la salle suivante (même objet une 2e fois = annuler). */
  #requestEquip(p, itemId) {
    const item = this.#item(itemId);
    if (!item || item.type === 'consumable' || item.class !== p.cls || !p.bag.includes(itemId)) return;
    if (p.pendingEquip[item.type] === itemId) delete p.pendingEquip[item.type];
    else p.pendingEquip[item.type] = itemId;
    this.#loadoutEvent(p);
  }

  #applyPendingEquip(p) {
    const changed = [];
    for (const type of ['weapon', 'armor']) {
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

  // ------------------------------------------------------------------ salles

  /** Rang du portail en cours et ses multiplicateurs (puissance, butin). */
  get gate() {
    return this.rules.gates.def[this.room?.rank ?? 'D'];
  }

  #enterRoom(index, first = false, rank = 'D') {
    this.roomIndex = index;
    const isBoss = index >= this.rules.dungeon.rooms;
    this.room = generateRoom(this.seed, index, this.data, isBoss, { rank, difficulty: this.difficulty });
    this.dungeon.rooms.push(this.room);
    this.path.push(rank);
    this.phase = 'fight';
    this.clearedAt = null;
    this.enemies = [];
    this.boss = null;
    this.projectiles = [];
    this.effects = [];
    this.allies = [];
    const n = this.activePlayers().length;
    const gate = this.gate;
    const factor = roomFactor(index, this.data) * gate.factor;
    const coop = coopHpFactor(n, this.balance);
    for (const s of this.room.spawns) this.#spawnEnemy(s.type, s.x, s.y, factor, coop, false);
    if (this.room.isBoss) {
      const b = this.data.enemies.boss;
      const hp = Math.round(b.pv * gate.factor * coop * this.balance.multiplicateurPVEnnemis);
      this.boss = {
        id: 'boss', x: this.room.bossSpawn.x, y: this.room.bossSpawn.y, hp, maxHp: hp,
        attack: Math.round(b.attaque * Math.sqrt(gate.factor)), defense: b.defense, radius: b.radius, phase: 1, state: 'idle',
        next: { charge: this.time + 2, salve: this.time + 3, nova: Infinity, invocation: Infinity },
        charge: null, nova: null, lastHitBy: null, stunUntil: 0, slowUntil: 0, slow: 0, boss: true,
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
          const ratio = p.hp / p.stats.maxHp;
          if (newLevel !== p.level) this.fx.push({ k: 'lvl', id: p.playerId, x: r2(p.x), y: r2(p.y) });
          p.level = newLevel;
          // évolution du champion : ses sorts deviennent leur version supérieure
          p.skills = resolveSkills(this.data.classes[p.cls], p.level);
          const tier = evolutionTier(p.level, this.rules);
          if (tier > p.tier) {
            p.tier = tier;
            p.title = evolutionTitle(this.data.classes[p.cls], p.level, this.rules);
            this.fx.push({ k: 'evolve', id: p.playerId, x: r2(p.x), y: r2(p.y), ev: tier });
            this.events.push({ type: 'evolved', playerId: p.playerId, tier, title: p.title, skills: p.skills.map((s) => s.name) });
          }
          p.stats = playerStats(this.data, p.cls, p.level, p.equipment);
          p.hp = Math.max(1, Math.round(ratio * p.stats.maxHp));
        }
        if (equipped.length) {
          this.events.push({
            type: 'playerEquipped', playerId: p.playerId,
            save: { saveId: `${this.gameId}:equip${index}:${p.playerId}`, cls: p.cls, xp: 0, gold: 0, loot: [], consumed: {}, equip: equipped, skillRanks: { ...p.skillRanks } },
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
      p.dash = null;
      p.spin = null;
    }
    if (first) for (const p of this.players) this.#loadoutEvent(p);
    this.events.push({ type: 'roomStarted', roomIndex: index, room: publicRoom(this.room), rank, path: [...this.path] });
  }

  #spawnEnemy(type, x, y, factor, coop, summoned) {
    const t = this.data.enemies.types[type];
    const hp = Math.round(t.pv * factor * coop * this.balance.multiplicateurPVEnnemis);
    const e = {
      id: `e${this.nextId++}`, type, behavior: t.behavior, x, y, hp, maxHp: hp,
      attack: Math.round(t.attaque * factor), defense: t.defense, range: t.range, cadence: t.cadence,
      speed: t.speed, radius: t.radius, ready: this.time + 0.5 + this.rng.next() * t.cadence,
      xp: t.xp * factor, gold: t.or * factor, summoned, lastHitBy: null, stunUntil: 0, slowUntil: 0, slow: 0,
    };
    this.enemies.push(e);
    return e;
  }

  #roomCleared() {
    const isBoss = this.room.isBoss;
    const gate = this.gate;
    const factor = roomFactor(this.roomIndex, this.data) * gate.factor;
    const context = isBoss ? 'boss' : 'salle';
    const rewards = {};
    for (const p of this.activePlayers()) {
      const xp = Math.round(p.pending.xp + (isBoss ? 0 : this.rules.progression.roomBonusXp * factor * this.balance.multiplicateurXP));
      const gold = Math.round(p.pending.gold);
      const lootRng = createRng(deriveSeed(this.seed, 'loot', this.roomIndex, p.idx)); // indice : rejeu possible même anonymisé
      const loot = rollLoot(lootRng, this.data, p.cls, context, this.balance.multiplicateurButinRare * gate.loot);
      const materials = rollMaterials(createRng(deriveSeed(this.seed, 'mat', this.roomIndex, p.idx)), this.data, context, gate.loot);
      p.xp += xp;
      p.totals.xp += xp;
      p.totals.gold += gold;
      p.totals.loot.push(...loot);
      p.totals.materials.push(...materials);
      // l'équipement gagné rejoint le sac : il pourra être équipé pour la salle suivante
      for (const id of loot) {
        const it = this.#item(id);
        if ((it.type === 'weapon' || it.type === 'armor') && it.class === p.cls) p.bag.push(id);
        else if (it.type === 'consumable') p.consumables[id] = (p.consumables[id] ?? 0) + 1;
      }
      rewards[p.playerId] = {
        saveId: `${this.gameId}:room${this.roomIndex}:${p.playerId}`,
        cls: p.cls, xp, gold, loot, materials, consumed: p.consumedSinceSave, skillRanks: { ...p.skillRanks },
      };
      p.pending = { xp: 0, gold: 0 };
      p.consumedSinceSave = {};
    }
    for (const p of this.activePlayers()) this.#loadoutEvent(p);
    if (isBoss) this.bossKilled = true;
    else this.roomsCleared++;
    this.events.push({ type: 'roomCleared', roomIndex: this.roomIndex, isBoss, rank: this.room.rank, rewards });
    if (isBoss) {
      this.#end(true);
    } else {
      this.phase = 'cleared';
      this.clearedAt = this.tick;
      this.projectiles = this.projectiles.filter((pr) => pr.from === 'player');
    }
  }

  #consumptionSave(p, tag) {
    const save = {
      saveId: `${this.gameId}:${tag}:${p.playerId}`, cls: p.cls, xp: 0, gold: 0, loot: [], consumed: p.consumedSinceSave,
      skillRanks: { ...p.skillRanks },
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
        removed: p.removed,
        finalSave: { ...this.#consumptionSave(p, 'end'), score, gameEnded: true },
      };
    });
    this.result = { gameId: this.gameId, seed: this.seed, difficulty: this.difficulty, path: [...this.path], success, reason, durationSeconds, roomsCleared: this.roomsCleared, bossKilled: this.bossKilled, ticks: this.tick, players };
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

    // 3. joueurs (ils traversent les monstres en les poussant) et leurs invocations
    for (const p of this.players) if (p.alive && !p.removed) this.#updatePlayer(p);
    this.#updateAllies();
    this.#pushEnemies();

    // 4. ennemis + boss (un joueur furtif n'est pas pris pour cible)
    if (this.phase === 'fight') {
      const targets = this.players.filter((p) => p.alive && !p.removed && p.buffs.stealthUntil <= this.time);
      if (targets.length) {
        this.field = flowField(this.room, targets);
        for (const e of this.enemies) this.#updateEnemy(e, targets);
        if (this.boss) this.#updateBoss(targets);
      }
      this.#separateEnemies();
      this.#pushEnemies();
    }
    this.#unstick();

    // 5. projectiles et effets différés
    this.#updateProjectiles();
    this.#updateEffects();

    // 6. morts et récompenses
    this.#collectDeaths();

    // 7. fin de salle / transition / échec
    if (this.phase === 'fight' && this.enemies.length === 0 && (!this.boss || this.boss.hp <= 0)) {
      this.#roomCleared();
    } else if (this.phase === 'cleared') {
      // vote : tous les joueurs devant le même portail ; sinon, au bout du délai, le plus choisi (ou le plus facile)
      const alive = this.players.filter((p) => p.alive && !p.removed && p.connected);
      const votes = alive.map((p) => this.#doorOf(p));
      const unanimous = alive.length > 0 && votes.every((v) => v >= 0 && v === votes[0]);
      const waited = (this.tick - this.clearedAt) * this.dt >= this.rules.simulation.doorWaitSeconds;
      if (unanimous || waited) {
        let pick = unanimous ? votes[0] : 0;
        if (!unanimous) {
          const count = this.room.doors.map((_, i) => votes.filter((v) => v === i).length);
          pick = count.indexOf(Math.max(...count));
        }
        const door = this.room.doors[pick] ?? this.room.doors[0];
        this.events.push({ type: 'gateChosen', roomIndex: this.roomIndex, rank: door.rank, boss: door.boss });
        this.#enterRoom(this.roomIndex + 1, false, door.rank);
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

  // ------------------------------------------------------------------ joueur

  #attackValue(p) {
    return p.stats.attack * (p.buffs.elixirUntil > this.time ? 1 + this.#item('elixir-force').effect.ratio : 1);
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
    const speed = this.rules.player.speed;
    p.facing = this.#aimDir(p);
    if (p.buffs.shieldUntil <= this.time) p.buffs.shield = 0;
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
      p.ready.basic = this.time + cls.basicAttack.cadence * haste;
      this.#basicAttack(p, cls.basicAttack);
    }
  }

  #useConsumable(p, itemId) {
    const item = this.#item(itemId);
    if (!item || item.type !== 'consumable' || (p.consumables[itemId] ?? 0) <= 0) return;
    if (item.effect.kind === 'heal') {
      if (this.time < p.ready.potion) return;
      p.ready.potion = this.time + item.effect.cooldown;
      p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(p.stats.maxHp * item.effect.ratio));
      this.fx.push({ k: 'heal', id: p.playerId, x: r2(p.x), y: r2(p.y) });
    } else if (item.effect.kind === 'attackBuff') {
      p.buffs.elixirUntil = this.time + item.effect.duration;
      this.fx.push({ k: 'buff', id: p.playerId, x: r2(p.x), y: r2(p.y) });
    }
    p.consumables[itemId]--;
    p.consumedSinceSave[itemId] = (p.consumedSinceSave[itemId] ?? 0) + 1;
  }

  /** n = 1..4 (q, w, e, r). Un sort de rang 0 n'est pas appris. */
  #useSkill(p, cls, n) {
    const slot = SLOTS[n - 1];
    const skill = slot && p.skills.find((s) => s.slot === slot);
    const rank = p.skillRanks[slot] ?? 0;
    if (!skill || rank < 1) return;
    if (this.time < p.ready[slot]) return;
    const v = (key) => skillValue(skill, key, rank);
    p.ready[slot] = this.time + v('cooldown');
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
        for (const t of this.#targetsInArc(p, dir, skill.range, skill.arc)) this.#hitEnemy(p, t, v('multiplier'));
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
          this.effects.push({ kind: 'rain', x: target.x, y: target.y, radius: skill.radius, at: this.tick + 4 + i * every, owner: id, mult: v('multiplier') });
        }
        this.fx.push({ k: 'cast', id, a, c: 'sky' });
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
          dealt += this.#damageEnemy(e, this.#attackValue(p), v('multiplier'), p.playerId, p);
          if (skill.slow) this.#slowEnemy(e, skill.slow, 2);
        }
        if (dealt > 0) p.hp = Math.min(p.stats.maxHp, p.hp + Math.round(dealt * skill.lifesteal));
        this.fx.push({ k: 'drain', id, x: r2(p.x), y: r2(p.y), r: skill.radius, ev });
        break;
      }
      case 'summon':
        this.#summon(p, skill.kind, v('count'), v('duration'), v('multiplier'));
        this.fx.push({ k: 'arise', id, x: r2(p.x), y: r2(p.y), ev });
        break;
      case 'domain': {
        for (const e of this.#allTargets()) if (dist(p, e) <= skill.radius + e.radius) this.#stunEnemy(e, v('fear'));
        this.#summon(p, skill.kind, v('count'), v('duration'), v('multiplier'));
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
    // au plus 8 ombres par joueur : les plus anciennes se dissipent
    const mine = this.allies.filter((a) => a.owner === p.playerId);
    if (mine.length > 8) {
      const drop = new Set(mine.slice(0, mine.length - 8).map((a) => a.id));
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
              this.#damageEnemy(e, atk, a.mult, owner.playerId);
            }
          } else {
            this.#damageEnemy(best, atk, a.mult, owner.playerId);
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
    if (e.boss) return; // le Gardien est insensible aux étourdissements
    e.stunUntil = Math.max(e.stunUntil, this.time + duration);
  }

  #slowEnemy(e, ratio, duration) {
    e.slow = e.boss ? ratio / 2 : ratio; // effet réduit de moitié sur le Gardien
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
      const dealt = this.#damageEnemy(e, this.#attackValue(p), mult * bonus, p.playerId, null, true);
      if (radius) {
        for (const o of this.#allTargets()) {
          if (o !== e && dist(o, e) <= radius + o.radius) this.#damageEnemy(o, this.#attackValue(p), mult * bonus * 0.6, p.playerId, null, true);
        }
      }
      this.fx.push({ k: 'ambush', id: p.playerId, x: r2(e.x), y: r2(e.y), r: radius });
      return dealt;
    }
    return this.#damageEnemy(e, this.#attackValue(p), mult, p.playerId);
  }

  /** Inflige des dégâts ; renvoie les dégâts réellement retirés (utile pour le vol de vie). */
  #damageEnemy(e, attack, mult, ownerId, _src = null, crit = false) {
    if (e.hp <= 0) return 0;
    const dmg = computeDamage(attack, mult, e.defense, this.rules, this.balance.multiplicateurDegats);
    const dealt = Math.min(dmg, e.hp);
    e.hp -= dmg;
    e.lastHitBy = ownerId ?? null;
    this.fx.push({ k: 'dmg', id: e.id, x: r2(e.x), y: r2(e.y - 0.6), v: dmg, t: crit ? 'c' : 'e' });
    return dealt;
  }

  #hitPlayer(p, attack, mult) {
    if (!p.alive || p.removed) return;
    let dmg = computeDamage(attack, mult, p.stats.defense, this.rules, 1);
    if (p.buffs.warcryUntil > this.time) {
      dmg = Math.max(1, Math.round(dmg * (1 - p.buffs.warcryRed)));
    }
    if (p.buffs.shield > 0) {
      const abs = Math.min(p.buffs.shield, dmg);
      p.buffs.shield -= abs;
      dmg -= abs;
    }
    if (dmg <= 0) return;
    p.hp -= dmg;
    this.fx.push({ k: 'dmg', id: p.playerId, x: r2(p.x), y: r2(p.y - 0.6), v: dmg, t: 'p' });
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      p.move = { x: 0, y: 0 };
      p.dash = null;
      p.spin = null;
      this.events.push({ type: 'playerDown', playerId: p.playerId });
    }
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
            this.#hitPlayer(p, pr.attack, pr.mult);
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
        this.fx.push({ k: 'rain', x: r2(ef.x), y: r2(ef.y), r: ef.radius });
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
      } else if (ef.kind === 'nova') {
        for (const p of this.players) {
          if (p.alive && !p.removed && dist(ef, p) <= ef.radius) this.#hitPlayer(p, this.boss?.attack ?? 0, ef.mult);
        }
        this.fx.push({ k: 'boom', x: r2(ef.x), y: r2(ef.y), r: ef.radius, fire: 1 });
        if (this.boss) this.boss.state = 'idle';
      }
    }
    this.effects = keep;
  }

  // ------------------------------------------------------------------ ennemis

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
    const dir = normalize(target.x - e.x, target.y - e.y);
    this.#spawnProjectile(e, dir, speed, e.range + 2, 1, e.type === 'pretreCendres' ? 'holy' : 'ash');
    this.fx.push({ k: 'cast', id: e.id, a: r2(Math.atan2(dir.y, dir.x)) });
  }

  #updateEnemy(e, targets) {
    if (e.hp <= 0 || targets.length === 0) return;
    const def = this.data.enemies.types[e.type];
    if (e.stunUntil > this.time) return; // étourdi : ni déplacement ni attaque
    const { target, d } = this.#nearest(e, targets);
    const canAct = this.time >= e.ready;
    if (e.behavior === 'melee') {
      if (d <= e.range + this.rules.player.radius) {
        if (canAct) {
          e.ready = this.time + e.cadence;
          this.#hitPlayer(target, e.attack, 1);
          this.fx.push({ k: 'claw', id: e.id, x: r2(target.x), y: r2(target.y), a: r2(Math.atan2(target.y - e.y, target.x - e.x)) });
        }
      } else {
        this.#chase(e, target);
      }
    } else if (e.behavior === 'ranged') {
      const los = lineOfSight(this.room, e.x, e.y, target.x, target.y);
      if (d < def.keepMin) this.#flee(e, target);
      else if (d > def.keepMax || !los) this.#chase(e, target);
      if (canAct && los && d <= e.range) {
        e.ready = this.time + e.cadence;
        this.#enemyShoot(e, target, def.projectileSpeed);
      }
    } else if (e.behavior === 'support') {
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
    }
  }

  /**
   * Poussée douce façon MOBA : un joueur n'est jamais bloqué par un monstre, il le repousse
   * (le Gardien, trop lourd, se laisse simplement traverser). La poussée passe par moveCircle :
   * un monstre ne peut pas être poussé dans un mur.
   */
  #pushEnemies() {
    const pr = this.rules.player.radius;
    const k = this.rules.player.pushStrength ?? 0.6;
    for (const p of this.players) {
      if (!p.alive || p.removed) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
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

  #updateBoss(targets) {
    const b = this.boss;
    if (b.hp <= 0 || targets.length === 0) return;
    const def = this.data.enemies.boss;
    if (b.phase === 1 && b.hp < b.maxHp * def.phase2Threshold) {
      b.phase = 2;
      b.state = 'idle';
      b.charge = null;
      b.next = { charge: this.time + 1, salve: Infinity, nova: this.time + 3, invocation: this.time + 2 };
      this.events.push({ type: 'bossPhase2' });
      this.fx.push({ k: 'phase2', x: r2(b.x), y: r2(b.y) });
    }
    const attacks = Object.fromEntries(def.phases[String(b.phase)].map((a) => [a.id, a]));
    const speedMult = (b.phase === 2 ? 1 + def.phase2SpeedBonus : 1) * this.#speedMult(b);

    if (b.state === 'charging') {
      const c = b.charge;
      const step = c.speed * this.dt;
      const moved = moveCircle(this.room, b, c.dx * step, c.dy * step, b.radius);
      for (const p of targets) {
        if (!c.hit.has(p.playerId) && dist(b, p) <= c.hitRange) {
          c.hit.add(p.playerId);
          this.#hitPlayer(p, b.attack, c.mult);
        }
      }
      if (!moved || this.time >= c.until) { b.state = 'idle'; b.charge = null; }
      return;
    }
    if (b.state === 'novaWindup') return; // immobile pendant l'annonce au sol

    const { target, d } = this.#nearest(b, targets);
    if (attacks.nova && this.time >= b.next.nova) {
      b.next.nova = this.time + attacks.nova.interval;
      b.state = 'novaWindup';
      this.effects.push({ kind: 'nova', x: b.x, y: b.y, radius: attacks.nova.radius, at: this.tick + Math.round(attacks.nova.telegraph / this.dt), mult: attacks.nova.multiplier });
      return;
    }
    if (attacks.invocation && this.time >= b.next.invocation) {
      b.next.invocation = this.time + attacks.invocation.interval;
      const factor = roomFactor(def.summonFactorRoom, this.data) * this.gate.factor;
      const coop = coopHpFactor(this.activePlayers().length, this.balance);
      for (let i = 0; i < attacks.invocation.count; i++) {
        const angle = this.rng.next() * Math.PI * 2;
        let x = b.x + Math.cos(angle) * 2;
        let y = b.y + Math.sin(angle) * 2;
        if (circleBlocked(this.room, x, y, 0.4)) { x = b.x; y = b.y; }
        this.#spawnEnemy(attacks.invocation.type, x, y, factor, coop, true);
      }
      this.fx.push({ k: 'summon', x: r2(b.x), y: r2(b.y) });
    }
    if (attacks.charge && this.time >= b.next.charge) {
      b.next.charge = this.time + attacks.charge.interval;
      const victim = targets[Math.floor(this.rng.next() * targets.length)];
      const dir = normalize(victim.x - b.x, victim.y - b.y);
      b.state = 'charging';
      b.charge = { dx: dir.x, dy: dir.y, speed: attacks.charge.chargeSpeed, until: this.time + attacks.charge.maxDuration, hit: new Set(), hitRange: attacks.charge.hitRange, mult: attacks.charge.multiplier };
      return;
    }
    if (attacks.salve && this.time >= b.next.salve) {
      b.next.salve = this.time + attacks.salve.interval;
      const base = Math.atan2(target.y - b.y, target.x - b.x);
      const n = attacks.salve.projectiles;
      for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * (attacks.salve.spread / (n - 1)) * DEG;
        this.#spawnProjectile(b, { x: Math.cos(a), y: Math.sin(a) }, attacks.salve.speed, attacks.salve.range, attacks.salve.multiplier, 'ember');
      }
    }
    if (d > 2.5) {
      if (lineOfSight(this.room, b.x, b.y, target.x, target.y)) {
        const dir = normalize(target.x - b.x, target.y - b.y);
        moveCircle(this.room, b, dir.x * def.speed * speedMult * this.dt, dir.y * def.speed * speedMult * this.dt, b.radius);
      } else {
        const s = flowStep(this.room, this.field, b.x, b.y, false);
        if (s) {
          const dir = normalize(s.x - b.x, s.y - b.y);
          moveCircle(this.room, b, dir.x * def.speed * speedMult * this.dt, dir.y * def.speed * speedMult * this.dt, b.radius);
        }
      }
    }
  }

  // ------------------------------------------------------------------ morts

  #collectDeaths() {
    const mXp = this.balance.multiplicateurXP;
    const survivors = [];
    for (const e of this.enemies) {
      if (e.hp > 0) { survivors.push(e); continue; }
      const killer = this.byId.get(e.lastHitBy);
      if (killer) killer.kills++;
      for (const p of this.activePlayers()) {
        p.pending.xp += e.xp * mXp;
        p.pending.gold += e.gold;
      }
      this.fx.push({ k: 'death', id: e.id, x: r2(e.x), y: r2(e.y), type: e.type });
    }
    this.enemies = survivors;
    if (this.boss && this.boss.hp <= 0 && !this.boss.dead) {
      this.boss.dead = true;
      this.boss.hp = 0;
      const def = this.data.enemies.boss;
      const killer = this.byId.get(this.boss.lastHitBy);
      if (killer) killer.kills++;
      for (const p of this.activePlayers()) {
        p.pending.xp += def.xp * mXp;
        p.pending.gold += def.or;
      }
      this.enemies = []; // les invocations disparaissent avec le boss
      this.effects = this.effects.filter((ef) => ef.kind !== 'nova');
      this.fx.push({ k: 'death', x: r2(this.boss.x), y: r2(this.boss.y), type: 'boss' });
    }
  }

  // ------------------------------------------------------------------ état diffusé

  snapshot() {
    const fx = this.fx;
    this.fx = [];
    const t = this.time;
    return {
      t: this.tick,
      room: this.roomIndex,
      rw: this.room.width,
      rh: this.room.height,
      phase: this.phase,
      door: this.phase === 'cleared',
      rank: this.room.rank,
      dl: this.phase === 'cleared' ? Math.max(0, r2(this.rules.simulation.doorWaitSeconds - (this.tick - this.clearedAt) * this.dt)) : 0,
      players: this.players.filter((p) => !p.removed).map((p) => ({
        id: p.playerId, n: p.pseudo, c: p.cls, x: r2(p.x), y: r2(p.y), hp: p.hp, mhp: p.stats.maxHp,
        a: p.alive ? 1 : 0, on: p.connected ? 1 : 0, lv: p.level,
        f: r2(Math.atan2(p.facing.y, p.facing.x)),
        sh: p.buffs.shield, el: p.buffs.elixirUntil > t ? 1 : 0, wc: p.buffs.warcryUntil > t ? 1 : 0,
        cd: [...SLOTS.map((s) => Math.max(0, r2(p.ready[s] - t))), Math.max(0, r2(p.ready.potion - t))],
        rk: SLOTS.map((s) => p.skillRanks[s]),
        sp: pointsAvailable(p.skillRanks, p.level),
        it: [p.consumables['potion-soin'], p.consumables['elixir-force']],
        k: p.kills,
        ds: p.dash ? (p.dash.kind === 'roll' ? 2 : 1) : 0,
        sn: p.spin ? 1 : 0,
        hs: p.buffs.hasteUntil > t ? 1 : 0,
        ev: p.tier,
        st: p.buffs.stealthUntil > t ? 1 : 0,
        dr: this.phase === 'cleared' ? this.#doorOf(p) : -1,
        ti: p.title,
      })),
      allies: this.allies.map((a) => ({ id: a.id, o: a.owner, k: a.kind, x: r2(a.x), y: r2(a.y), f: r2(a.f), at: this.tick - a.swing < 6 ? 1 : 0, ttl: r2(a.until - t) })),
      enemies: this.enemies.map((e) => ({
        id: e.id, ty: e.type, x: r2(e.x), y: r2(e.y), hp: e.hp, mhp: e.maxHp,
        sn: e.stunUntil > t ? 1 : 0, sl: e.slowUntil > t ? 1 : 0,
      })),
      boss: this.boss && !this.boss.dead ? { x: r2(this.boss.x), y: r2(this.boss.y), hp: this.boss.hp, mhp: this.boss.maxHp, ph: this.boss.phase, st: this.boss.state, sl: this.boss.slowUntil > t ? 1 : 0 } : null,
      proj: this.projectiles.map((p) => ({ id: p.id, k: p.kind, x: r2(p.x), y: r2(p.y), a: r2(Math.atan2(p.dy, p.dx)), ...(p.ev ? { ev: p.ev } : {}) })),
      tele: this.effects.filter((e) => e.kind !== 'volley').map((e) => ({ k: e.kind, x: r2(e.x), y: r2(e.y), r: e.radius, in: r2((e.at - this.tick) * this.dt) })),
      fx,
    };
  }

  /** Données pour rejouer et vérifier la partie (UC-14). */
  record() {
    return { gameId: this.gameId, seed: this.seed, difficulty: this.difficulty, balance: this.balance, players: this.initialPlayers, inputs: this.inputLog };
  }
}
