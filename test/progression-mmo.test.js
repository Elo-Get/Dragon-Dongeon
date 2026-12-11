// Progression longue : paliers, taille du groupe, portails mystère, objets uniques, enchantement, maîtrise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim, makePlayers, balance, enterDoor, clearAll } from './helpers.js';
import { GameSimulation } from '../src/game/simulation.js';
import { xpForLevel } from '../src/game/stats.js';
import { rollItem } from '../src/game/loot.js';
import { createRng } from '../src/game/rng.js';
import { newPlayerDoc, applyRewards, equip, enchant, enchantPlan, upgradeMastery, publicProfile } from '../src/game/player.js';
import { tierScaling, masteryPoints, enchantMods } from '../src/game/progression.js';
import { effectiveStats } from '../src/game/mods.js';

const clear = (sim) => clearAll(sim);
/** Première graine dont la 1re salle (étages compris) propose le portail mystère voulu ; la partie est déjà prête devant. */
const withMystery = (kind) => {
  for (let seed = 1; seed < 800; seed++) {
    const sim = makeSim({ n: 1, level: 12, seed });
    clear(sim);
    const i = sim.room.doors.findIndex((d) => d.mystery === kind);
    if (i >= 0) return { sim, i };
  }
  throw new Error(`aucune graine avec le portail ${kind}`);
};
const doc = (extra = {}) => ({ ...newPlayerDoc({ id: 'p1', pseudo: 'Chasseur', passwordHash: 'h' }, data), ...extra });

test('groupe : plus de salles à plusieurs (roomsByParty) ; plus d\'élites et de monstres', () => {
  const R = data.rules.dungeon.roomsByParty;
  for (const n of [1, 2, 4]) assert.equal(makeSim({ n }).roomsTotal, R[n]);
  assert.ok(R[4] > R[1]);
  let solo = 0;
  let four = 0;
  for (let seed = 0; seed < 30; seed++) {
    solo += makeSim({ n: 1, seed }).room.spawns.length;
    four += makeSim({ n: 4, seed }).room.spawns.length;
  }
  assert.ok(four > solo * 1.2, `${four} vs ${solo}`);
});

test('paliers : monstres plus résistants et récompenses plus fortes ; le boss vaincu débloque le palier suivant', () => {
  const mk = (tier) => new GameSimulation({ gameId: 't', seed: 3, players: makePlayers(1, 10), data, balance, tier });
  const t1 = mk(1);
  const t5 = mk(5);
  const s = tierScaling(data.rules, 5);
  assert.ok(Math.abs(t5.enemies[0].maxHp - t1.enemies[0].maxHp * s.hp) <= 2);
  assert.ok(t5.enemies[0].maxHp > t1.enemies[0].maxHp * 1.5 && t5.enemies[0].xp > t1.enemies[0].xp * 1.3);
  // fin de partie : tierCleared dans la sauvegarde finale
  for (let i = 0; i < t5.roomsTotal; i++) { clear(t5); enterDoor(t5, 0); }
  assert.equal(t5.room.isBoss, true);
  const end = clear(t5).find((e) => e.type === 'gameEnded');
  assert.equal(end.result.tier, 5);
  const save = end.result.players[0].finalSave;
  assert.equal(save.tierCleared, 5);
  const { player } = applyRewards(doc({ maxTier: 5 }), { ...save, cls: 'guerrier' }, data);
  assert.equal(player.maxTier, 6);
  assert.equal(publicProfile(player, data).maxTier, 6);
});

test('portail mystère : gobelin du trésor qui s\'enfuit, ou coffre mystère s\'il est abattu', () => {
  const sim = makeSim({ n: 1, level: 12, seed: 5 });
  clear(sim);
  const i = sim.room.doors.findIndex((d) => d.mystery === 'tresor');
  assert.ok(i >= 0, 'portail mystère attendu pour cette graine');
  enterDoor(sim, i);
  assert.equal(sim.room.event, 'tresor');
  const gob = sim.enemies.find((e) => e.type === 'gobelinTresor');
  assert.ok(gob && gob.aggro);
  // abattu : un coffre mystère apparaît là où il tombe
  gob.hp = 0;
  const ev = sim.step();
  assert.ok(ev.some((e) => e.type === 'mystery' && e.state === 'won'));
  assert.ok(sim.chests.some((c) => c.kind === 'mystere'));
  // autre partie : on le laisse fuir
  const sim2 = makeSim({ n: 1, level: 12, seed: 5 });
  clear(sim2);
  enterDoor(sim2, i);
  for (const p of sim2.players) p.hp = 1e9;
  let escaped = false;
  for (let k = 0; k < 20 * 40 && !escaped; k++) escaped = sim2.step().some((e) => e.type === 'mystery' && e.state === 'escaped');
  assert.ok(escaped);
  assert.ok(!sim2.chests.some((c) => c.kind === 'mystere'));
});

