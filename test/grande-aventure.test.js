// Mise à jour « grande aventure » : affinité d'équipement, compétence d'arme, dons, sac de donjon,
// étages, formes de salles, échange entre joueurs, provocation et intelligence des monstres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim, makePlayers, balance, clearAll } from './helpers.js';
import { GameSimulation } from '../src/game/simulation.js';
import { affinity, effectiveStats } from '../src/game/mods.js';
import { weaponSkill } from '../src/game/skills.js';
import { donRank, resonanceFor, donMods, initialDon, rerollDon as rerollDonRule } from '../src/game/dons.js';
import { backpackCapacity } from '../src/game/progression.js';
import { generateRoom } from '../src/game/dungeon.js';
import { newPlayerDoc, trade, applyRewards, publicProfile, rerollDon, upgradeBackpack, equip } from '../src/game/player.js';
import { createRng } from '../src/game/rng.js';
import { MemoryRepo } from '../src/repo/memoryRepo.js';
import { PlayerService } from '../src/services/playerService.js';

const doc = (id, extra = {}) => ({ ...newPlayerDoc({ id, pseudo: `J${id}`, passwordHash: 'h' }, data), ...extra });
const R = data.rules;

test('6 emplacements : casque, plastron, jambières, arme principale, arme secondaire, relique', () => {
  const p = doc('a');
  const prof = publicProfile(p, data);
  for (const t of ['weapon', 'offhand', 'helmet', 'armor', 'legs', 'relic']) assert.ok(t in prof.characters.guerrier.equipment, t);
  for (const t of ['offhand', 'helmet', 'legs']) {
    const it = data.items.items.find((i) => i.type === t && i.class === 'guerrier' && i.rarity === 'commun');
    assert.ok(it, `${t} de guerrier`);
    const e = equip({ ...p, inventory: [{ itemId: it.id, qty: 1 }] }, 'guerrier', 0, data);
    assert.equal(e.characters.guerrier.equipment[t], it.id);
  }
});

test('affinité : même classe 100 %, même famille 85 %, autre domaine 60 %', () => {
  const A = R.affinity;
  assert.equal(affinity(R, 'guerrier', 'guerrier'), A.same);
  assert.equal(affinity(R, 'gardien', 'guerrier'), A.family);
  assert.equal(affinity(R, 'mage', 'assassin'), A.other);
  assert.equal(affinity(R, undefined, 'mage'), 1, 'objet sans classe (relique)');
  // un bâton de mage sur un assassin : moins de puissance qu'un mage, mais des bonus magiques en plus
  const staff = data.items.items.find((i) => i.type === 'weapon' && i.class === 'mage' && i.rarity === 'rare');
  const onMage = effectiveStats(data, 'mage', 10, { weapon: staff.id });
  const onAssassin = effectiveStats(data, 'assassin', 10, { weapon: staff.id });
  const bare = effectiveStats(data, 'assassin', 10, {});
  assert.ok(onAssassin.attack > bare.attack, 'l\'arme apporte quand même de l\'attaque');
  const dom = A.domains.mage;
  for (const k of Object.keys(dom.mods)) assert.ok((onAssassin.mods[k] ?? 0) > (bare.mods[k] ?? 0), `bonus de domaine magique ${k}`);
  assert.ok(onMage.attack - effectiveStats(data, 'mage', 10, {}).attack > onAssassin.attack - bare.attack, 'moins efficace hors domaine');
});

