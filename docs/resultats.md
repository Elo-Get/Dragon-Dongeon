# Résultats chiffrés

Mesures réalisées le 11/12/2026 sur une machine virtuelle à 2 cœurs. Bots et serveur tournent **sur la même machine**, donc le CPU mesuré est pessimiste. Les mesures utilisent une instance Node, Redis 7 en local et le stockage en mémoire (`STORAGE=memory`). Les commandes indiquées permettent de refaire chaque mesure sur l'architecture complète (`docker compose up`).

## Tests automatisés (ENF-13)

`npm test` : **106 tests, 106 réussis** (mesure du 12/12/2026, branche `feature/grande-aventure`). En plus des domaines ci-dessous, `grande-aventure.test.js` (10 tests) couvre les 6 emplacements, l'affinité, la compétence d'arme, les dons, le sac de donjon, les formes de salle, les étages, l'échange, la provocation et l'IA des monstres.

| Fichier | Tests | Couvre |
|---|---|---|
| `progression.test.js` | 6 | table d'XP, niveaux, statistiques (tableau 2.1), gains idempotents, score |
| `combat.test.js` | 5 | formule de dégâts, défense, minimum 1, multiplicateurs, facteurs de salle et de groupe |
| `loot.test.js` | 7 | distributions de rareté (salle, boss), types, garantie du boss, classe, multiplicateur, cumul et inventaire plein |
| `dungeon.test.js` | 5 | même graine = même donjon, tailles, 3 à 8 obstacles, connexité, composition |
| `merchant.test.js` | 7 | stock, achat, refus, vente à 40 %, équipement, conflit de version (aucune écriture), refus en partie |
| `anticheat.test.js` | 10 | validation stricte, vitesse, joueur hors combat, compétence verrouillée, limitations 30/s et 5/10 s, chat, compte |
| `simulation.test.js` | 10 | fin de salle, porte, soins et réanimation, échec, PV des ennemis, boss phase 2, victoire, déconnexion, partie complète, rejeu et détection de falsification |
| `save.test.js` | 4 | sauvegarde, conflit puis nouvelle tentative, panne MongoDB, panne MongoDB + Redis |

## Simulation serveur (ENF-02) : `npm run bench:tick`

