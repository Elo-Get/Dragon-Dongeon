import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, FakeRedisList, silentLogger } from './helpers.js';
import { MemoryRepo } from '../src/repo/memoryRepo.js';
import { SaveService } from '../src/services/saveService.js';
import { newPlayerDoc } from '../src/game/player.js';

async function setup() {
  const repo = new MemoryRepo();
  await repo.createPlayer(newPlayerDoc({ id: 'p1', pseudo: 'Sauve', passwordHash: 'h' }, data));
  const redis = new FakeRedisList();
  const svc = new SaveService({ repo, redis, data, logger: silentLogger, retryMs: 1e9 });
  return { repo, redis, svc };
}

const rewards = (id, gold = 50) => ({ saveId: id, cls: 'guerrier', xp: 120, gold, loot: ['epee-acier'], consumed: {} });

test('sauvegarde de fin de salle : XP, or et butin écrits, version incrémentée', async () => {
  const { repo, svc } = await setup();
  const r = await svc.save('p1', rewards('a'));
  assert.equal(r.ok, true);
  const p = await repo.getPlayer('p1');
  assert.equal(p.characters.guerrier.xp, 120);
  assert.equal(p.gold, 150);
  assert.equal(p.version, 2);
  svc.stop();
});

test('conflit de version : relecture puis nouvelle tentative réussie', async () => {
  const { repo, svc } = await setup();
  const original = repo.replacePlayer.bind(repo);
  let first = true;
  repo.replacePlayer = async (doc, v) => {
    if (first) { first = false; const cur = await repo.getPlayer('p1'); await original({ ...cur, gold: cur.gold + 7 }, cur.version); }
    return original(doc, v);
  };
  await svc.save('p1', rewards('b'));
  assert.equal((await repo.getPlayer('p1')).gold, 100 + 7 + 50, 'les deux écritures sont conservées');
  svc.stop();
});

test('panne de la base : sauvegarde mise en file puis appliquée une seule fois au retour', async () => {
  const { repo, redis, svc } = await setup();
  repo.down = true;
  const r = await svc.save('p1', rewards('c'));
  assert.equal(r.queued, true);
  assert.equal(await svc.pendingCount(), 1);
  repo.down = false;
  await svc.flushPending();
  await svc.flushPending();
  assert.equal(await redis.llen('pending:saves'), 0);
  assert.equal((await repo.getPlayer('p1')).gold, 150);
  svc.stop();
});

test('panne simultanée de la base et de Redis : file en mémoire, aucune perte de progression', async () => {
  const { repo, redis, svc } = await setup();
  repo.down = true;
  redis.down = true;
  await svc.save('p1', rewards('d'));
  repo.down = false;
  redis.down = false;
  await svc.flushPending();
  assert.equal((await repo.getPlayer('p1')).characters.guerrier.xp, 120);
  svc.stop();
});
