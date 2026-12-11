import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { newPlayerDoc, buy, sell, equip, unequip, merchantStock } from '../src/game/player.js';
import { MemoryRepo } from '../src/repo/memoryRepo.js';
import { PlayerService } from '../src/services/playerService.js';

const fresh = (gold = 1000) => ({ ...newPlayerDoc({ id: 'p1', pseudo: 'Marchand', passwordHash: 'h' }, data), gold });

test('le marchand ne vend que commun, rare et consommables', () => {
  const stock = merchantStock(data).map((s) => data.itemsById.get(s.itemId));
  assert.ok(stock.every((it) => it.type === 'consumable' || ['commun', 'rare'].includes(it.rarity)));
  const bands = new Set(data.items.items.filter((i) => i.type === 'weapon' && !i.unique).map((i) => i.minLevel ?? 1)).size;
  assert.equal(stock.length, Object.keys(data.classes).length * 4 * bands + 2); // 2 raretés × arme/armure par classe et gamme de niveau + 2 consommables
  assert.ok(stock.every((it) => !it.unique));
});

test('achat au prix de la valeur : débit et objet ajoutés ensemble', () => {
  const { player } = buy(fresh(), 'epee-acier', 1, data);
  assert.equal(player.gold, 850);
  assert.ok(player.inventory.some((s) => s.itemId === 'epee-acier'));
});

test('achat refusé : monnaie insuffisante, objet épique, inventaire plein', () => {
  assert.throws(() => buy(fresh(10), 'epee-acier', 1, data), { code: 'NOT_ENOUGH_GOLD' });
  assert.throws(() => buy(fresh(), 'epee-runique', 1, data), { code: 'NOT_SOLD' });
  const full = { ...fresh(), inventory: Array.from({ length: 30 }, () => ({ itemId: 'epee-fer', qty: 1 })) };
  assert.throws(() => buy(full, 'arc-court', 1, data), { code: 'INVENTORY_FULL' });
});

test('vente à 40 % de la valeur', () => {
  const p = { ...fresh(0), inventory: [{ itemId: 'lame-braises', qty: 1 }] };
  const { player } = sell(p, 0, 1, data);
  assert.equal(player.gold, 400);
  assert.equal(player.inventory.length, 0);
});

test('équipement : objet d\'une autre classe refusé, échange avec l\'objet porté', () => {
  const p = { ...fresh(), inventory: [{ itemId: 'baton-cristal', qty: 1 }, { itemId: 'epee-acier', qty: 1 }] };
  assert.throws(() => equip(p, 'guerrier', 0, data), { code: 'WRONG_CLASS' });
  const e = equip(p, 'guerrier', 1, data);
  assert.equal(e.characters.guerrier.equipment.weapon, 'epee-acier');
  assert.ok(e.inventory.some((s) => s.itemId === 'epee-fer'), 'l\'ancienne arme revient dans l\'inventaire');
  const u = unequip(e, 'guerrier', 'armor', data);
  assert.equal(u.characters.guerrier.equipment.armor, null);
});

test('transaction annulée sur conflit de version : aucune modification', async () => {
  const repo = new MemoryRepo();
  await repo.createPlayer(fresh(500));
  const registry = { getPlayerGame: async () => null };
  const svc = new PlayerService({ repo, registry, data });
  const original = repo.replacePlayer.bind(repo);
  // une autre écriture passe entre la lecture et l'écriture du marchand
  repo.replacePlayer = async (doc, v) => {
    const cur = await repo.getPlayer(doc._id);
    await original({ ...cur, gold: cur.gold + 1 }, cur.version);
    repo.replacePlayer = original;
    return original(doc, v);
  };
  await assert.rejects(svc.buy('p1', { itemId: 'potion-soin', qty: 1 }), { code: 'VERSION_CONFLICT' });
  const after = await repo.getPlayer('p1');
  assert.equal(after.gold, 501);
  assert.equal(repo.merchantLogs.length, 0);
});

test('en partie : boutique ouverte (simulation resynchronisée), équipement du hub refusé', async () => {
  const repo = new MemoryRepo();
  await repo.createPlayer(fresh());
  const synced = [];
  const svc = new PlayerService({ repo, registry: { getPlayerGame: async () => ({ gameId: 'g' }) }, data });
  svc.onInventoryChange = async (pid) => { synced.push(pid); };
  const r = await svc.buy('p1', { itemId: 'potion-soin', qty: 1 });
  assert.ok(r.profile.inventory.some((s) => s.itemId === 'potion-soin'));
  assert.deepEqual(synced, ['p1']);
  await assert.rejects(svc.equip('p1', { cls: 'guerrier', slotIndex: 0 }), { code: 'IN_GAME' });
});
