import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim, playBots } from './helpers.js';
import { resolveSkill, evolutionTier, skillValue } from '../src/game/skills.js';
import { circleBlocked, moveCircle } from '../src/game/physics.js';

const skill = (cls, id) => data.classes[cls].skills.find((s) => s.id === id);

test('évolutions : nouveau nom et sort plus puissant aux niveaux 8 et 15', () => {
  assert.deepEqual([1, 7, 8, 14, 15, 20].map((l) => evolutionTier(l, data.rules)), [0, 0, 1, 1, 2, 2]);
  for (const cls of Object.values(data.classes)) {
    for (const s of cls.skills) {
      const [t0, t1, t2] = [1, 8, 15].map((l) => resolveSkill(s, l));
      assert.equal(t0.name, s.name);
      assert.notEqual(t1.name, t0.name, `${s.id} évolue au niveau 8`);
      assert.notEqual(t2.name, t1.name, `${s.id} évolue au niveau 15`);
      assert.equal(t2.tier, 2);
      for (const r of [1, s.maxRank]) {
        assert.ok(skillValue(t2, 'cooldown', r) <= skillValue(t0, 'cooldown', r));
        if (s.multiplier) assert.ok(skillValue(t2, 'multiplier', r) * (skillValue(t2, 'count', r) ?? 1) * (t2.waves ?? 1) > skillValue(t0, 'multiplier', r) * (skillValue(t0, 'count', r) ?? 1), `${s.id} plus puissant au total`);
      }
    }
  }
  assert.equal(resolveSkill(skill('mage', 'bouleDeFeu'), 15).count, 3);
  assert.equal(resolveSkill(skill('guerrier', 'coupPuissant'), 8).arc, 150);
});

test('évolution en partie : au début de la salle suivante, sorts remplacés et événement émis', () => {
  const sim = makeSim({ n: 1, level: 7 });
  const p = sim.players[0];
  assert.equal(p.tier, 0);
  p.xp = 100 * 7 ** 2; // niveau 8 atteint pendant la salle
  for (const e of sim.enemies) e.hp = 0;
  sim.step();
  p.x = sim.room.width - 1.5; p.y = sim.room.door.y + 1;
  const ev = sim.step().find((x) => x.type === 'evolved');
  assert.ok(ev);
  assert.equal(p.tier, 1);
  assert.equal(p.skills[0].name, 'Fendoir runique');
});

test('Pluie de comètes : 3 boules de feu ; Météore évolué : 5 impacts', () => {
  const sim = makeSim({ n: 2, level: 16 });
  const mage = sim.players[1];
  sim.queueInput('p1', { aim: { x: mage.x + 4, y: mage.y }, skill: 1 });
  sim.step();
  assert.equal(sim.projectiles.filter((x) => x.kind === 'fireball').length, 3);
  sim.queueInput('p1', { aim: { x: mage.x + 4, y: mage.y }, skill: 4 });
  sim.step();
  assert.equal(sim.effects.filter((x) => x.kind === 'meteor').length, 5);
});

test('collision : un joueur traverse une ligne de monstres en les poussant, sans être bloqué', () => {
  const sim = makeSim({ n: 1, level: 10 });
  const p = sim.players[0];
  for (let y = 0; y < sim.room.height; y++) for (let x = 0; x < sim.room.width; x++) sim.room.blocked[y][x] = x === 0 || y === 0 || x === sim.room.width - 1 || y === sim.room.height - 1;
  sim.enemies.splice(3);
  sim.enemies.forEach((e, i) => { e.x = 8; e.y = 6.6 + i * 0.8; e.hp = 1e6; e.maxHp = 1e6; e.ready = 1e9; e.speed = 0; });
  p.x = 4; p.y = 7.5;
  for (let i = 0; i < 40; i++) { sim.queueInput('p0', { move: { x: 1, y: 0 } }); sim.step(); }
  assert.ok(p.x > 11, `le joueur a traversé (x = ${p.x.toFixed(2)})`);
  assert.ok(sim.enemies.some((e) => Math.hypot(e.x - 8, e.y - (6.6 + sim.enemies.indexOf(e) * 0.8)) > 0.2), 'au moins un monstre a été poussé');
});

test('collision : glissement sur l\'angle d\'un bloc au lieu de rester accroché', () => {
  const room = { width: 10, height: 10, blocked: Array.from({ length: 10 }, (_, y) => Array.from({ length: 10 }, (_, x) => x === 5 && y === 5)) };
  const ent = { x: 4.5, y: 4.92 }; // frôle le coin supérieur du bloc (5,5)
  for (let i = 0; i < 20; i++) moveCircle(room, ent, 0.2, 0, 0.3);
  assert.ok(ent.x > 6, `contournement du coin (x = ${ent.x.toFixed(2)})`);
  assert.ok(!circleBlocked(room, ent.x, ent.y, 0.3));
});

test('collision : en partie complète, aucune entité ne finit jamais dans un obstacle', () => {
  for (const seed of [3, 17, 2026]) {
    const sim = makeSim({ n: 4, level: 12, seed });
    const check = () => {
      for (const p of sim.players) if (!p.removed) assert.ok(!circleBlocked(sim.room, p.x, p.y, data.rules.player.radius), `joueur dans un mur (graine ${seed}, tick ${sim.tick})`);
      for (const e of sim.enemies) assert.ok(!circleBlocked(sim.room, e.x, e.y, e.radius), `monstre dans un mur (graine ${seed})`);
    };
    const step = sim.step.bind(sim);
    sim.step = () => { const ev = step(); check(); return ev; };
    playBots(sim, { seed, maxSeconds: 300 });
  }
});
