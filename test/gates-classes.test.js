import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim, playBots, clearAll } from './helpers.js';
import { rollDoors, generateRoom } from '../src/game/dungeon.js';
import { replayGame, sameResult } from '../src/game/replay.js';
import { newPlayerDoc, ensureCharacters, publicProfile } from '../src/game/player.js';

const gates = data.rules.gates;
const rankIdx = (r) => gates.ranks.indexOf(r);

function clear(sim) {
  return clearAll(sim);
}

test('portails : 2 ou 3 sorties classées de E à S, triées du plus facile au plus dur', () => {
  for (let seed = 0; seed < 100; seed++) {
    const all = rollDoors(seed, 0, data, { difficulty: 'normal', rank: 'D' });
    const doors = all.filter((d) => !d.mystery);
    assert.ok(doors.length >= 2 && doors.length <= 3);
    assert.ok(all.length - doors.length <= 1 && (all.length === doors.length || all.at(-1).mystery), 'au plus un portail mystère, en bas');
    for (let i = 1; i < doors.length; i++) assert.ok(rankIdx(doors[i].rank) >= rankIdx(doors[i - 1].rank));
    // les portails sont au dernier étage de la salle (les étages intermédiaires n'ont qu'un escalier)
    const top = generateRoom(seed, 0, data, false, { difficulty: 'normal', rank: 'D' });
    if (top.floors > 1) assert.deepEqual(top.doors, []);
    const room = top.floors > 1 ? generateRoom(seed, 0, data, false, { difficulty: 'normal', rank: 'D', floor: top.floors - 1 }) : top;
    assert.deepEqual(room.doors, rollDoors(seed, 0, data, { difficulty: 'normal', rank: 'D' }, { width: room.width, height: room.height }));
    assert.ok(room.doors.filter((d) => !d.mystery).every((d) => d.x === room.width - 1 && !d.boss));
  }
  const last = data.rules.dungeon.rooms - 1;
  assert.ok(rollDoors(1, last, data, {}).every((d) => d.boss), 'les sorties de la dernière salle mènent au boss');
});

test('difficulté : moins de portails difficiles en Facile qu\'en Cauchemar', () => {
  const avg = (difficulty) => {
    let sum = 0; let n = 0;
    for (let seed = 0; seed < 300; seed++) for (const d of rollDoors(seed, 1, data, { difficulty, rank: 'D' })) { sum += rankIdx(d.rank); n++; }
    return sum / n;
  };
  const [f, no, di, ca] = ['facile', 'normal', 'difficile', 'cauchemar'].map(avg);
  assert.ok(f < no && no < di && di < ca, `${f} ${no} ${di} ${ca}`);
});

test('choisir un portail plus dur : ennemis plus forts et plus nombreux, meilleur butin ; 5e salle = boss', () => {
  const run = (pick) => {
    const sim = makeSim({ n: 1, level: 10, seed: 7 });
    for (let i = 0; i < sim.roomsTotal; i++) {
      clear(sim);
      const p = sim.players[0];
      const real = sim.room.doors.filter((d) => !d.mystery);
      const door = pick === 'hard' ? real.at(-1) : real[0];
      const idx = sim.roomIndex;
      p.x = sim.room.width - 1.5; p.y = door.y + 1;
      for (let k = 0; k < 40 && sim.roomIndex === idx; k++) sim.step(); // 1 s devant le portail pour voter
    }
    return sim;
  };
  const easy = run('easy');
  const hard = run('hard');
  for (const sim of [easy, hard]) {
    assert.equal(sim.roomIndex, sim.roomsTotal);
    assert.equal(sim.room.isBoss, true);
    assert.equal(sim.path.length, sim.roomsTotal + 1);
  }
  assert.ok(rankIdx(hard.room.rank) > rankIdx(easy.room.rank), `${hard.path} vs ${easy.path}`);
  assert.ok(hard.boss.maxHp > easy.boss.maxHp);
  assert.ok(hard.gate.loot > easy.gate.loot);
});

