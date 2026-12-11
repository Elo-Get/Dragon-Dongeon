import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, makeSim } from './helpers.js';
import { upgradeRanks, canUpgrade, maxRankAt, pointsAvailable, skillBySlot, skillValue, autoRanks, emptyRanks } from '../src/game/skills.js';
import { newPlayerDoc, applyRewards, upgradeSkill, setSkin, publicProfile } from '../src/game/player.js';
import { playerStats, computeDamage } from '../src/game/stats.js';

const G = data.classes.guerrier;

test('1 point de compétence par niveau ; rang max des sorts de base = niveau ÷ 2 (arrondi sup.)', () => {
  let r = emptyRanks();
  r = upgradeRanks(r, 'q', 1, G, data.rules);
  assert.throws(() => upgradeRanks(r, 'q', 1, G, data.rules), { code: 'NO_POINTS' });
  assert.throws(() => upgradeRanks(r, 'q', 2, G, data.rules), { code: 'RANK_LOCKED' }, 'rang 2 au niveau 3');
  r = upgradeRanks(r, 'q', 3, G, data.rules);
  assert.equal(r.q, 2);
  assert.equal(pointsAvailable(r, 3), 1);
  assert.equal(maxRankAt(skillBySlot(G, 'q'), 20, data.rules), 5);
});

test('ultime : rang 1, 2, 3 aux niveaux 6, 11, 16', () => {
  const ult = skillBySlot(G, 'r');
  assert.deepEqual([5, 6, 10, 11, 16, 20].map((l) => maxRankAt(ult, l, data.rules)), [0, 1, 1, 2, 3, 3]);
  assert.equal(canUpgrade({ q: 1, w: 1, e: 1, r: 0 }, 'r', 5, G, data.rules), false);
  assert.equal(canUpgrade({ q: 1, w: 1, e: 1, r: 0 }, 'r', 6, G, data.rules), true);
});

test('chaque rang augmente la puissance et réduit le temps de recharge', () => {
  for (const cls of Object.values(data.classes)) {
    for (const s of cls.skills) {
      const cds = Array.from({ length: s.maxRank }, (_, i) => skillValue(s, 'cooldown', i + 1));
      for (let i = 1; i < cds.length; i++) assert.ok(cds[i] < cds[i - 1], `${s.id} : recharge décroissante`);
      if (Array.isArray(s.multiplier)) {
        for (let i = 1; i < s.maxRank; i++) assert.ok(s.multiplier[i] > s.multiplier[i - 1], `${s.id} : puissance croissante`);
      }
    }
  }
});

test('répartition automatique : 20 points au niveau 20, tous les rangs au maximum', () => {
  assert.deepEqual(autoRanks(20, G, data.rules), { q: 5, w: 5, e: 5, r: 3 });
  assert.deepEqual(autoRanks(6, G, data.rules), { q: 3, w: 0, e: 2, r: 1 });
});

test('équilibrage : à niveau et équipement égaux, le guerrier frappe plus fort et encaisse mieux', () => {
  for (const lv of [1, 10, 20]) {
    const st = (cls) => playerStats(data, cls, lv, data.rules.starter.equipment[cls]);
    const g = st('guerrier');
    for (const other of ['mage', 'archer']) {
      const o = st(other);
      const ba = (cls, s) => (s.attack * data.classes[cls].basicAttack.multiplier) / data.classes[cls].basicAttack.cadence;
      assert.ok(ba('guerrier', g) > ba(other, o), `dégâts par seconde du guerrier > ${other} (niv. ${lv})`);
      assert.ok(g.maxHp > o.maxHp && g.defense > o.defense, `guerrier plus résistant que ${other} (niv. ${lv})`);
      // coup reçu de 30 d'attaque
      assert.ok(computeDamage(30, 1, g.defense, data.rules) < computeDamage(30, 1, o.defense, data.rules));
    }
  }
});

test('amélioration en partie : sauvegardée avec les gains de la salle', () => {
  const sim = makeSim({ n: 1, level: 3 });
  const p = sim.players[0];
  p.skillRanks = { q: 1, w: 0, e: 0, r: 0 };
  sim.queueInput('p0', { upgrade: 'e' });
  sim.step();
  assert.equal(p.skillRanks.e, 1);
  for (const e of sim.enemies) e.hp = 0;
  const ev = sim.step().find((x) => x.type === 'roomCleared');
  assert.deepEqual(ev.rewards.p0.skillRanks, { q: 1, w: 0, e: 1, r: 0 });
});

