// ENF-06 : volumétrie démontrée — 100 000 joueurs, 1 million de parties, 2 millions de messages (~2 Go).
// Génère les données SANS index, mesure les requêtes critiques avec explain('executionStats'),
// crée les index, re-mesure, et écrit docs/resultats-volumetrie.md.
//
// Usage : MONGO_URL="mongodb://localhost:27017/?replicaSet=rs0" node scripts/volumetrie.js
//   --db embers_volumetrie   base utilisée (effacée !) — jamais la base de production par défaut
//   --players 100000 --games 1000000 --chat 2000000
//   --skip-generate           re-mesurer sans régénérer
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { INDEXES } from '../src/repo/mongoRepo.js';
import { getGameData } from '../src/game/gameData.js';
import { createRng } from '../src/game/rng.js';
import { weekBounds } from '../src/redis/leaderboard.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]?.startsWith('--') || arr[i + 1] === undefined ? true : arr[i + 1]]] : acc), []));
const url = process.env.MONGO_URL ?? 'mongodb://localhost:27017/?replicaSet=rs0';
const dbName = args.db ?? 'embers_volumetrie';
const N = { players: Number(args.players ?? 100_000), games: Number(args.games ?? 1_000_000), chat: Number(args.chat ?? 2_000_000) };
const BATCH = 10_000;
const data = getGameData();
const rng = createRng(2026);
const CLASSES = ['guerrier', 'mage', 'archer'];
const equipIds = data.items.items.map((i) => i.id);
const DAY = 86_400_000;
const now = Date.now();
const WORDS = 'salut prêt go boss attention soin potion à gauche derrière moi prêtre archer bien joué on y va encore une gg merci le gardien porte ouverte'.split(' ');

const client = new MongoClient(url);
await client.connect();
const db = client.db(dbName);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const playerIds = [];
function pseudo(i) { return `Joueur${String(i).padStart(6, '0')}`; }
function sentence() { const n = rng.int(3, 25); return Array.from({ length: n }, () => rng.pick(WORDS)).join(' ').slice(0, 200); }

