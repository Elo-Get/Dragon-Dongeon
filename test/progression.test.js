import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { xpForLevel, levelForXp, classStatsAtLevel, playerStats, computeScore } from '../src/game/stats.js';
import { applyRewards, newPlayerDoc } from '../src/game/player.js';

test('table d\'XP : 100 × (n − 1)² (section 4)', () => {
  const expected = { 1: 0, 2: 100, 3: 400, 4: 900, 5: 1600, 6: 2500, 8: 4900, 10: 8100, 12: 12100, 15: 19600, 18: 28900, 20: 36100 };
  for (const [lvl, xp] of Object.entries(expected)) assert.equal(xpForLevel(Number(lvl), data.rules), xp);
});

test('niveau atteint selon l\'XP cumulée, plafonné au niveau maximal (progression très longue au-delà de 60)', () => {
  assert.equal(levelForXp(0, data.rules), 1);
  assert.equal(levelForXp(99, data.rules), 1);
  assert.equal(levelForXp(100, data.rules), 2);
  assert.equal(levelForXp(8099, data.rules), 9);
  assert.equal(levelForXp(8100, data.rules), 10);
  assert.equal(levelForXp(xpForLevel(20, data.rules), data.rules), 20);
  assert.equal(levelForXp(xpForLevel(21, data.rules) - 1, data.rules), 20);
  const max = data.rules.progression.maxLevel;
  assert.equal(levelForXp(1e15, data.rules), max);
  assert.equal(levelForXp(xpForLevel(max, data.rules) - 1, data.rules), max - 1);
  // chaque niveau au-delà de 20 coûte plus cher que le précédent
  for (let n = 21; n < max; n++) assert.ok(xpForLevel(n + 1, data.rules) - xpForLevel(n, data.rules) >= xpForLevel(n, data.rules) - xpForLevel(n - 1, data.rules));
});

test('statistiques de classe (arrondi inférieur) : le guerrier a le plus de PV, d\'attaque et de défense', () => {
  const table = {
    guerrier: { 1: [140, 14, 7], 5: [196, 20, 9], 10: [266, 27, 12], 15: [336, 35, 15], 20: [406, 42, 18] },
    mage: { 1: [78, 11, 2], 5: [106, 15, 3], 10: [141, 21, 4], 15: [176, 27, 5], 20: [211, 32, 6] },
    archer: { 1: [85, 11, 3], 5: [117, 15, 4], 10: [157, 21, 6], 15: [197, 27, 7], 20: [237, 32, 9] },
  };
  for (const [cls, rows] of Object.entries(table)) {
    for (const [lvl, [pv, att, def]] of Object.entries(rows)) {
      assert.deepEqual(classStatsAtLevel(data.classes[cls], Number(lvl)), { pv, attaque: att, defense: def }, `${cls} niv. ${lvl}`);
    }
  }
});

test('statistiques effectives = classe + arme + armure', () => {
  const s = playerStats(data, 'mage', 1, { weapon: 'baton-chene', armor: 'robe-lin' });
  assert.deepEqual(s, { maxHp: 88, attack: 11 + 4 + 1, defense: 3 });
});

test('les gains de fin de salle font monter de niveau et sont idempotents', () => {
  const p = newPlayerDoc({ id: 'x', pseudo: 'Test', passwordHash: 'h' }, data);
  const rewards = { saveId: 's1', cls: 'archer', xp: 450, gold: 30, loot: ['arc-long'], consumed: { 'potion-soin': 1 } };
  const r1 = applyRewards(p, rewards, data);
  assert.equal(r1.player.characters.archer.level, 3);
  assert.equal(r1.player.gold, p.gold + 30);
  assert.equal(r1.player.inventory.find((s) => s.itemId === 'potion-soin').qty, 2);
  const r2 = applyRewards(r1.player, rewards, data);
  assert.equal(r2.alreadyApplied, true, 'un même saveId ne doit pas être appliqué deux fois');
});

test('formule de score (section 11), minimum 0', () => {
  assert.equal(computeScore({ kills: 13, roomsCleared: 4, bossKilled: true, durationSeconds: 94 }, data.rules), 130 + 400 + 500 - 47);
  assert.equal(computeScore({ kills: 0, roomsCleared: 0, bossKilled: false, durationSeconds: 500 }, data.rules), 0);
});
