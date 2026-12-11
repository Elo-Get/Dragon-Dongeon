import { getGameData } from '../src/game/gameData.js';
import { GameSimulation } from '../src/game/simulation.js';
import { botInput } from '../src/game/bot.js';
import { createRng } from '../src/game/rng.js';
import { xpForLevel } from '../src/game/stats.js';
import { autoRanks } from '../src/game/skills.js';

export const data = getGameData();
export const balance = { ...data.balanceDefaults };

export function makePlayers(n, level = 1, classes = ['guerrier', 'mage', 'archer', 'guerrier']) {
  return Array.from({ length: n }, (_, i) => ({
    playerId: `p${i}`,
    pseudo: `Bot${i}`,
    cls: classes[i],
    xp: xpForLevel(level, data.rules),
    equipment: { ...data.rules.starter.equipment[classes[i]] },
    consumables: { 'potion-soin': 3, 'elixir-force': 1 },
    skillRanks: autoRanks(level, data.classes[classes[i]], data.rules),
  }));
}

export function makeSim({ n = 1, level = 1, seed = 42, bal = balance, classes, difficulty } = {}) {
  return new GameSimulation({ gameId: 'test', seed, players: makePlayers(n, level, classes), data, balance: bal, difficulty });
}

/**
 * Termine la salle en cours, étages compris : tue les monstres, descend chaque escalier,
 * jusqu'à l'ouverture des portails (ou la fin de partie). Renvoie les événements émis.
 */
export function clearAll(sim) {
  const events = [];
  for (let guard = 0; guard < 10 && !sim.ended; guard++) {
    for (const e of sim.enemies) e.hp = 0;
    if (sim.boss) sim.boss.hp = 0;
    events.push(...sim.step());
    if (sim.phase !== 'stairs') break;
    const st = sim.room.stairs;
    const floor = sim.floor;
    for (let k = 0; k < 40 && sim.floor === floor && !sim.ended; k++) {
      for (const p of sim.players) if (p.alive && !p.removed) { p.x = st.x; p.y = st.y; }
      events.push(...sim.step());
    }
  }
  return events;
}

/** Place le joueur devant un portail et attend le vote (1 s) : renvoie les événements émis. */
export function enterDoor(sim, i = 0, player = sim.players[0]) {
  const idx = sim.roomIndex;
  const events = [];
  for (let k = 0; k < 40 && sim.roomIndex === idx && !sim.ended; k++) {
    const d = sim.room.doors[i];
    player.x = sim.room.width - 1.5; player.y = d.y + 1;
    events.push(...sim.step());
  }
  return events;
}

/** Fait jouer des bots jusqu'à la fin (ou maxSeconds). Retourne la liste des événements. */
export function playBots(sim, { maxSeconds = 600, seed = 1 } = {}) {
  const rng = createRng(seed);
  const events = [];
  while (!sim.ended && sim.tick < maxSeconds * 20) {
    const snap = sim.snapshot();
    if (sim.tick % 2 === 0) for (const p of sim.players) sim.queueInput(p.playerId, botInput(snap, p.playerId, rng.next, sim.room));
    events.push(...sim.step());
  }
  return events;
}

/** File Redis minimale (liste) pour tester la file des sauvegardes sans serveur Redis. */
export class FakeRedisList {
  constructor() { this.lists = new Map(); this.down = false; }
  #l(k) { if (this.down) throw new Error('redis down'); if (!this.lists.has(k)) this.lists.set(k, []); return this.lists.get(k); }
  async rpush(k, v) { this.#l(k).push(v); }
  async lindex(k, i) { return this.#l(k)[i] ?? null; }
  async lpop(k) { return this.#l(k).shift() ?? null; }
  async llen(k) { return this.#l(k).length; }
}

export const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