async function generate() {
  log(`Base ${dbName} : suppression puis génération (${N.players} joueurs, ${N.games} parties, ${N.chat} messages)`);
  await db.dropDatabase();
  for (const c of ['players', 'games', 'chat']) await db.createCollection(c);

  for (let i = 0; i < N.players; i += BATCH) {
    const docs = [];
    for (let j = i; j < Math.min(N.players, i + BATCH); j++) {
      const id = randomUUID();
      playerIds.push(id);
      const characters = {};
      for (const cls of CLASSES) {
        const level = rng.int(1, 20);
        characters[cls] = { xp: 100 * (level - 1) ** 2 + rng.int(0, 99), level, equipment: { ...data.rules.starter.equipment[cls] } };
      }
      docs.push({
        _id: id, pseudo: pseudo(j), pseudoLower: pseudo(j).toLowerCase(),
        passwordHash: '$2a$10$' + 'x'.repeat(53), role: 'player', suspended: rng.chance(0.01),
        createdAt: new Date(now - rng.int(0, 365) * DAY), gold: rng.int(0, 5000),
        inventory: Array.from({ length: rng.int(3, 25) }, () => ({ itemId: rng.pick(equipIds), qty: 1 })),
        characters, bestScore: rng.chance(0.9) ? rng.int(50, 2500) : 0, gamesPlayed: rng.int(0, 200), appliedSaves: [], version: rng.int(1, 500),
      });
    }
    await db.collection('players').insertMany(docs, { ordered: false });
  }
  log('joueurs insérés');

  for (let i = 0; i < N.games; i += BATCH) {
    const docs = [];
    for (let j = i; j < Math.min(N.games, i + BATCH); j++) {
      const endedAt = new Date(now - rng.int(0, 90 * 24 * 60) * 60_000);
      const n = rng.int(1, 4);
      const success = rng.chance(0.45);
      docs.push({
        _id: randomUUID(), seed: rng.int(0, 2 ** 31), party: randomUUID().slice(0, 6).toUpperCase(),
        startedAt: new Date(endedAt - rng.int(60, 900) * 1000), endedAt, durationSeconds: rng.int(60, 900),
        success, reason: success ? 'victory' : 'defeat', roomsCleared: success ? 4 : rng.int(0, 3), bossKilled: success,
        players: Array.from({ length: n }, () => {
          const k = rng.int(0, N.players - 1);
          return {
            playerId: playerIds[k], pseudo: pseudo(k), cls: rng.pick(CLASSES), score: rng.int(0, 2500), kills: rng.int(0, 40),
            xp: rng.int(0, 1800), gold: rng.int(0, 600), loot: Array.from({ length: rng.int(2, 11) }, () => rng.pick(equipIds)),
          };
        }),
      });
    }
    await db.collection('games').insertMany(docs, { ordered: false });
    if ((i / BATCH) % 10 === 9) log(`parties : ${i + BATCH}`);
  }
  log('parties insérées');

  for (let i = 0; i < N.chat; i += BATCH) {
    const docs = [];
    for (let j = i; j < Math.min(N.chat, i + BATCH); j++) {
      const k = rng.int(0, N.players - 1);
      docs.push({
        _id: randomUUID(), party: `P${String(rng.int(0, 199_999)).padStart(6, '0')}`, playerId: playerIds[k], pseudo: pseudo(k),
        text: sentence(), createdAt: new Date(now - rng.int(0, 6 * 24 * 60) * 60_000),
      });
    }
    await db.collection('chat').insertMany(docs, { ordered: false });
    if ((i / BATCH) % 20 === 19) log(`messages : ${i + BATCH}`);
  }
  log('messages insérés');
}

async function sampleIds() {
  const p = await db.collection('players').aggregate([{ $sample: { size: 1 } }]).next();
  const c = await db.collection('chat').aggregate([{ $sample: { size: 1 } }]).next();
  return { playerId: p._id, pseudoLower: p.pseudoLower, party: c.party, prefix: p.pseudoLower.slice(0, 10) };
}

function summarize(plan) {
  const st = plan.executionStats ?? plan.stages?.[0]?.$cursor?.executionStats ?? {};
  const stages = [];
  const walk = (s) => { if (!s) return; stages.push(s.stage); walk(s.inputStage); (s.inputStages ?? []).forEach(walk); };
  walk(st.executionStages);
  return { ms: st.executionTimeMillis ?? null, examined: st.totalDocsExamined ?? null, keys: st.totalKeysExamined ?? null, returned: st.nReturned ?? null, plan: stages.join(' ← ') || '?' };
}

