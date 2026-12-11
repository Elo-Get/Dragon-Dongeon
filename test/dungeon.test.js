import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { generateDungeon, generateRoom, pickBoss, rankIndex } from '../src/game/dungeon.js';

const strip = (d) => JSON.stringify(d.rooms.map(({ blocked, ...r }) => r));
const RANKS = data.rules.gates.ranks;
const D = data.rules.dungeon;

test('une même graine redonne exactement le même donjon', () => {
  for (const rank of RANKS) assert.equal(strip(generateDungeon(777, data, { rank })), strip(generateDungeon(777, data, { rank })));
});

test('deux graines différentes donnent des donjons différents', () => {
  assert.notEqual(strip(generateDungeon(1, data)), strip(generateDungeon(2, data)));
});

test('salles de taille variable puis une salle de boss plus grande', () => {
  const sizes = new Set();
  for (let seed = 0; seed < 30; seed++) {
    const d = generateDungeon(seed, data, { rank: 'C' });
    const n = D.rooms;
    assert.equal(d.rooms.length, n + 1);
    for (const r of d.rooms.slice(0, n)) {
      assert.ok(r.width >= D.room.width[0] && r.width <= D.room.width[1] && r.height >= D.room.height[0] && r.height <= D.room.height[1]);
      assert.equal(r.isBoss, false);
      sizes.add(`${r.width}x${r.height}`);
    }
    assert.deepEqual([d.rooms[n].width, d.rooms[n].height, d.rooms[n].isBoss], [D.bossRoom.width, D.bossRoom.height, true]);
  }
  assert.ok(sizes.size > 10, 'les salles changent de forme');
});

test('obstacles proportionnels à la surface et toutes les cases libres reliées entre elles', () => {
  for (let seed = 0; seed < 120; seed++) {
    for (const r of generateDungeon(seed, data, { rank: RANKS[seed % RANKS.length] }).rooms) {
      const area = r.width * r.height;
      const solid = r.obstacles.filter((o) => !o.v); // les vides (forme de la salle) sont à part
      assert.ok(solid.length >= 2 && solid.length <= Math.ceil(area * D.obstacles.perArea[1]), `graine ${seed} : ${solid.length} obstacles`);
      const free = [];
      for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) if (!r.blocked[y][x]) free.push([x, y]);
      const seen = new Set([free[0].join()]);
      const stack = [free[0]];
      while (stack.length) {
        const [x, y] = stack.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (!seen.has(k) && r.blocked[y + dy]?.[x + dx] === false) { seen.add(k); stack.push([x + dx, y + dy]); }
        }
      }
      assert.equal(seen.size, free.length, `graine ${seed}, salle ${r.index} non connexe`);
    }
  }
});

test('monstres du biome de la salle, accessibles au rang du portail, jamais dans un mur ni sur un coffre', () => {
  for (let seed = 0; seed < 150; seed++) {
    const rank = RANKS[seed % RANKS.length];
    const r = generateRoom(seed, seed % 4, data, false, { rank });
    assert.ok(rankIndex(data, data.enemies.biomes[r.biome].minRank) <= rankIndex(data, rank));
    assert.ok(r.spawns.length >= 3, `graine ${seed} : ${r.spawns.length} monstres`);
    const cells = new Set();
    for (const s of r.spawns) {
      const t = data.enemies.types[s.type];
      assert.equal(t.biome, r.biome);
      assert.ok(rankIndex(data, t.minRank) <= rankIndex(data, rank), `${s.type} trop fort pour un portail ${rank}`);
      assert.equal(r.blocked[Math.floor(s.y)][Math.floor(s.x)], false);
      cells.add(`${Math.floor(s.x)},${Math.floor(s.y)}`);
      if (s.elite) assert.ok(rank !== 'E' && data.enemies.elites.affixes[s.elite]);
    }
    assert.equal(cells.size, r.spawns.length, 'un monstre par case');
    for (const c of r.chests) {
      assert.equal(r.blocked[Math.floor(c.y)][Math.floor(c.x)], false);
      assert.ok(!cells.has(`${Math.floor(c.x)},${Math.floor(c.y)}`));
      assert.ok(data.rules.chests.kinds[c.kind]);
    }
  }
});

test('portail plus haut : budget de monstres plus élevé, plus de coffres et d\'élites', () => {
  const stats = (rank) => {
    let cost = 0; let chests = 0; let elites = 0;
    for (let seed = 0; seed < 200; seed++) {
      const r = generateRoom(seed, 2, data, false, { rank });
      cost += r.spawns.reduce((s, x) => s + data.enemies.types[x.type].cost, 0);
      chests += r.chests.length;
      elites += r.spawns.filter((x) => x.elite).length;
    }
    return { cost, chests, elites };
  };
  const e = stats('E');
  const s = stats('S');
  assert.ok(s.cost > e.cost && s.chests > e.chests && s.elites > e.elites, JSON.stringify({ e, s }));
  assert.equal(e.elites, 0);
});

test('boss : variété selon le rang ; les boss mythiques et la calamité légendaire sont rarissimes', () => {
  const tally = (rank) => {
    const c = {};
    for (let seed = 0; seed < 4000; seed++) {
      const id = pickBoss(seed, data, rank);
      const def = data.enemies.bosses[id];
      assert.ok(rankIndex(data, def.minRank) <= rankIndex(data, rank), `${id} au rang ${rank}`);
      c[def.rarity] = (c[def.rarity] ?? 0) + 1;
      c[id] = (c[id] ?? 0) + 1;
    }
    return c;
  };
  const e = tally('E');
  const s = tally('S');
  assert.ok(e.commun > 3200, 'au rang E, presque toujours un boss commun');
  assert.ok(!e.legendaire);
  assert.ok((s.mythique ?? 0) > (e.mythique ?? 0) * 5, 'bien plus de boss mythiques au rang S');
  assert.ok((s.legendaire ?? 0) > 0 && s.legendaire < 120, `calamité rarissime même au rang S (${s.legendaire}/4000)`);
  const kinds = Object.keys(s).filter((k) => data.enemies.bosses[k]);
  assert.ok(kinds.length >= 8, `au moins 8 boss différents au rang S (${kinds.length})`);
});

test('la salle du boss mémorise le boss tiré (même graine, même rang = même boss)', () => {
  const a = generateRoom(5, 4, data, true, { rank: 'A' });
  const b = generateRoom(5, 4, data, true, { rank: 'A' });
  assert.equal(a.boss, b.boss);
  assert.ok(data.enemies.bosses[a.boss]);
  assert.equal(a.spawns.length, 0);
});
