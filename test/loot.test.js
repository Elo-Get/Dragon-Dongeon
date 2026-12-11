import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { createRng } from '../src/game/rng.js';
import { rollItem, rollLoot, rarityWeights, addItem } from '../src/game/loot.js';

function distribution(context, n = 20000, rareMult = 1) {
  const rng = createRng(123);
  const counts = { commun: 0, rare: 0, epique: 0, legendaire: 0, mythique: 0 };
  let equip = 0;
  for (let i = 0; i < n; i++) {
    const it = data.itemsById.get(rollItem(rng, data, 'guerrier', context, rareMult));
    if (it.type === 'consumable') continue;
    equip++;
    counts[it.rarity]++;
  }
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / equip]));
}

test('raretés en salle ≈ 59,5 / 28 / 10 / 2 / 0,5 %', () => {
  const d = distribution('salle');
  assert.ok(Math.abs(d.commun - 0.6) < 0.02);
  assert.ok(Math.abs(d.rare - 0.28) < 0.02);
  assert.ok(Math.abs(d.epique - 0.1) < 0.015);
  assert.ok(Math.abs(d.legendaire - 0.02) < 0.01);
});

test('raretés du boss ≈ 27 / 40 / 22 / 8 / 3 %', () => {
  const d = distribution('boss');
  assert.ok(Math.abs(d.commun - 0.27) < 0.02);
  assert.ok(Math.abs(d.mythique - 0.03) < 0.01, 'objets mythiques lootables sur le boss');
  assert.ok(Math.abs(d.rare - 0.4) < 0.02);
  assert.ok(Math.abs(d.legendaire - 0.08) < 0.015);
});

test('types tirés ≈ arme 35 %, armure 35 %, consommable 30 %', () => {
  const rng = createRng(9);
  const c = { weapon: 0, armor: 0, consumable: 0 };
  for (let i = 0; i < 20000; i++) c[data.itemsById.get(rollItem(rng, data, 'mage', 'salle')).type]++;
  assert.ok(Math.abs(c.weapon / 20000 - 0.35) < 0.02);
  assert.ok(Math.abs(c.consumable / 20000 - 0.3) < 0.02);
});

test('2 objets par salle, 3 après le boss dont au moins un rare ou mieux', () => {
  for (let s = 0; s < 500; s++) {
    assert.equal(rollLoot(createRng(s), data, 'archer', 'salle').length, 2);
    const boss = rollLoot(createRng(s), data, 'archer', 'boss').map((id) => data.itemsById.get(id));
    assert.equal(boss.length, 3);
    assert.ok(boss.some((it) => it.type !== 'consumable' && it.rarity !== 'commun'), `graine ${s}`);
  }
});

test('arme et armure adaptées à la classe ; consommables toujours communs', () => {
  const rng = createRng(5);
  for (let i = 0; i < 2000; i++) {
    const it = data.itemsById.get(rollItem(rng, data, 'archer', 'boss'));
    if (it.type === 'consumable') assert.equal(it.rarity, 'commun');
    else assert.equal(it.class, 'archer');
  }
});

test('multiplicateurButinRare : chances rare+ multipliées puis renormalisées au-delà de 100 %', () => {
  const w = rarityWeights(data, 'salle', 2);
  assert.ok(Math.abs(w.rare - 0.56) < 1e-9);
  assert.ok(Math.abs(w.commun - 0.19) < 1e-9);
  const w2 = rarityWeights(data, 'boss', 3);
  assert.equal(w2.commun, 0);
  assert.ok(Math.abs(w2.rare + w2.epique + w2.legendaire + w2.mythique - 1) < 1e-9);
});

test('consommables cumulés par 10 ; inventaire plein = conversion en monnaie (40 %)', () => {
  let inv = [];
  inv = addItem(inv, 'potion-soin', 25, data).inventory;
  assert.deepEqual(inv.map((s) => s.qty), [10, 10, 5]);
  const full = Array.from({ length: 30 }, () => ({ itemId: 'epee-fer', qty: 1 }));
  const r = addItem(full, 'arc-long', 1, data);
  assert.equal(r.inventory.length, 30);
  assert.equal(r.convertedGold, Math.floor(150 * 0.4));
});
