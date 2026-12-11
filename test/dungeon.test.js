import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { generateDungeon } from '../src/game/dungeon.js';

const strip = (d) => JSON.stringify(d.rooms.map(({ blocked, ...r }) => r));

test('une même graine redonne exactement le même donjon', () => {
  assert.equal(strip(generateDungeon(777, data)), strip(generateDungeon(777, data)));
});

test('deux graines différentes donnent des donjons différents', () => {
  assert.notEqual(strip(generateDungeon(1, data)), strip(generateDungeon(2, data)));
});

test('4 salles de 20 × 15 puis une salle de boss de 24 × 18', () => {
  const d = generateDungeon(3, data);
  assert.equal(d.rooms.length, 5);
  for (const r of d.rooms.slice(0, 4)) assert.deepEqual([r.width, r.height, r.isBoss], [20, 15, false]);
  assert.deepEqual([d.rooms[4].width, d.rooms[4].height, d.rooms[4].isBoss], [24, 18, true]);
});

test('3 à 8 obstacles par salle et toutes les cases libres reliées entre elles', () => {
  for (let seed = 0; seed < 200; seed++) {
    for (const r of generateDungeon(seed, data).rooms) {
      assert.ok(r.obstacles.length >= 3 && r.obstacles.length <= 8, `graine ${seed} : ${r.obstacles.length} obstacles`);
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

test('composition des salles conforme à la section 5.1', () => {
  const d = generateDungeon(11, data);
  const expected = [[4, 2, 0], [4, 3, 1], [4, 4, 2], [5, 4, 3]];
  d.rooms.slice(0, 4).forEach((r, i) => {
    const c = (t) => r.spawns.filter((s) => s.type === t).length;
    assert.deepEqual([c('brulegriffe'), c('archerCendre'), c('pretreCendres')], expected[i]);
    for (const s of r.spawns) assert.equal(r.blocked[Math.floor(s.y)][Math.floor(s.x)], false);
  });
});
