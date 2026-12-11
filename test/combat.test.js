import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.js';
import { computeDamage, roomFactor, coopHpFactor } from '../src/game/stats.js';

test('formule de dégâts : max(1, arrondi(att × mult × 100 / (100 + 5 × déf)))', () => {
  assert.equal(computeDamage(20, 1, 3, data.rules), Math.round(2000 / 115));
  assert.equal(computeDamage(20, 1.8, 3, data.rules), Math.round(3600 / 115));
});

test('10 de défense réduit d\'un tiers, 20 de moitié', () => {
  assert.equal(computeDamage(30, 1, 10, data.rules), 20);
  assert.equal(computeDamage(30, 1, 20, data.rules), 15);
});

test('jamais invulnérable : au moins 1 dégât', () => {
  assert.equal(computeDamage(1, 0.1, 500, data.rules), 1);
});

test('multiplicateurDegats s\'applique aux dégâts des joueurs', () => {
  assert.equal(computeDamage(20, 1, 0, data.rules, 2), 40);
});

test('facteur de salle 1 + perRoom × indice et coopération 1 + 0,5 × (n − 1)', () => {
  const k = data.enemies.roomFactor.perRoom;
  for (const i of [0, 1, 2, 5]) assert.ok(Math.abs(roomFactor(i, data) - (1 + k * i)) < 1e-9);
  assert.deepEqual([1, 2, 3, 4].map((n) => coopHpFactor(n, data.balanceDefaults)), [1, 1.5, 2, 2.5]);
});
