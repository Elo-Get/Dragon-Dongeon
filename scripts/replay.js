// UC-14 : vérifier une partie enregistrée en la rejouant depuis sa graine et ses entrées.
// Usage : MONGO_URL=... node scripts/replay.js <gameId>
import { MongoRepo } from '../src/repo/mongoRepo.js';
import { getGameData } from '../src/game/gameData.js';
import { replayGame } from '../src/game/replay.js';

const gameId = process.argv[2];
if (!gameId) {
  console.error('Usage : node scripts/replay.js <gameId>');
  process.exit(1);
}
const repo = new MongoRepo(process.env.MONGO_URL ?? 'mongodb://localhost:27017/?replicaSet=rs0', process.env.MONGO_DB ?? 'embers');
await repo.init({ createIndexes: false });
const rec = await repo.getGameRecord(gameId);
if (!rec) {
  console.error('Enregistrement introuvable (il est conservé 30 jours).');
  process.exit(1);
}
const t0 = Date.now();
const result = replayGame(rec, getGameData());
const stored = rec.result;
// même ordre de joueurs dans l'enregistrement et dans le résumé
const same = (a, b) => a.score === b.score && a.kills === b.kills && a.xp === b.xp && a.gold === b.gold && JSON.stringify(a.loot) === JSON.stringify(b.loot);
let ok = result.success === stored.success && result.roomsCleared === stored.roomsCleared && result.bossKilled === stored.bossKilled;
console.log(`Partie ${gameId} rejouée en ${Date.now() - t0} ms (${result.ticks} ticks, ${rec.inputs.length} entrées).`);
result.players.forEach((p, i) => {
  const s = stored.players[i];
  const match = s && same(p, s);
  ok &&= match;
  console.log(`  ${String(s?.pseudo ?? p.pseudo).padEnd(16)} score rejoué ${String(p.score).padStart(5)} · enregistré ${String(s?.score ?? '-').padStart(5)} · ${match ? 'identique' : 'DIFFÉRENT'}`);
});
console.log(ok ? 'Résultat IDENTIQUE : partie vérifiée.' : 'Résultat DIFFÉRENT : partie suspecte.');
await repo.close();
process.exit(ok ? 0 : 2);
