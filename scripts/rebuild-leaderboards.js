// ENF-18 : reconstruction des classements Redis depuis MongoDB (après perte de Redis par exemple).
// Usage : MONGO_URL=... REDIS_URL=... node scripts/rebuild-leaderboards.js
import { MongoRepo } from '../src/repo/mongoRepo.js';
import { createRedis } from '../src/redis/client.js';
import { Leaderboard } from '../src/redis/leaderboard.js';
import { getGameData } from '../src/game/gameData.js';

const repo = new MongoRepo(process.env.MONGO_URL ?? 'mongodb://localhost:27017/?replicaSet=rs0', process.env.MONGO_DB ?? 'embers');
await repo.init({ createIndexes: false });
const redis = createRedis(process.env.REDIS_URL ?? 'redis://localhost:6379');
const t0 = Date.now();
const r = await new Leaderboard(redis, getGameData().rules).rebuild(repo);
console.log(`Classements reconstruits en ${Date.now() - t0} ms : ${r.global} joueurs (général), ${r.weekly} (semaine en cours).`);
await redis.quit();
await repo.close();
