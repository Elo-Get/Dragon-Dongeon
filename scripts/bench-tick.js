// ENF-02 : durée de traitement d'un tick pour une salle de 4 joueurs (objectif < 5 ms, cycle de 20 Hz).
// Usage : node scripts/bench-tick.js [parties=20]
import { performance } from 'node:perf_hooks';
import { getGameData } from '../src/game/gameData.js';
import { GameSimulation } from '../src/game/simulation.js';
import { botInput } from '../src/game/bot.js';
import { createRng } from '../src/game/rng.js';

const data = getGameData();
const games = Number(process.argv[2] ?? 20);
const classes = ['guerrier', 'mage', 'archer', 'mage'];
const times = [];
let wins = 0;
for (let g = 0; g < games; g++) {
  const level = 6 + (g % 8);
  const players = classes.map((cls, i) => ({
    playerId: `p${i}`, pseudo: `Bot${i}`, cls, xp: 100 * (level - 1) ** 2,
    equipment: data.rules.starter.equipment[cls], consumables: { 'potion-soin': 3, 'elixir-force': 1 },
  }));
  const sim = new GameSimulation({ gameId: `bench${g}`, seed: 1000 + g, players, data, balance: data.balanceDefaults });
  const rng = createRng(g);
  while (!sim.ended && sim.tick < 20 * 900) {
    const snap = sim.snapshot();
    for (const p of players) sim.queueInput(p.playerId, botInput(snap, p.playerId, rng.next, sim.room));
    const t0 = performance.now();
    sim.step();
    sim.snapshot();
    times.push(performance.now() - t0);
  }
  if (sim.result?.success) wins++;
}
times.sort((a, b) => a - b);
const pct = (p) => times[Math.min(times.length - 1, Math.ceil(times.length * p) - 1)].toFixed(3);
const avg = (times.reduce((a, b) => a + b, 0) / times.length).toFixed(3);
console.log(`Parties simulées : ${games} (4 joueurs, ${wins} victoires) — ${times.length} ticks mesurés`);
console.log(`Durée d'un tick (simulation + instantané) : moyenne ${avg} ms · p50 ${pct(0.5)} ms · p95 ${pct(0.95)} ms · p99 ${pct(0.99)} ms · max ${times[times.length - 1].toFixed(3)} ms`);
console.log(`Objectif ENF-02 (< 5 ms) : ${Number(pct(0.99)) < 5 ? 'ATTEINT' : 'NON ATTEINT'} (p99)`);
console.log(`Budget à 20 Hz : 50 ms par tick → ~${Math.floor(50 / Number(avg))} salles de 4 joueurs par cœur en théorie`);
