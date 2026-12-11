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

const R = data.items.rarities;

test('raretés en salle selon les données : le commun domine, le mythique est rarissime', () => {
  const d = distribution('salle', 40000);
  for (const r of ['commun', 'rare', 'epique']) assert.ok(Math.abs(d[r] - R[r].chanceSalle) < 0.015, `${r} ${d[r]}`);
  assert.ok(d.legendaire < 0.02 && d.mythique < 0.006);
  assert.ok(R.epique.chanceSalle <= 0.05, 'un objet épique en salle reste difficile à obtenir');
});

test('raretés du boss selon les données (meilleures qu\'en salle)', () => {
  const d = distribution('boss', 40000);
  for (const r of ['commun', 'rare', 'epique', 'legendaire']) assert.ok(Math.abs(d[r] - R[r].chanceBoss) < 0.015, `${r} ${d[r]}`);
  assert.ok(d.mythique > 0, 'objets mythiques lootables sur le boss');
});

test('types tirés selon typeWeights : 5 emplacements d\'équipement et des consommables', () => {
  const rng = createRng(9);
  const c = {};
  const N = 30000;
  for (let i = 0; i < N; i++) { const t = data.itemsById.get(rollItem(rng, data, 'mage', 'salle')).type; c[t] = (c[t] ?? 0) + 1; }
  const tw = data.items.typeWeights;
  const tot = Object.values(tw).reduce((a, b) => a + b, 0);
  for (const [t, w] of Object.entries(tw)) assert.ok(Math.abs(c[t] / N - w / tot) < 0.02, `${t} ${c[t] / N}`);
  for (const t of ['weapon', 'offhand', 'helmet', 'armor', 'legs']) assert.ok(c[t] > 0, t);
});

test('butin rare : en salle, un tirage n\'aboutit qu\'une fois sur trois environ ; le boss donne toujours un rare ou mieux', () => {
  const L = data.rules.loot;
  let got = 0;
  for (let s = 0; s < 3000; s++) {
    const salle = rollLoot(createRng(s), data, 'archer', 'salle');
    assert.ok(salle.length <= L.perRoom);
    got += salle.length;
    const boss = rollLoot(createRng(s), data, 'archer', 'boss').map((id) => data.itemsById.get(id));
    assert.equal(boss.length, L.boss);
    assert.ok(boss.some((it) => it.type !== 'consumable' && it.rarity !== 'commun'), `graine ${s}`);
  }
  assert.ok(Math.abs(got / (3000 * L.perRoom) - L.itemChance.salle) < 0.03, `taux ${got / 3000}`);
});

test('surtout des objets de sa classe, parfois d\'une autre (offClassChance) ; consommables toujours communs', () => {
  const rng = createRng(5);
  let own = 0;
  let gear = 0;
  for (let i = 0; i < 6000; i++) {
    const it = data.itemsById.get(rollItem(rng, data, 'archer', 'boss'));
    if (it.type === 'consumable') { assert.equal(it.rarity, 'commun'); continue; }
    gear++;
    if (it.class === 'archer') own++;
  }
  const n = Object.keys(data.classes).length;
  const expected = 1 - data.rules.loot.offClassChance * (n - 1) / n;
  assert.ok(Math.abs(own / gear - expected) < 0.03, `${own / gear} vs ${expected}`);
});

test('multiplicateurButinRare : chances rare+ multipliées puis renormalisées au-delà de 100 %', () => {
  const w = rarityWeights(data, 'salle', 2);
  assert.ok(Math.abs(w.rare - 2 * R.rare.chanceSalle) < 1e-9);
  const rarePlus = ['rare', 'epique', 'legendaire', 'mythique'].reduce((a, r) => a + 2 * R[r].chanceSalle, 0);
  assert.ok(Math.abs(w.commun - (1 - rarePlus)) < 1e-9);
  const w2 = rarityWeights(data, 'boss', 5);
  assert.equal(w2.commun, 0);
  assert.ok(Math.abs(w2.rare + w2.epique + w2.legendaire + w2.mythique - 1) < 1e-9);
});

test('consommables cumulés par 10 ; inventaire plein = conversion en monnaie (40 %)', () => {
  let inv = [];
  inv = addItem(inv, 'potion-soin', 25, data).inventory;
  assert.deepEqual(inv.map((s) => s.qty), [10, 10, 5]);
  const slots = data.rules.inventory.slots;
  const full = Array.from({ length: slots }, () => ({ itemId: 'epee-fer', qty: 1 }));
  const r = addItem(full, 'arc-long', 1, data);
  assert.equal(r.inventory.length, slots);
  assert.equal(r.convertedGold, Math.floor(150 * 0.4));
});
