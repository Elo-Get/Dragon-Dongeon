import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim } from './helpers.js';
import { newPlayerDoc, fuse, fusionPlan, buy, applyRewards } from '../src/game/player.js';
import { addItem } from '../src/game/loot.js';

function docWith(items, gold = 5000) {
  const p = newPlayerDoc({ id: 'x', pseudo: 'T', passwordHash: 'h' }, data);
  p.gold = gold;
  p.inventory = [];
  for (const [id, q] of items) p.inventory = addItem(p.inventory, id, q, data).inventory;
  return p;
}

test('forge : 3 objets communs de même classe et type → 1 rare, or et éclats consommés', () => {
  const p = docWith([['epee-fer', 1], ['epee-fer', 1], ['epee-fer', 1], ['eclat-braise', 4]]);
  const { player, log } = fuse(p, [0, 1, 2], data);
  assert.equal(log.itemId, 'epee-acier');
  assert.equal(player.gold, 5000 - 30);
  assert.ok(player.inventory.some((s) => s.itemId === 'epee-acier'));
  assert.equal(player.inventory.filter((s) => s.itemId === 'epee-fer').length, 0);
  assert.equal(player.inventory.find((s) => s.itemId === 'eclat-braise').qty, 3);
});

test('forge : objets mélangés, matériaux manquants ou rareté maximale refusés', () => {
  const mixed = docWith([['epee-fer', 1], ['epee-fer', 1], ['cotte-mailles', 1], ['eclat-braise', 5]]);
  assert.throws(() => fuse(mixed, [0, 1, 2], data), { code: 'BAD_FUSION' });
  const poor = docWith([['epee-fer', 1], ['epee-fer', 1], ['epee-fer', 1]]);
  assert.throws(() => fuse(poor, [0, 1, 2], data), { code: 'NOT_ENOUGH' });
  assert.throws(() => fuse(poor, [0, 0, 1], data), { code: 'BAD_FUSION' });
  const myth = docWith([['croc-dragon', 1], ['croc-dragon', 1], ['croc-dragon', 1]]);
  assert.throws(() => fuse(myth, [0, 1, 2], data), { code: 'MAX_RARITY' });
});

test('forge : un objet mythique exige un Cœur du Gardien', () => {
  const p = docWith([['lame-braises', 1], ['lame-braises', 1], ['lame-braises', 1], ['eclat-braise', 10]]);
  assert.deepEqual(fusionPlan(p, [0, 1, 2], data).missing, ['1 × Cœur du Gardien']);
  const ok = docWith([['lame-braises', 1], ['lame-braises', 1], ['lame-braises', 1], ['eclat-braise', 10], ['coeur-gardien', 1]]);
  assert.equal(fuse(ok, [0, 1, 2], data).log.itemId, 'croc-dragon');
});

test('matériaux : 1 à 2 éclats par salle, sauvegardés avec les gains ; non vendus par le marchand', () => {
  const sim = makeSim({ n: 1 });
  for (const e of sim.enemies) e.hp = 0;
  const r = sim.step().find((x) => x.type === 'roomCleared').rewards.p0;
  assert.ok(r.materials.length >= 1 && r.materials.length <= 2 && r.materials.every((id) => id === 'eclat-braise'));
  const doc = applyRewards(newPlayerDoc({ id: 'x', pseudo: 'T', passwordHash: 'h' }, data), r, data).player;
  assert.equal(doc.inventory.find((s) => s.itemId === 'eclat-braise').qty, r.materials.length);
  assert.throws(() => buy(doc, 'eclat-braise', 1, data), { code: 'NOT_SOLD' });
  assert.throws(() => buy(doc, 'croc-dragon', 1, data), { code: 'NOT_SOLD' });
});