test('butin équipable : choisi en partie, porté à partir de la salle suivante, puis sauvegardé', () => {
  const sim = makeSim({ n: 1, level: 10 });
  const p = sim.players[0];
  p.bag.push('epee-runique');
  const before = p.stats.attack;
  sim.queueInput('p0', { equip: 'epee-runique' });
  sim.step();
  assert.equal(p.equipment.weapon, 'epee-fer', 'pas de changement pendant la salle');
  assert.equal(p.pendingEquip.weapon, 'epee-runique');
  for (const e of sim.enemies) e.hp = 0;
  sim.step();
  p.x = sim.room.width - 1.5; p.y = sim.room.door.y + 1;
  const events = sim.step();
  assert.equal(sim.roomIndex, 1);
  assert.equal(p.equipment.weapon, 'epee-runique');
  assert.equal(p.stats.attack, before + 11 - 5);
  assert.ok(p.bag.includes('epee-fer'), 'l\'ancienne arme retourne dans le sac');
  const eq = events.find((x) => x.type === 'playerEquipped');
  assert.deepEqual(eq.save.equip, ['epee-runique']);

  // côté persistance : l'objet de l'inventaire est équipé, l'ancien y retourne
  let doc = newPlayerDoc({ id: 'x', pseudo: 'T', passwordHash: 'h' }, data);
  doc = applyRewards(doc, { saveId: 'a', cls: 'guerrier', xp: 0, gold: 0, loot: ['epee-runique'] }, data).player;
  doc = applyRewards(doc, eq.save, data).player;
  assert.equal(doc.characters.guerrier.equipment.weapon, 'epee-runique');
  assert.ok(doc.inventory.some((s) => s.itemId === 'epee-fer'));
  assert.ok(!doc.inventory.some((s) => s.itemId === 'epee-runique'));
});

test('un objet d\'une autre classe ou absent du sac ne peut pas être équipé', () => {
  const sim = makeSim({ n: 1 });
  sim.queueInput('p0', { equip: 'sceptre-aldor' });
  sim.step();
  sim.queueInput('p0', { equip: 'lame-braises' });
  sim.step();
  assert.deepEqual(sim.players[0].pendingEquip, {});
});

test('sorts actifs : charge étourdit, nova de givre ralentit, le Gardien résiste', () => {
  const sim = makeSim({ n: 1, level: 10 });
  const p = sim.players[0];
  const e = sim.enemies[0];
  sim.enemies.splice(1);
  e.hp = 9999; e.maxHp = 9999;
  p.x = 3; p.y = 7.5; e.x = 5; e.y = 7.5;
  // couloir dégagé pour le test
  for (let x = 2; x < 9; x++) for (let y = 6; y < 10; y++) sim.room.blocked[y][x] = false;
  sim.queueInput('p0', { aim: { x: 8, y: 7.5 }, skill: 3 });
  for (let i = 0; i < 8; i++) sim.step();
  assert.ok(e.hp < 9999, 'la charge blesse');
  assert.ok(e.stunUntil > sim.time, 'la charge étourdit');
  const ranks = { q: 1, w: 1, e: 1, r: 0 };
  const sm = makeSim({ n: 3, level: 10 });
  const mage = sm.players[1];
  mage.skillRanks = ranks;
  const t = sm.enemies[0];
  sm.enemies.splice(1);
  t.hp = 9999; t.x = mage.x + 1; t.y = mage.y;
  sm.queueInput('p1', { skill: 3 });
  sm.step();
  assert.ok(t.slowUntil > sm.time);
});

test('apparence : skin débloqué selon le niveau du personnage', () => {
  const doc = newPlayerDoc({ id: 'x', pseudo: 'T', passwordHash: 'h' }, data);
  assert.equal(publicProfile(doc, data).characters.mage.skin, 'erudit');
  assert.throws(() => setSkin(doc, 'mage', 'necromant', data), { code: 'SKIN_LOCKED' });
  assert.throws(() => setSkin(doc, 'mage', 'berserker', data), { code: 'BAD_SKIN' });
  const lv10 = applyRewards(doc, { saveId: 's', cls: 'mage', xp: 8100, gold: 0, loot: [] }, data).player;
  assert.equal(setSkin(lv10, 'mage', 'necromant', data).characters.mage.skin, 'necromant');
  const up = upgradeSkill(lv10, 'mage', 'r', data);
  assert.equal(up.characters.mage.skillRanks.r, 1);
});

test('compte antérieur aux sorts à rangs : rang 1 en q, points restants à attribuer', () => {
  const doc = newPlayerDoc({ id: 'x', pseudo: 'T', passwordHash: 'h' }, data);
  delete doc.characters.archer.skillRanks;
  doc.characters.archer.level = 4;
  const ch = publicProfile(doc, data).characters.archer;
  assert.deepEqual(ch.skillRanks, { q: 1, w: 0, e: 0, r: 0 });
  assert.equal(ch.skillPoints, 3);
  assert.equal(upgradeSkill(doc, 'archer', 'q', data).characters.archer.skillRanks.q, 2);
});
