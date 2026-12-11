// ENF-03 / ENF-04 : 50 groupes de 4 bots (200 connexions) qui jouent réellement ; mesure de la latence
// aller-retour Socket.IO et lecture des métriques serveur (CPU, durée des ticks).
// Usage : node scripts/loadtest-realtime.js --url http://localhost:8080 --groups 50 --duration 120
// Plusieurs URL (instances) : --url http://localhost:3001,http://localhost:3002 (les bots sont répartis).
// Latence simulée (ENF-03) : --latency 150
import { BotClient } from './lib/botClient.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []));
const urls = (args.url ?? 'http://localhost:3000').split(',');
const groups = Number(args.groups ?? 50);
const duration = Number(args.duration ?? 120);
const latencyMs = Number(args.latency ?? 0); // ENF-03 : --latency 150 simule 150 ms aller-retour
const run = Date.now().toString(36).slice(-4);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => (arr.length ? arr.slice().sort((a, b) => a - b)[Math.ceil(arr.length * p) - 1] : NaN);

async function metrics() {
  const out = [];
  for (const u of new Set(urls)) {
    try { out.push(await (await fetch(`${u}/metrics`)).json()); } catch { /* instance injoignable */ }
  }
  return out;
}

console.log(`Création de ${groups * 4} bots sur ${urls.join(', ')}…`);
const bots = [];
for (let i = 0; i < groups * 4; i++) {
  const b = new BotClient(urls[i % urls.length], `lt${run}_${i}`, undefined, { latencyMs });
  bots.push(b);
}
// inscriptions par paquets (bcrypt est volontairement coûteux)
for (let i = 0; i < bots.length; i += 20) await Promise.all(bots.slice(i, i + 20).map((b) => b.registerOrLogin()));
for (let i = 0; i < bots.length; i += 50) await Promise.all(bots.slice(i, i + 50).map((b) => b.connect()));
console.log(`${bots.length} connexions ouvertes.`);

const classes = ['guerrier', 'mage', 'archer', 'mage'];
let games = 0;
let finished = 0;
async function playGroup(g) {
  const members = bots.slice(g * 4, g * 4 + 4);
  const leader = members[0];
  const deadline = Date.now() + duration * 1000;
  while (Date.now() < deadline) {
    let r = await leader.emit('party:create', { cls: classes[0] });
    if (!r.ok) { await sleep(500); continue; }
    const code = r.party.code;
    for (let i = 1; i < 4; i++) await members[i].emit('party:join', { code, cls: classes[i] });
    for (const m of members) await m.emit('party:ready', { ready: true });
    r = await leader.emit('party:launch');
    if (!r.ok) { console.warn('lancement refusé', r.error); await sleep(1000); continue; }
    games++;
    for (const m of members) { m.ended = null; m.playLoop(20); }
    while (!leader.ended && Date.now() < deadline) await sleep(250);
    for (const m of members) m.stopLoop();
    if (leader.ended) finished++;
    else for (const m of members) await m.emit('game:leave');
    await sleep(300);
    for (const m of members) await m.emit('party:leave');
  }
}

const t0 = Date.now();
const samples = [];
const pinger = setInterval(async () => {
  await Promise.all(bots.filter((_, i) => i % 5 === 0).map((b) => b.ping().catch(() => {})));
}, 1000);
const sampler = setInterval(async () => samples.push(...(await metrics())), 5000);

await Promise.all(Array.from({ length: groups }, (_, g) => playGroup(g)));
clearInterval(pinger);
clearInterval(sampler);
const final = await metrics();

const rtts = bots.flatMap((b) => b.rtts);
console.log('\n===== Résultats =====');
console.log(`Durée : ${Math.round((Date.now() - t0) / 1000)} s · groupes : ${groups} · connexions : ${bots.length}${latencyMs ? ` · latence simulée ${latencyMs} ms` : ''}`);
console.log(`Parties lancées : ${games} · terminées : ${finished}`);
console.log(`Latence aller-retour Socket.IO : p50 ${pct(rtts, 0.5)?.toFixed(1)} ms · p95 ${pct(rtts, 0.95)?.toFixed(1)} ms · p99 ${pct(rtts, 0.99)?.toFixed(1)} ms (${rtts.length} mesures)`);
for (const m of final) {
  const cpu = samples.filter((s) => s.instance === m.instance).map((s) => s.cpuPercent);
  console.log(`Instance ${m.instance} : CPU moyen ${(cpu.reduce((a, b) => a + b, 0) / (cpu.length || 1)).toFixed(1)} % · CPU max ${Math.max(0, ...cpu)} % · tick p95 ${m.tickMs.p95} ms · max ${m.tickMs.max} ms · entrées acceptées ${m.counters.inputsAccepted} · limitées ${m.counters.inputsRateLimited} · rejetées ${m.counters.inputsRejected}`);
}
if (latencyMs) console.log(`Objectif « jouable à ${latencyMs} ms simulés » : ${finished > 0 ? 'parties menées à terme' : 'aucune partie terminée'} (${finished}/${games})`);
else console.log(`Objectif RTT < 100 ms : ${pct(rtts, 0.95) < 100 ? 'ATTEINT' : 'NON ATTEINT'} (p95)`);
for (const b of bots) b.close();
process.exit(0);