test('vote : sans unanimité, au bout du délai, le portail le plus choisi l\'emporte', () => {
  const sim = makeSim({ n: 3, level: 10, seed: 12 });
  clear(sim);
  const last = sim.room.doors.length - 1;
  const [a, b, c] = sim.players;
  for (const [p, i] of [[a, last], [b, last], [c, 0]]) { p.x = sim.room.width - 1.5; p.y = sim.room.doors[i].y + 1; }
  const expected = sim.room.doors[last].rank;
  let guard = 0;
  while (sim.roomIndex === 0 && guard++ < 20 * 31) {
    for (const [p, i] of [[a, last], [b, last], [c, 0]]) { p.x = sim.room.width - 1.5; p.y = sim.room.doors[i].y + 1; }
    sim.step();
  }
  assert.equal(sim.roomIndex, 1);
  assert.equal(sim.room.rank, expected);
});

test('nouvelles classes : assassin et nécromancien jouables, avec titres d\'évolution', () => {
  for (const cls of ['assassin', 'necromancien']) {
    const def = data.classes[cls];
    assert.equal(def.titles.length, 3);
    const sim = makeSim({ n: 2, level: 16, seed: 31, classes: [cls, cls] });
    assert.equal(sim.players[0].title, def.titles[2]);
    playBots(sim, { seed: 3, maxSeconds: 500 });
    assert.ok(sim.result, `${cls} : partie terminée`);
    assert.ok(sim.result.players.every((p) => p.kills >= 0));
  }
});

test('nécromancien : les ombres invoquées attaquent et donnent les éliminations à leur maître', () => {
  const sim = makeSim({ n: 1, level: 10, seed: 5, classes: ['necromancien'] });
  const p = sim.players[0];
  p.skillRanks.w = 3;
  const target = sim.enemies[0];
  p.x = target.x - 1.5; p.y = target.y;
  p.aim = { x: target.x, y: target.y };
  sim.queueInput('p0', { skill: 2, aim: { x: target.x, y: target.y } });
  sim.step();
  assert.ok(sim.allies.length >= 2, 'soldats invoqués');
  const hp0 = sim.enemies.reduce((s, e) => s + e.hp, 0);
  for (let i = 0; i < 60; i++) sim.step();
  assert.ok(sim.enemies.reduce((s, e) => s + e.hp, 0) < hp0, 'les ombres infligent des dégâts');
  assert.ok(sim.snapshot().allies.every((a) => a.o === 'p0'));
});

test('assassin : furtif, il n\'est plus ciblé ; l\'embuscade amplifie le coup suivant', () => {
  const sim = makeSim({ n: 1, level: 10, seed: 5, classes: ['assassin'] });
  const p = sim.players[0];
  p.skillRanks.w = 3;
  sim.queueInput('p0', { skill: 2 });
  sim.step();
  assert.ok(p.buffs.stealthUntil > sim.time);
  assert.ok(p.buffs.ambush > 1);
  const hp = p.hp;
  for (const e of sim.enemies) { e.x = p.x + 0.9; e.y = p.y; e.ready = 0; }
  sim.step();
  assert.equal(p.hp, hp, 'aucun ennemi n\'attaque un joueur furtif');
  const e = sim.enemies[0];
  sim.queueInput('p0', { attack: true, aim: { x: e.x, y: e.y } });
  sim.step();
  assert.equal(p.buffs.ambush, 0);
  assert.equal(p.buffs.stealthUntil, 0);
});

test('rejeu déterministe avec portails, invocations et synchronisation d\'inventaire', () => {
  const sim = makeSim({ n: 2, level: 12, seed: 77, classes: ['necromancien', 'assassin'], difficulty: 'difficile' });
  sim.syncInventory('p0', { consumables: { 'potion-soin': 5 }, bag: ['grimoire-ames'] });
  playBots(sim, { seed: 9, maxSeconds: 400 });
  const record = JSON.parse(JSON.stringify(sim.record()));
  assert.equal(record.difficulty, 'difficile');
  assert.ok(sameResult(replayGame(record, data), sim.result));
});

test('ancien compte sans les nouvelles classes : personnages créés au niveau 1', () => {
  const doc = newPlayerDoc({ id: 'x', pseudo: 'Old', passwordHash: 'h' }, data);
  delete doc.characters.assassin;
  delete doc.characters.necromancien;
  const up = ensureCharacters(doc, data);
  assert.equal(up.characters.assassin.level, 1);
  assert.equal(up.characters.necromancien.equipment.weapon, 'grimoire-os');
  assert.ok(publicProfile(doc, data).characters.necromancien.stats.maxHp > 0);
});