test('compétence d\'arme : une arme d\'une autre classe donne la compétence de son domaine (rang = rareté)', () => {
  const staff = data.items.items.find((i) => i.type === 'weapon' && i.class === 'mage' && i.rarity === 'epique');
  const ws = weaponSkill(data, 'assassin', { weapon: staff.id });
  assert.equal(ws.slot, 'x');
  assert.equal(ws.domain, 'mage');
  assert.equal(ws.rank, data.items.rarityOrder.indexOf('epique') + 1);
  assert.equal(weaponSkill(data, 'mage', { weapon: staff.id }), null, 'pas de compétence d\'arme dans sa propre classe');
  for (const cls of Object.keys(data.classes)) assert.ok(R.affinity.weaponSkills[cls], `compétence d'arme ${cls}`);
  // en partie : la compétence se lance avec skill 5 et a son propre temps de recharge
  const players = makePlayers(1, 10, ['assassin']);
  players[0].equipment = { ...players[0].equipment, weapon: staff.id };
  const sim = new GameSimulation({ gameId: 'ws', seed: 4, players, data, balance });
  const p = sim.players[0];
  assert.equal(p.wskill.id, ws.id);
  p.aim = { x: p.x + 3, y: p.y };
  sim.queueInput('p0', { skill: 5, aim: { x: p.x + 3, y: p.y } });
  sim.step();
  assert.ok(p.ready.x > sim.time, 'temps de recharge lancé');
  assert.ok(sim.snapshot().players[0].cd[5] > 0);
});

test('don : passif unique tiré à la création, rang selon la résonance, relance avec une Pierre du destin', () => {
  const a = initialDon(R, 'p1:guerrier');
  assert.deepEqual(initialDon(R, 'p1:guerrier'), a, 'tirage déterministe');
  assert.equal(donRank(R, 0), 1);
  assert.equal(donRank(R, resonanceFor(R, 2)), 2);
  assert.equal(donRank(R, resonanceFor(R, 10) * 10), 10);
  assert.ok(resonanceFor(R, 10) > 2000, 'le rang maximal demande des centaines de salles');
  const m1 = donMods(R, { id: a.id, res: 0 });
  const m5 = donMods(R, { id: a.id, res: resonanceFor(R, 5) });
  const k = Object.keys(m1)[0];
  assert.ok(Math.abs(m5[k]) > Math.abs(m1[k]), 'le don se renforce avec la résonance');
  // la résonance s'accumule par les sauvegardes de salle
  const p = doc('p1');
  const { player } = applyRewards(p, { saveId: 's1', cls: 'guerrier', xp: 0, gold: 0, loot: [], resonance: 7 }, data);
  assert.equal(player.characters.guerrier.don.res, (p.characters.guerrier.don.res ?? 0) + 7);
  // relance : nouveau don, résonance conservée, pierre consommée
  const rr = rerollDonRule(R, { id: a.id, res: 50 }, createRng(3));
  assert.notEqual(rr.id, a.id);
  assert.equal(rr.res, 50);
  assert.throws(() => rerollDon(p, 'guerrier', data, createRng(1)), { code: 'NOT_ENOUGH' });
  const withStone = { ...p, inventory: [{ itemId: R.dons.rerollItem, qty: 1 }] };
  const r2 = rerollDon(withStone, 'guerrier', data, createRng(1));
  assert.equal(r2.player.inventory.length, 0);
});

test('sac de donjon : capacité limitée, objet perdu quand il est plein, abandon pour faire de la place', () => {
  assert.equal(backpackCapacity(R, 0), R.backpack.base);
  assert.equal(backpackCapacity(R, 3), R.backpack.base + 3 * R.backpack.perLevel);
  assert.equal(backpackCapacity(R, 99), R.backpack.base + R.backpack.maxLevel * R.backpack.perLevel);
  const sim = makeSim({ n: 1, level: 10, seed: 3 });
  const p = sim.players[0];
  const gear = data.items.items.filter((i) => i.type === 'helmet' && i.class === 'guerrier').slice(0, p.packCap + 1).map((i) => i.id);
  p.runLoot = gear.slice(0, p.packCap);
  // coffre ouvert avec un sac plein : l'objet n'est pas gardé
  const before = p.runLoot.length;
  const c = { id: 'tx', x: p.x, y: p.y, kind: Object.keys(R.chests.kinds)[0], opened: false };
  sim.chests.push(c);
  const evs = [];
  for (let i = 0; i < 3; i++) evs.push(...sim.step());
  assert.equal(p.runLoot.length, before, 'sac plein : rien de plus');
  // abandon d'un objet de l'expédition
  sim.queueInput('p0', { drop: p.runLoot[0] });
  const ev = sim.step();
  assert.equal(p.runLoot.length, before - 1);
  const dropped = ev.find((e) => e.type === 'lootDropped');
  assert.ok(dropped?.save?.discard?.length === 1, 'retiré de l\'inventaire sauvegardé');
  // amélioration du sac (or + éclats)
  const rich = doc('b', { gold: 1e6, inventory: [{ itemId: 'eclat-braise', qty: 99 }] });
  assert.equal(upgradeBackpack(rich, data).backpackLevel, 1);
  assert.throws(() => upgradeBackpack(doc('c', { gold: 0 }), data), { code: 'NOT_ENOUGH' });
});