20 parties complètes de 4 bots (99 179 ticks mesurés, 14 victoires : à 4 joueurs le donjon compte désormais 6 salles renforcées avant le boss), avec les grandes salles (jusqu'à 42 × 28), les meutes, les élites et les boss à attaques multiples :

| moyenne | p50 | p95 | p99 | max |
|---|---|---|---|---|
| 0,062 ms | 0,059 ms | 0,097 ms | 0,133 ms | 5,6 ms (pic isolé, ramasse-miettes) |

Mesure du 12/12/2026 (`feature/grande-aventure` : 9 salles à 4 joueurs, étages, formes, IA des monstres) : 20 parties, 103 189 ticks, 10 victoires.

| moyenne | p50 | p95 | p99 | max |
|---|---|---|---|---|
| 0,071 ms | 0,070 ms | 0,107 ms | 0,155 ms | 8,2 ms (pic isolé) |

La génération d'une salle (forme, décor, étage) prend environ 2,5 ms. Elle n'a lieu qu'au changement de salle ou d'étage, pas à chaque tick.

### Équilibrage et durée de jeu (`feature/grande-aventure`)

Bots seuls, niveau 10, difficulté Normale, 12 parties par classe : guerrier 7, mage 8, archer 8, assassin 7, nécromancien 8, élémentaliste 7, gardien 10. À 4 joueurs de niveau 10 : 7 victoires sur 10.

Durée estimée pour atteindre un niveau, d'après l'XP gagnée par les bots, en supposant un joueur 2,5 fois plus lent :

| Niveau | 21 | 41 | 61 | 81 | 100 |
|---|---|---|---|---|---|
| Temps de jeu | ≈ 2 h | ≈ 8 h | ≈ 16 h | ≈ 65 h | ≈ 270 h |

Objectif < 5 ms : **atteint**. À 20 Hz, le budget de 50 ms par tick laisse en théorie environ 800 salles de 4 joueurs par cœur. Le maximum isolé (5,6 ms) est un passage du ramasse-miettes : il reste loin du budget de 50 ms d'un tick.

## Accès clé/valeur (ENF-16) : `node scripts/bench-redis.js`

Classement de 100 000 joueurs, 5 000 mesures, aller-retour client compris :

| Opération | p50 | p95 | p99 | Objectif |
|---|---|---|---|---|
| Lecture de session (GET) | 0,039 ms | 0,053 ms | 0,094 ms | < 1 ms : **atteint** |
| Rang d'un joueur (ZREVRANK + ZSCORE) | 0,043 ms | 0,054 ms | 0,079 ms | < 2 ms : **atteint** |
| Top 10 (ZREVRANGE) | 0,044 ms | 0,060 ms | 0,112 ms | — |

## Temps réel (ENF-03, ENF-04) : `npm run load:realtime -- --groups 50 --duration 90`

50 groupes de 4 bots, soit **200 connexions** WebSocket. Chaque bot envoie jusqu'à 20 intentions par seconde et joue vraiment (déplacement, visée, compétences, potions).

| Indicateur | Valeur |
|---|---|
| Parties lancées / terminées en 90 s | 88 / 40 (les autres sont coupées par la fin du test) |
| Latence aller-retour Socket.IO | p50 1,0 ms · **p95 3,5 ms** · p99 25,8 ms |
| CPU du serveur | **moyenne 44,5 %**, max 57,4 % (objectif < 70 % : atteint) |
| Durée d'un tick sous charge | p95 0,089 ms · max 0,77 ms |
| Entrées acceptées / limitées / rejetées | 342 927 / 0 / 0 |

Avec 150 ms de latence simulée (`--latency 150`, 5 groupes, 100 s) : RTT mesuré p95 151,9 ms, et les parties vont à leur terme (5 terminées sur 10 lancées dans la fenêtre). Le client interpole l'affichage avec 100 ms de retard, ce qui garde des déplacements fluides. Pour un test manuel : profil de limitation réseau personnalisé de 150 ms dans les outils de développement de Chrome, ou `tc qdisc add dev lo root netem delay 75ms` sous Linux.

## API REST (ENF-05) : `npm run load:rest -- --clients 200 --duration 15`

200 connexions simultanées, un compte par connexion :

| Scénario | Débit | p50 | p90 | p97,5 | p99 | Objectif p95 < 100 ms |
|---|---|---|---|---|---|---|
| Lecture de profil `GET /api/me` (session Redis + lecture du joueur + historique) | 5 342 req/s | 35 ms | 44 ms | 66 ms | 87 ms | **atteint** |
| Sauvegarde : retirer / rééquiper l'arme (lecture + écriture versionnée) | 4 020 req/s | 46 ms | 54 ms | 81 ms | 93 ms | **atteint** |

Les 228 réponses 4xx sur 60 293 écritures viennent d'autocannon. Quand il relance sa séquence en cours de route, il tente de « retirer » une arme déjà retirée. Aucune erreur serveur n'est apparue dans les journaux.

## Multi-instances (ENF-17)

Deux instances dans le même processus de test, avec un Redis et un dépôt communs. Un groupe de 4 joueurs est réparti sur A et B (A, B, B, A) :

- un message de chat envoyé sur B est reçu sur A ;
- la partie est hébergée sur A, et les entrées des joueurs connectés à B sont relayées par pub/sub (leurs personnages bougent) ;
- l'état est diffusé aux 4 joueurs ; la partie va à son terme (75 s, scores 302 / 422 / 282 / 352) et B reçoit la fin de partie.

Avec Docker : `docker compose up --build` démarre 2 instances derrière nginx (port 8080).

## Sécurité et sessions (EF-19, EF-20)

| Contrôle | Mesure |
|---|---|
| Suspension par l'admin → socket du joueur coupée | 3,7 ms |
| Suspension → requête REST refusée (`SESSION_REVOKED`) | 5,4 ms (objectif < 1 s) |
| Deuxième connexion du même compte | refusée (409 `ALREADY_CONNECTED`) |
| Entrées falsifiées (`move` de norme 5, champ inconnu) | rejetées et journalisées |

## Volumétrie (ENF-06) et sauvegarde (ENF-09)

Ces deux mesures demandent MongoDB, qui n'était pas disponible dans l'environnement de développement. Les scripts sont prêts :

```bash
docker compose up -d mongo
MONGO_URL="mongodb://localhost:27017/?replicaSet=rs0&directConnection=true" npm run volumetrie
docker compose exec mongo bash /scripts/backup.sh embers /backups
docker compose exec -e BACKUP_DIR=/backups mongo bash /scripts/restore.sh
```

`npm run volumetrie` génère 100 000 joueurs, 1 000 000 de parties et 2 000 000 de messages (environ 2 Go) sans index. Il exécute 7 requêtes critiques avec `explain('executionStats')`, crée les index, les ré-exécute, puis écrit le tableau avant/après dans `docs/resultats-volumetrie.md`.
