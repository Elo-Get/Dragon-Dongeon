// Rejoue une partie enregistrée (graine + entrées horodatées) et renvoie le résultat recalculé.
// Sert à vérifier une partie : le résultat rejoué doit être identique au résultat enregistré.
import { GameSimulation } from './simulation.js';

export function replayGame(record, data, { maxTicks = 20 * 60 * 60 } = {}) {
  const sim = new GameSimulation({
    gameId: record.gameId,
    seed: record.seed,
    players: structuredClone(record.players),
    data,
    balance: record.balance,
    difficulty: record.difficulty,
    tier: record.tier ?? 1,
  });
  // L'enregistrement relit ses propres entrées : on neutralise le journal pendant le rejeu.
  const byTick = new Map();
  for (const entry of record.inputs) {
    const [t] = entry;
    if (!byTick.has(t)) byTick.set(t, []);
    byTick.get(t).push(entry);
  }
  const ids = sim.players.map((p) => p.playerId);
  while (!sim.ended && sim.tick < maxTicks) {
    for (const [, idx, payload] of byTick.get(sim.tick) ?? []) {
      const pid = ids[idx];
      if (payload.sys === 'disconnect') sim.setConnected(pid, false);
      else if (payload.sys === 'reconnect') sim.setConnected(pid, true);
      else if (payload.sys === 'sync') sim.syncInventory(pid, payload);
      else if (payload.sys === 'remove') { if (payload.reason !== 'timeout') sim.removePlayer(pid, payload.reason); }
      else sim.queueInput(pid, payload);
    }
    sim.step();
  }
  return sim.result;
}

/** Compare deux résultats sur ce qui compte (scores, gains, butin, issue). */
export function sameResult(a, b) {
  if (!a || !b) return false;
  const norm = (r) => JSON.stringify({
    success: r.success, roomsCleared: r.roomsCleared, bossKilled: r.bossKilled, ticks: r.ticks,
    players: r.players.map((p) => ({ id: p.playerId, k: p.kills, s: p.score, xp: p.xp, g: p.gold, l: p.loot })),
  });
  return norm(a) === norm(b);
}
