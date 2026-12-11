// ENF-05 : p95 < 100 ms pour la lecture de profil et la sauvegarde, avec 200 clients simulés.
// Chaque client a son propre compte ; l'écriture alterne retirer / équiper l'arme
// (lecture + écriture avec verrouillage optimiste, comme une sauvegarde).
// Usage : node scripts/loadtest-rest.js --url http://localhost:3000 --clients 200 --duration 20
import autocannon from 'autocannon';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []));
const url = args.url ?? 'http://localhost:3000';
const clients = Number(args.clients ?? 200);
const duration = Number(args.duration ?? 20);
const run = Date.now().toString(36).slice(-4);

async function register(i) {
  const res = await fetch(`${url}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pseudo: `rest${run}_${i}`, password: 'motdepasse123' }),
  });
  return (await res.json()).token;
}

console.log(`Création de ${clients} comptes…`);
const tokens = [];
for (let i = 0; i < clients; i += 20) tokens.push(...(await Promise.all(Array.from({ length: Math.min(20, clients - i) }, (_, j) => register(i + j)))));

let next = 0;
// chaque connexion garde son propre compte (contexte par connexion) : pas de conflit de version entre clients
const withToken = (req) => ({
  ...req,
  setupRequest: (r, context) => {
    context.token ??= tokens[next++ % tokens.length];
    return { ...r, headers: { ...r.headers, authorization: `Bearer ${context.token}`, 'content-type': 'application/json' } };
  },
});

function bench(title, requests) {
  return new Promise((resolve) => {
    const inst = autocannon({
      url,
      connections: clients,
      duration,
      requests: requests.map(withToken),
    }, (err, r) => {
      if (err) throw err;
      const ok = r.non2xx === 0;
      console.log(`\n${title}`);
      console.log(`  requêtes : ${r.requests.total} (${Math.round(r.requests.average)}/s) · erreurs HTTP : ${r.non2xx} · délais dépassés : ${r.timeouts}`);
      console.log(`  latence : p50 ${r.latency.p50} ms · p90 ${r.latency.p90} ms · p97,5 ${r.latency.p97_5} ms · p99 ${r.latency.p99} ms`);
      console.log(`  objectif p95 < 100 ms : ${r.latency.p97_5 < 100 ? 'ATTEINT' : (r.latency.p90 < 100 ? 'p90 < 100 ms, p97,5 au-delà' : 'NON ATTEINT')}${ok ? '' : ' (réponses non 2xx présentes)'}`);
      resolve(r);
    });
    autocannon.track(inst, { renderProgressBar: false, renderResultsTable: false, renderLatencyTable: false });
  });
}

await bench('Lecture de profil — GET /api/me', [{ method: 'GET', path: '/api/me' }]);
await bench('Sauvegarde — retirer puis rééquiper l\'arme (POST, verrouillage optimiste)', [
  { method: 'POST', path: '/api/inventory/unequip', body: JSON.stringify({ cls: 'guerrier', type: 'weapon' }) },
  { method: 'POST', path: '/api/inventory/equip', body: JSON.stringify({ cls: 'guerrier', slotIndex: 1 }) },
]);
process.exit(0);
