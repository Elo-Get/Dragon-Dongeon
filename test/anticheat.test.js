import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim } from './helpers.js';
import { validateInput, schemas, parse } from '../src/services/validation.js';
import { MemoryRateLimiter, slidingWindowCheck } from '../src/redis/rateLimit.js';

test('entrée valide acceptée', () => {
  const r = validateInput({ seq: 1, move: { x: 0.6, y: 0.8 }, aim: { x: 10, y: 5 }, attack: true, skill: 1 });
  assert.equal(r.ok, true);
});

test('vecteur de déplacement de norme > 1 rejeté (vitesse maximale)', () => {
  assert.deepEqual(validateInput({ move: { x: 1, y: 1 } }), { ok: false, reason: 'speed' });
  assert.equal(validateInput({ move: { x: 5, y: 0 } }).ok, false);
});

test('champs inconnus, types faux ou valeurs hors bornes rejetés', () => {
  assert.equal(validateInput({ move: { x: 0, y: 0 }, damage: 9999 }).ok, false);
  assert.equal(validateInput({ skill: 6 }).ok, false);
  assert.equal(validateInput({ skill: 5 }).ok, true, 'compétence d\'arme');
  assert.equal(validateInput({ drop: '../x' }).ok, false);
  assert.equal(validateInput({ upgrade: 'x' }).ok, false);
  assert.equal(validateInput({ equip: '../../etc' }).ok, false);
  assert.equal(validateInput({ aim: { x: 1e9, y: 0 } }).ok, false);
  assert.equal(validateInput({ use: 'potion-infinie' }).ok, false);
  assert.equal(validateInput('texte').ok, false);
});

test('le serveur impose la vitesse : 1 s de déplacement = 4 cases au plus', () => {
  const sim = makeSim({ seed: 5 });
  const p = sim.players[0];
  p.x = 5; p.y = 7.5;
  const start = { x: p.x, y: p.y };
  for (let i = 0; i < 20; i++) { sim.queueInput('p0', { move: { x: 1, y: 0 } }); sim.step(); }
  assert.ok(Math.hypot(p.x - start.x, p.y - start.y) <= 4.0001);
});

test('un joueur hors combat ne peut pas agir', () => {
  const sim = makeSim({ n: 2 });
  const p = sim.players[0];
  p.alive = false; p.hp = 0;
  const before = { x: p.x, y: p.y, potions: p.consumables['potion-soin'] };
  sim.queueInput('p0', { move: { x: 1, y: 0 }, use: 'potion-soin', skill: 1 });
  sim.step();
  assert.deepEqual({ x: p.x, y: p.y, potions: p.consumables['potion-soin'] }, before);
});

test('un sort de rang 0 ne peut pas être lancé ; un point de compétence le débloque', () => {
  const sim = makeSim({ level: 1 }); // niveau 1 : rang 1 en q, rien en w
  const p = sim.players[0];
  assert.deepEqual(p.skillRanks, { q: 1, w: 0, e: 0, r: 0 });
  sim.queueInput('p0', { skill: 2 });
  sim.step();
  assert.equal(p.buffs.warcryUntil, 0);
  p.skillRanks.q = 0; // point libéré
  sim.queueInput('p0', { upgrade: 'w' });
  sim.step();
  assert.equal(p.skillRanks.w, 1);
  sim.queueInput('p0', { skill: 2 });
  sim.step();
  assert.ok(p.buffs.warcryUntil > 0);
});

test('amélioration refusée sans point disponible ou au-delà du rang permis', () => {
  const sim = makeSim({ level: 1 });
  sim.queueInput('p0', { upgrade: 'q' });
  sim.step();
  assert.equal(sim.players[0].skillRanks.q, 1, 'aucun point libre au niveau 1');
});

test('limitation : 30 entrées de jeu par seconde', async () => {
  const rl = new MemoryRateLimiter(data.rules);
  const now = 1_000_000;
  let ok = 0;
  for (let i = 0; i < 40; i++) if (await rl.allowInput('p', now + i)) ok++;
  assert.equal(ok, 30);
  assert.equal(await rl.allowInput('p', now + 1000), true, 'nouvelle seconde, nouveau quota');
});

test('limitation : 5 messages de chat par 10 s (fenêtre glissante)', async () => {
  const rl = new MemoryRateLimiter(data.rules);
  const t = 5_000_000;
  for (let i = 0; i < 5; i++) assert.equal(await rl.allowChat('p', t + i * 100), true);
  assert.equal(await rl.allowChat('p', t + 600), false);
  assert.equal(await rl.allowChat('p', t + 10_001), true, 'le premier message est sorti de la fenêtre');
  assert.equal(slidingWindowCheck([1, 2, 3], 4, 10, 3).allowed, false);
});

test('chat : 200 caractères maximum, message vide refusé', () => {
  assert.equal(parse(schemas.chat, { text: 'a'.repeat(200) }).text.length, 200);
  assert.throws(() => parse(schemas.chat, { text: 'a'.repeat(201) }), { code: 'VALIDATION' });
  assert.throws(() => parse(schemas.chat, { text: '   ' }), { code: 'VALIDATION' });
});

test('compte : pseudo 3-16 caractères, mot de passe 8 minimum', () => {
  assert.throws(() => parse(schemas.register, { pseudo: 'ab', password: '12345678' }));
  assert.throws(() => parse(schemas.register, { pseudo: 'abc', password: '1234567' }));
  assert.throws(() => parse(schemas.register, { pseudo: 'a b c', password: '12345678' }));
  assert.equal(parse(schemas.register, { pseudo: 'Duguesclin_1', password: '12345678' }).pseudo, 'Duguesclin_1');
});
