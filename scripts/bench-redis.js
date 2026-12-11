// ENF-16 : lecture de session < 1 ms ; rang d'un joueur < 2 ms (p95), sur un classement de 100 000 joueurs.
// Usage : REDIS_URL=redis://localhost:6379 node scripts/bench-redis.js [joueurs=100000] [mesures=5000]
import { performance } from 'node:perf_hooks';
import Redis from 'ioredis';

const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
const players = Number(process.argv[2] ?? 100_000);
const samples = Number(process.argv[3] ?? 5000);
const redis = new Redis(url);
const LB = 'bench:lb:global';
const SESS = (i) => `bench:session:${i}`;

console.log(`Préparation : ${players} scores et ${Math.min(players, 20000)} sessions…`);
for (let i = 0; i < players; i += 5000) {
  const m = redis.pipeline();
  for (let j = i; j < Math.min(players, i + 5000); j++) {
    m.zadd(LB, Math.floor(Math.random() * 3000), `player-${j}`);
    if (j < 20000) m.set(SESS(j), JSON.stringify({ playerId: `player-${j}`, pseudo: `P${j}`, role: 'player' }), 'EX', 600);
  }
  await m.exec();
}

async function measure(label, fn) {
  const t = [];
  for (let i = 0; i < samples; i++) {
    const t0 = performance.now();
    await fn(i);
    t.push(performance.now() - t0);
  }
  t.sort((a, b) => a - b);
  const p = (q) => t[Math.ceil(t.length * q) - 1].toFixed(3);
  console.log(`${label} : p50 ${p(0.5)} ms · p95 ${p(0.95)} ms · p99 ${p(0.99)} ms`);
  return Number(p(0.95));
}

const s = await measure('Lecture de session (GET)', (i) => redis.get(SESS(i % 20000)));
const r = await measure('Rang d\'un joueur (ZREVRANK + ZSCORE)', (i) => Promise.all([redis.zrevrank(LB, `player-${(i * 7919) % players}`), redis.zscore(LB, `player-${(i * 7919) % players}`)]));
const top = await measure('Top 10 (ZREVRANGE WITHSCORES)', () => redis.zrevrange(LB, 0, 9, 'WITHSCORES'));
console.log(`ENF-16 session < 1 ms : ${s < 1 ? 'ATTEINT' : 'NON ATTEINT'} · rang < 2 ms : ${r < 2 ? 'ATTEINT' : 'NON ATTEINT'} (p95, temps aller-retour client compris)`);
void top;

const del = redis.pipeline().del(LB);
for (let j = 0; j < Math.min(players, 20000); j++) del.del(SESS(j));
await del.exec();
await redis.quit();