async function wall(fn, runs = 5) {
  await fn();
  const t = [];
  for (let i = 0; i < runs; i++) { const t0 = performance.now(); await fn(); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  return Math.round(t[Math.floor(t.length / 2)] * 10) / 10;
}

async function measure(ids) {
  const { from, to } = weekBounds(new Date());
  const players = db.collection('players');
  const games = db.collection('games');
  const chat = db.collection('chat');
  const weekly = [
    { $match: { endedAt: { $gte: from, $lt: to } } },
    { $unwind: '$players' },
    { $group: { _id: '$players.playerId', score: { $max: '$players.score' } } },
  ];
  const Q = [
    ['Connexion : joueur par pseudo', () => players.find({ pseudoLower: ids.pseudoLower }), () => players.findOne({ pseudoLower: ids.pseudoLower })],
    ['Admin : recherche par début de pseudo', () => players.find({ pseudoLower: { $regex: `^${ids.prefix}` } }).sort({ pseudoLower: 1 }).limit(20), () => players.find({ pseudoLower: { $regex: `^${ids.prefix}` } }).sort({ pseudoLower: 1 }).limit(20).toArray()],
    ['Profil : 5 dernières parties d\'un joueur', () => games.find({ 'players.playerId': ids.playerId }).sort({ endedAt: -1 }).limit(5), () => games.find({ 'players.playerId': ids.playerId }).sort({ endedAt: -1 }).limit(5).toArray()],
    ['Chat : 50 derniers messages d\'un groupe', () => chat.find({ party: ids.party }).sort({ createdAt: -1 }).limit(50), () => chat.find({ party: ids.party }).sort({ createdAt: -1 }).limit(50).toArray()],
    ['Suppression de compte : messages d\'un joueur', () => chat.find({ playerId: ids.playerId }), () => chat.find({ playerId: ids.playerId }).toArray()],
    ['Classement : top 10 des meilleurs scores', () => players.find({ bestScore: { $gt: 0 } }).sort({ bestScore: -1 }).limit(10), () => players.find({ bestScore: { $gt: 0 } }).sort({ bestScore: -1 }).limit(10).toArray()],
    ['Reconstruction du classement hebdomadaire', () => games.aggregate(weekly), () => games.aggregate(weekly).toArray()],
  ];
  const out = [];
  for (const [name, cursor, run] of Q) {
    const plan = await cursor().explain('executionStats');
    out.push({ name, ...summarize(plan), wallMs: await wall(run) });
  }
  return out;
}

if (!args['skip-generate']) await generate();
else { log('Génération ignorée'); }

const stats = await db.stats({ scale: 1024 * 1024 });
log(`Taille des données : ${Math.round(stats.dataSize)} Mo (stockage ${Math.round(stats.storageSize)} Mo)`);
const ids = await sampleIds();

for (const name of Object.keys(INDEXES)) {
  if (['players', 'games', 'chat'].includes(name)) await db.collection(name).dropIndexes().catch(() => {});
}
log('Mesures SANS index…');
const before = await measure(ids);
log('Création des index…');
const t0 = performance.now();
for (const name of ['players', 'games', 'chat']) await db.collection(name).createIndexes(INDEXES[name]);
log(`Index créés en ${Math.round((performance.now() - t0) / 1000)} s`);
const after = await measure(ids);
const idx = await db.stats({ scale: 1024 * 1024 });

const counts = {
  players: await db.collection('players').estimatedDocumentCount(),
  games: await db.collection('games').estimatedDocumentCount(),
  chat: await db.collection('chat').estimatedDocumentCount(),
};
let md = `# Résultats de volumétrie (ENF-06)\n\nGénéré par \`scripts/volumetrie.js\` le ${new Date().toLocaleString('fr-FR')}.\n\n`;
md += `| Collection | Documents |\n|---|---|\n| players | ${counts.players} |\n| games | ${counts.games} |\n| chat | ${counts.chat} |\n\n`;
md += `Taille des données : **${Math.round(stats.dataSize)} Mo**, stockage ${Math.round(stats.storageSize)} Mo, index ${Math.round(idx.indexSize)} Mo.\n\n`;
md += '| Requête critique | Sans index : plan | docs examinés | temps (ms) | Avec index : plan | clés / docs examinés | temps (ms) | Objectif < 50 ms |\n|---|---|---|---|---|---|---|---|\n';
before.forEach((b, i) => {
  const a = after[i];
  md += `| ${b.name} | ${b.plan} | ${b.examined} | ${b.wallMs} | ${a.plan} | ${a.keys} / ${a.examined} | ${a.wallMs} | ${a.wallMs < 50 ? 'oui' : 'non'} |\n`;
});
md += '\nTemps = médiane de 5 exécutions côté client (aller-retour compris) ; plans et documents examinés issus de `explain(\'executionStats\')`.\n';
writeFileSync(new URL('../docs/resultats-volumetrie.md', import.meta.url), md);
console.log(`\n${md}`);
await client.close();
