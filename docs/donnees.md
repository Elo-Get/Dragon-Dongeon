# Schéma de données

## MongoDB

Replica set obligatoire (`rs0`, même à un seul nœud) : les transactions multi-documents en ont besoin (ENF-07).

### `players`, un document par compte

```js
{
  _id: "uuid",                  // chaîne UUID
  pseudo: "Duguesclin",          // 3 à 16 caractères
  pseudoLower: "duguesclin",     // index unique (connexion, recherche admin)
  passwordHash: "$2a$10$…",      // bcrypt
  role: "player" | "admin",
  suspended: false,
  createdAt: Date,
  gold: 100,
  inventory: [ { itemId: "potion-soin", qty: 3 }, … ],   // 30 emplacements max, consommables cumulés par 10
  characters: {                                          // un personnage persistant par classe
    guerrier: { xp: 0, level: 1, equipment: { weapon: "epee-fer", armor: "cotte-mailles" } },
    mage:     { … }, archer: { … }
  },
  bestScore: 0,                  // source de reconstruction du classement général
  gamesPlayed: 0,
  appliedSaves: ["gameId:room2:playerId", …],   // 30 derniers saveId (idempotence)
  version: 12                    // verrouillage optimiste
}
```

Validation `$jsonSchema` à la création de la collection. Toute écriture se fait par `replaceOne({_id, version: v}, {…, version: v + 1})` : si un autre écrivain est passé entre-temps, rien n'est écrit.

### `games`, résumé d'une partie (conservé)

`{ _id, seed, party, startedAt, endedAt, durationSeconds, success, reason, roomsCleared, bossKilled, players: [{ playerId, pseudo, cls, score, kills, xp, gold, loot }] }`

### `gameRecords`, enregistrement de rejeu (TTL 30 jours, ENF-08)

`{ _id: gameId, createdAt, seed, balance, players (état initial), inputs: [[tick, indiceJoueur, intention], …], result }`

### `chat` (TTL 7 jours, ENF-08)

`{ _id, party, playerId, pseudo, text, createdAt }`

### `merchantLogs`, journal des achats et ventes

Il est écrit dans la même transaction que le joueur : `{ playerId, kind: "buy" | "sell", itemId, qty, gold, at }`.

### `settings`

`{ _id: "balance", params: { multiplicateurDegats, …, soinEntreSalles }, updatedAt, updatedBy }`

### Index

| Collection | Index | Requête servie |
|---|---|---|
| players | `{ pseudoLower: 1 }` unique | connexion, unicité du pseudo, recherche admin par préfixe |
| players | `{ bestScore: -1 }` partiel (`bestScore > 0`) | reconstruction et top du classement général |
| games | `{ endedAt: -1 }` | reconstruction du classement hebdomadaire |
| games | `{ "players.playerId": 1, endedAt: -1 }` | historique d'un joueur, suppression de compte |
| gameRecords | `{ createdAt: 1 }` TTL 30 j | purge automatique |
| chat | `{ createdAt: 1 }` TTL 7 j | purge automatique |
| chat | `{ party: 1, createdAt: -1 }` | 50 derniers messages d'un groupe |
| chat | `{ playerId: 1 }` | suppression de compte |
| merchantLogs | `{ playerId: 1, at: -1 }` | historique, suppression de compte |

## Redis (clés techniques)

| Clé | Type | Durée de vie | Usage |
|---|---|---|---|
| `session:{sid}` | chaîne JSON | 24 h | session révocable, vérifiée à chaque requête REST et à la connexion Socket.IO |
| `player:{id}:sessions` | ensemble | 24 h | révoquer toutes les sessions d'un joueur (suspension, suppression) |
| `presence:{id}` | chaîne JSON | 30 s, renouvelée toutes les 10 s | présence en ligne, refus de la double connexion |
| `online` | ZSET (score = expiration) | — | nombre de joueurs connectés (supervision) |
| `party:{code}` / `party:{code}:members` | hash | 10 min, prolongée à chaque activité | code d'invitation à 6 caractères et membres du groupe |
| `player:{id}:party` | chaîne | 10 min | groupe courant du joueur |
| `game:{id}` | chaîne (instance hôte) | 30 s, rafraîchie toutes les 10 s | registre des parties en cours |
| `player:{id}:game` | chaîne JSON | 4 h (sécurité) | partie en cours du joueur |
| `reconnect:{id}` | chaîne JSON | 60 s | fenêtre de reconnexion (EF-13) |
| `rl:chat:{id}` | ZSET (fenêtre glissante) | 10 s | 5 messages par 10 s (script Lua atomique) |
| `rl:input:{id}:{seconde}` | compteur | 1,5 s | 30 entrées par seconde (script Lua atomique) |
| `lb:global` | ZSET | aucune | classement général, reconstructible depuis MongoDB |
| `lb:weekly:{AAAA-Wss}` | ZSET | 12 semaines | classement hebdomadaire (semaine ISO) |
| `lb:names` | hash | — | pseudo des joueurs classés |
| `pending:saves` | liste | — | sauvegardes en attente pendant une panne MongoDB |
| `instance:{id}` | canal pub/sub | — | intentions relayées vers l'instance hôte |
| `balance:updated` | canal pub/sub | — | rechargement immédiat de l'équilibrage |