test('formes de salles variées, toujours connexes ; décor et escaliers sur des cases libres', () => {
  const shapes = new Set();
  for (let seed = 0; seed < 150; seed++) {
    const r = generateRoom(seed, 1 + (seed % 4), data, false, { rank: 'EDCBAS'[seed % 6] });
    shapes.add(r.shape);
    for (const d of r.decor) assert.equal(r.blocked[d.y][d.x], false, 'décor sur une case libre');
    if (r.stairs) assert.equal(r.blocked[r.stairs.y][r.stairs.x], false);
    assert.equal(r.doors.length === 0, r.floors > 1, 'pas de portail avant le dernier étage');
    for (const s of r.spawns) assert.equal(r.blocked[Math.floor(s.y)][Math.floor(s.x)], false);
  }
  assert.ok(shapes.size >= 7, `formes : ${[...shapes]}`);
});

test('étages : l\'escalier mène à l\'étage suivant de la même salle, plus riche ; les portails sont au dernier', () => {
  let sim = null;
  for (let seed = 1; seed < 300 && !sim; seed++) {
    const s = makeSim({ n: 1, level: 12, seed });
    if (s.floors > 1) sim = s;
  }
  assert.ok(sim, 'une graine avec une 1re salle à étages');
  const idx = sim.roomIndex;
  for (const e of sim.enemies) e.hp = 0;
  const ev = sim.step();
  const cleared = ev.find((e) => e.type === 'roomCleared');
  assert.equal(cleared.stairs, true);
  assert.equal(sim.phase, 'stairs');
  assert.ok(sim.snapshot().sl > 0, 'délai avant descente automatique');
  const biome = sim.room.biome;
  const p = sim.players[0];
  for (let k = 0; k < 40 && sim.floor === 0; k++) { p.x = sim.room.stairs.x; p.y = sim.room.stairs.y; sim.step(); }
  assert.equal(sim.floor, 1);
  assert.equal(sim.roomIndex, idx, 'même salle');
  assert.equal(sim.room.biome, biome, 'même biome');
  assert.equal(sim.roomsCleared, 0, 'la salle ne compte qu\'au dernier étage');
  clearAll(sim);
  assert.equal(sim.phase, 'cleared');
  assert.equal(sim.roomsCleared, 1);
  assert.ok(sim.room.doors.length >= 2);
});

