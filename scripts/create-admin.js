// Crée un compte administrateur (ou promeut un compte existant).
// Usage : MONGO_URL=... node scripts/create-admin.js <pseudo> <motdepasse>
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { MongoRepo } from '../src/repo/mongoRepo.js';
import { newPlayerDoc } from '../src/game/player.js';
import { getGameData } from '../src/game/gameData.js';

const [pseudo, password] = process.argv.slice(2);
if (!pseudo || !password || password.length < 8) {
  console.error('Usage : node scripts/create-admin.js <pseudo> <motdepasse de 8 caractères minimum>');
  process.exit(1);
}
const repo = new MongoRepo(process.env.MONGO_URL ?? 'mongodb://localhost:27017/?replicaSet=rs0', process.env.MONGO_DB ?? 'embers');
await repo.init();
const existing = await repo.getPlayerByPseudo(pseudo);
if (existing) {
  await repo.replacePlayer({ ...existing, role: 'admin' }, existing.version);
  console.log(`${pseudo} est maintenant administrateur.`);
} else {
  const doc = newPlayerDoc({ id: randomUUID(), pseudo, passwordHash: await bcrypt.hash(password, 10), role: 'admin' }, getGameData());
  await repo.createPlayer(doc);
  console.log(`Compte administrateur ${pseudo} créé.`);
}
await repo.close();