test('arène du Système : 3 vagues puis un coffre mystère ; sanctuaire : coffre scellé jusqu\'à la victoire', () => {
  const { sim, i: ai } = withMystery('arene');
  enterDoor(sim, ai);
  assert.equal(sim.room.event, 'arene');
  const waves = [];
  for (let w = 0; w < 3; w++) {
    const ev = clear(sim);
    waves.push(...ev.filter((e) => e.type === 'mystery').map((e) => e.state));
  }
  assert.deepEqual(waves, ['wave', 'wave', 'won']);
  assert.ok(sim.chests.some((c) => c.kind === 'mystere' && !c.opened));

  const { sim: s2, i: si } = withMystery('sanctuaire');
  enterDoor(s2, si);
  const chest = s2.chests.find((c) => c.kind === 'mystere');
  assert.ok(chest && chest.locked && s2.enemies.every((e) => e.elite));
  const p = s2.players[0];
  p.hp = 1e9;
  p.x = chest.x; p.y = chest.y;
  s2.step();
  assert.equal(chest.opened, false, 'scellé pendant le combat');
  clear(s2);
  p.x = chest.x; p.y = chest.y;
  s2.step();
  assert.equal(chest.opened, true);
});

test('objets uniques : un seul exemplaire par compte, le double devient un éclat d\'unique', () => {
  const base = doc();
  const r1 = applyRewards(base, { saveId: 'a', cls: 'guerrier', xp: 0, gold: 0, loot: ['u-sceau-portail', 'u-sceau-portail'] }, data).player;
  assert.equal(r1.inventory.filter((s) => s.itemId === 'u-sceau-portail').length, 1);
  assert.ok(r1.inventory.some((s) => s.itemId === 'eclat-unique'));
  assert.deepEqual(r1.uniquesFound, ['u-sceau-portail']);
  // aucun objet unique dans les tirages ordinaires
  const rng = createRng(1);
  for (let i = 0; i < 2000; i++) assert.ok(!data.itemsById.get(rollItem(rng, data, 'mage', 'boss', 20, { level: 60 })).unique);
});

test('gammes de niveau : butin adapté au niveau, équipement refusé sous le niveau requis', () => {
  const rng = createRng(4);
  const lv = (level) => Array.from({ length: 300 }, () => data.itemsById.get(rollItem(rng, data, 'archer', 'salle', 1, { forceEquipment: true, level })).minLevel ?? 1);
  assert.ok(lv(5).every((l) => l === 1));
  const at30 = lv(30);
  assert.ok(at30.filter((l) => l === 25).length > at30.length / 2 && at30.every((l) => l <= 25));
  const p = doc({ inventory: [{ itemId: 'arc-solaire-45', qty: 1 }] });
  assert.throws(() => equip(p, 'archer', 0, data), { code: 'LEVEL_TOO_LOW' });
});

test('enchantement : coût payé, chance qui baisse, échec sans perte de niveau et chance de « pitié »', () => {
  let p = doc({ gold: 1e6, inventory: [{ itemId: 'eclat-braise', qty: 10 }, { itemId: 'eclat-braise', qty: 10 }, { itemId: 'pierre-eveil', qty: 10 }] });
  for (let i = 0; i < 3; i++) p = enchant(p, 'mage', 'weapon', data, 0.99).player; // +1 à +3 : 100 %
  assert.equal(p.characters.mage.enchant.weapon, 3);
  const plan = enchantPlan(p, 'mage', 'weapon', data);
  assert.equal(plan.to, 4);
  assert.ok(plan.chance < 1);
  const fail = enchant(p, 'mage', 'weapon', data, 0.999);
  assert.equal(fail.success, false);
  assert.equal(fail.player.characters.mage.enchant.weapon, 3);
  assert.ok(fail.player.gold < p.gold);
  assert.ok(enchantPlan(fail.player, 'mage', 'weapon', data).chance > plan.chance);
  // l'enchantement renforce l'attaque
  const ch = fail.player.characters.mage;
  const plain = effectiveStats(data, 'mage', 1, ch.equipment, [], [], {});
  const ench = effectiveStats(data, 'mage', 1, ch.equipment, [], [], { enchant: ch.enchant });
  assert.ok(ench.attack > plain.attack);
  assert.ok(enchantMods(data.rules, { weapon: 5 }).crit > 0, 'palier +5 : bonus de critique');
  // +6 et au-delà : pierre d'éveil requise
  assert.ok(enchantPlan(doc(), 'mage', 'weapon', data).cost['pierre-eveil'] === undefined);
});

test('maîtrise : 1 point par niveau au-delà de 20, plafonné par nœud', () => {
  assert.equal(masteryPoints(data.rules, 20), 0);
  assert.equal(masteryPoints(data.rules, 25), 5);
  let p = doc();
  assert.throws(() => upgradeMastery(p, 'guerrier', 'force', data), { code: 'NO_MASTERY_POINT' });
  p.characters.guerrier.xp = xpForLevel(23, data.rules);
  p.characters.guerrier.level = 23;
  for (let i = 0; i < 3; i++) p = upgradeMastery(p, 'guerrier', 'force', data);
  assert.throws(() => upgradeMastery(p, 'guerrier', 'vitalite', data), { code: 'NO_MASTERY_POINT' });
  const prof = publicProfile(p, data).characters.guerrier;
  assert.equal(prof.mastery.force, 3);
  assert.equal(prof.masteryPoints, 0);
});