test('échange entre joueurs : objets et or croisés, uniques liés au compte, inventaire plein refusé', async () => {
  const sword = data.items.items.find((i) => i.type === 'weapon' && i.rarity === 'rare' && !i.unique).id;
  const a = doc('a', { gold: 500, inventory: [{ itemId: sword, qty: 1 }, { itemId: 'u-sceau-portail', qty: 1 }] });
  const b = doc('b', { gold: 100, inventory: [] });
  const r = trade(a, b, { items: [{ itemId: sword, qty: 1 }], gold: 0 }, { items: [], gold: 80 }, data);
  assert.equal(r.a.gold, 580);
  assert.equal(r.b.gold, 20);
  assert.ok(r.b.inventory.some((s) => s.itemId === sword));
  assert.ok(!r.a.inventory.some((s) => s.itemId === sword));
  assert.throws(() => trade(a, b, { items: [{ itemId: 'u-sceau-portail', qty: 1 }] }, {}, data), { code: 'NOT_TRADABLE' });
  assert.throws(() => trade(a, b, {}, { gold: 1000 }, data), { code: 'NOT_ENOUGH_GOLD' });
  assert.throws(() => trade(a, b, {}, {}, data), { code: 'EMPTY_TRADE' });
  const full = doc('c', { inventory: Array.from({ length: R.inventory.slots }, () => ({ itemId: 'epee-fer', qty: 1 })) });
  assert.throws(() => trade(a, full, { items: [{ itemId: sword, qty: 1 }] }, {}, data), { code: 'INVENTORY_FULL' });
  // service : écriture des deux comptes en une fois, refusée en partie
  const repo = new MemoryRepo();
  await repo.createPlayer(a);
  await repo.createPlayer(b);
  const svc = new PlayerService({ repo, registry: { getPlayerGame: async () => null }, data });
  const out = await svc.trade('a', 'b', { items: [{ itemId: sword, qty: 1 }], gold: 0 }, { items: [], gold: 50 });
  assert.equal(out.a.gold, 550);
  assert.equal((await repo.getPlayer('b')).gold, 50);
  assert.equal((await repo.getPlayer('a')).version, a.version + 1);
  const inGame = new PlayerService({ repo, registry: { getPlayerGame: async (id) => (id === 'b' ? { gameId: 'g' } : null) }, data });
  await assert.rejects(inGame.trade('a', 'b', { gold: 1 }, {}), { code: 'IN_GAME' });
});

test('gardien : la provocation attire les monstres et réduit les dégâts subis', () => {
  const players = makePlayers(2, 10, ['gardien', 'mage']);
  players[0].skillRanks = { ...players[0].skillRanks, w: 1 };
  const sim = new GameSimulation({ gameId: 'tn', seed: 8, players, data, balance });
  const [g, m] = sim.players;
  const e = sim.enemies[0];
  sim.enemies.splice(1);
  e.aggro = true;
  m.x = e.x - 1; m.y = e.y; // le mage est plus proche
  g.x = e.x - 2.5; g.y = e.y;
  const slot = data.classes.gardien.skills.findIndex((s) => s.type === 'taunt') + 1;
  sim.queueInput(g.playerId, { skill: slot, aim: { x: e.x, y: e.y } });
  sim.step();
  assert.equal(e.tauntBy, g.playerId);
  assert.ok(sim.snapshot().players[0].tn, 'provocation visible');
  const hpM = m.hp;
  for (let i = 0; i < 30; i++) sim.step();
  assert.equal(m.hp, hpM, 'le mage n\'est plus visé');
});

test('intelligence des monstres : plus élevée dans les portails difficiles et aux paliers hauts', () => {
  const iqOf = (rank, tier) => {
    const sim = new GameSimulation({ gameId: 'iq', seed: 2, players: makePlayers(1, 30), data, balance, tier });
    sim.room.rank = rank;
    return sim.enemies.length ? Math.max(...sim.enemies.map((e) => e.iq)) : 0;
  };
  const sim = makeSim({ n: 1, seed: 2 });
  assert.ok(sim.enemies.every((e) => e.iq >= 0 && e.iq <= R.ai.max));
  assert.ok(iqOf('D', 50) >= iqOf('D', 1));
  // monstre rusé : esquive parfois un projectile qui arrive droit sur lui
  const s2 = makeSim({ n: 1, seed: 2 });
  const e = s2.enemies[0];
  e.iq = 3; e.aggro = true; e.nextDodge = 0;
  let dodged = 0;
  for (let k = 0; k < 40; k++) {
    s2.projectiles = [{ id: 'x', from: 'player', ownerId: 'p0', x: e.x - 2, y: e.y, dx: 1, dy: 0, speed: 10, remaining: 5, mult: 1, kind: 'arrow', hit: new Set(), r: 0.2, attack: 1 }];
    e.nextDodge = 0; e.dodge = null; e.stunUntil = 0;
    const y0 = e.y;
    s2.step();
    if (Math.abs(e.y - y0) > 0.05) dodged++;
  }
  assert.ok(dodged > 5, `esquives : ${dodged}`);
});
