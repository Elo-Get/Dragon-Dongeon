import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim, playBots } from './helpers.js';
import { replayGame, sameResult } from '../src/game/replay.js';

function clearRoom(sim) {
  for (const e of sim.enemies) e.hp = 0;
  if (sim.boss) sim.boss.hp = 0;
  return sim.step();
}

function goToNextRoom(sim) {
  const idx = sim.roomIndex;
  clearRoom(sim);
  let guard = 0;
  while (sim.roomIndex === idx && !sim.ended && guard++ < 800) sim.step(); // 30 s d'attente maximum devant les portails
}

test('salle terminée : porte ouverte, 2 objets et bonus d\'XP pour chaque joueur', () => {
  const sim = makeSim({ n: 2 });
  const events = clearRoom(sim);
  const ev = events.find((e) => e.type === 'roomCleared');
  assert.ok(ev);
  assert.equal(sim.phase, 'cleared');
  for (const pid of ['p0', 'p1']) {
    assert.equal(ev.rewards[pid].loot.length, 2);
    // 6 ennemis (100 XP) + 50 XP de bonus de salle
    assert.equal(ev.rewards[pid].xp, 150);
    assert.equal(ev.rewards[pid].gold, 34);
  }
});

test('la porte mène à la salle suivante quand les joueurs vivants l\'atteignent', () => {
  const sim = makeSim({ n: 1 });
  clearRoom(sim);
  const p = sim.players[0];
  p.x = sim.room.width - 1.5; p.y = sim.room.door.y + 1;
  sim.step();
  assert.equal(sim.roomIndex, 1);
});

test('entre deux salles : +30 % des PV max ; un joueur mort revient à 50 %', () => {
  const sim = makeSim({ n: 2, level: 10 }); // niveau 10 : pas de montée de niveau pendant le test
  const [a, b] = sim.players;
  a.hp = 10;
  b.alive = false; b.hp = 0;
  goToNextRoom(sim);
  assert.equal(sim.roomIndex, 1);
  assert.equal(a.hp, 10 + Math.round(a.stats.maxHp * 0.3));
  assert.equal(b.alive, true);
  assert.equal(b.hp, Math.round(b.stats.maxHp * 0.5));
});

test('échec si tous les joueurs sont hors combat en même temps ; gains des salles terminées conservés', () => {
  const sim = makeSim({ n: 2 });
  goToNextRoom(sim);
  for (const p of sim.players) { p.alive = false; p.hp = 0; }
  const events = sim.step();
  const end = events.find((e) => e.type === 'gameEnded');
  assert.equal(end.result.success, false);
  assert.equal(end.result.roomsCleared, 1);
  assert.equal(end.result.players[0].xp, 150, 'seule la salle 1 terminée compte');
});

test('PV des ennemis : facteur de salle × facteur coopératif', () => {
  const sim = makeSim({ n: 3 });
  const b = sim.enemies.find((e) => e.type === 'brulegriffe');
  assert.equal(b.maxHp, 40 * 1 * 2);
  goToNextRoom(sim);
  const b2 = sim.enemies.find((e) => e.type === 'brulegriffe');
  // salle 2 : facteur de salle 1,3 × facteur du portail choisi (rang E à S)
  assert.equal(b2.maxHp, Math.round(40 * 1.3 * sim.gate.factor * 2));
  assert.equal(b2.attack, Math.round(12 * 1.3 * sim.gate.factor));
});

test('boss : PV ×1,5 à 2 joueurs et passage en phase 2 sous 50 %', () => {
  const sim = makeSim({ n: 2 });
  for (let i = 0; i < 4; i++) goToNextRoom(sim);
  assert.equal(sim.room.isBoss, true);
  assert.equal(sim.boss.maxHp, Math.round(800 * sim.gate.factor * 1.5));
  sim.boss.hp = Math.floor(sim.boss.maxHp * 0.49);
  const events = sim.step();
  assert.ok(events.some((e) => e.type === 'bossPhase2'));
  assert.equal(sim.boss.phase, 2);
});

test('boss vaincu : victoire, 3 objets et score complet', () => {
  const sim = makeSim({ n: 1 });
  for (let i = 0; i < 4; i++) goToNextRoom(sim);
  const events = clearRoom(sim);
  const cleared = events.find((e) => e.type === 'roomCleared');
  assert.equal(cleared.rewards.p0.loot.length, 3);
  const end = events.find((e) => e.type === 'gameEnded');
  assert.equal(end.result.success, true);
  assert.equal(end.result.roomsCleared, 4);
  assert.equal(end.result.bossKilled, true);
});

test('déconnexion : retrait après 60 s, reconnexion possible avant', () => {
  const sim = makeSim({ n: 2 });
  for (const p of sim.players) p.hp = 1e9; // joueurs inactifs : on les rend increvables pour le test
  sim.setConnected('p1', false);
  for (let i = 0; i < 20 * 30; i++) sim.step();
  sim.setConnected('p1', true);
  for (let i = 0; i < 20 * 40; i++) sim.step();
  assert.equal(sim.players[1].removed, false);
  sim.setConnected('p1', false);
  let removed = false;
  for (let i = 0; i < 20 * 61 && !removed; i++) removed = sim.step().some((e) => e.type === 'playerRemoved');
  assert.equal(removed, true);
});

test('partie jouée par des bots de niveau 10 : victoire, ~1 500 XP et ~500 or par joueur', () => {
  const sim = makeSim({ n: 4, level: 10, seed: 2026 });
  playBots(sim, { seed: 4 });
  assert.equal(sim.result.success, true);
  for (const p of sim.result.players) {
    assert.ok(p.xp > 1300 && p.xp < 2000, `xp ${p.xp}`);
    assert.ok(p.gold > 400 && p.gold < 700, `or ${p.gold}`);
  }
});

test('rejeu : graine + entrées enregistrées redonnent exactement la même partie', () => {
  const sim = makeSim({ n: 3, level: 6, seed: 99 });
  sim.setConnected('p2', false);
  playBots(sim, { seed: 8, maxSeconds: 400 });
  const record = JSON.parse(JSON.stringify(sim.record()));
  assert.ok(sameResult(replayGame(record, data), sim.result));
  // une entrée falsifiée change le résultat : la vérification détecte la triche
  const tampered = JSON.parse(JSON.stringify(record));
  tampered.inputs = tampered.inputs.filter((x, i) => i % 3 !== 0);
  assert.equal(sameResult(replayGame(tampered, data), sim.result), false);
});
