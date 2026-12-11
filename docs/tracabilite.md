# Traçabilité exigences → code → vérification

## Exigences fonctionnelles

| ID | Exigence | Code | Vérification |
|---|---|---|---|
| EF-01 | Compte (pseudo unique 3-16, mot de passe ≥ 8), connexion JWT | `services/authService.js`, `services/validation.js`, `http/app.js` | `anticheat.test.js` (règles du pseudo et du mot de passe) ; parcours de bout en bout |
| EF-02 | Supprimer son compte et ses données | `AuthService.deleteAccount`, `MongoRepo.deletePlayer` (transaction) | parcours de bout en bout (suppression puis jeton refusé) |
| EF-03 | 3 classes, 4 sorts à rangs chacune (q, w, e, ultime r) | `data/classes.json`, `src/game/skills.js`, `simulation.js#useSkill` | `progression.test.js`, `skills.test.js`, `anticheat.test.js` (sort de rang 0 non lançable) |
| EF-04 | 4 salles générées depuis une graine + boss à 2 phases | `game/dungeon.js`, `simulation.js#updateBoss` | `dungeon.test.js`, `simulation.test.js` (phase 2, victoire) |
| EF-05 | Ennemis mêlée / distance / soutien | `simulation.js#updateEnemy`, `data/enemies.json` | `simulation.test.js` (parties jouées par des bots) |
| EF-06 | XP jusqu'au niveau 20, statistiques croissantes | `game/stats.js`, `player.js#applyRewards` | `progression.test.js` |
| EF-07 | Butin 4 raretés, inventaire 30, équiper arme et armure | `game/loot.js`, `player.js#equip` | `loot.test.js`, `merchant.test.js` |
| EF-08 | Marchand (achat, vente) | `player.js#buy/sell`, `PlayerService`, `MongoRepo.merchantTransaction` | `merchant.test.js` |
| EF-09 | Groupe + code à 6 caractères | `redis/parties.js` (script Lua d'adhésion) | parcours de bout en bout (code inconnu, groupe complet) |
| EF-10 | Salon : membres, « prêt », lancement par le chef | `sockets/index.js` (`party:*`), `GameManager.launch` | parcours de bout en bout (lancement refusé si quelqu'un n'est pas prêt ou si ce n'est pas le chef) |
| EF-11 | Partie coopérative synchronisée | `GameManager` (20 Hz, adaptateur Redis) | test à 2 instances, test de charge |
| EF-12 | Butin individuel | `simulation.js#roomCleared` (tirage par joueur) | `simulation.test.js` |
| EF-13 | Reconnexion en 60 s, sinon retrait et gains sauvegardés | `simulation.js` (retrait à 60 s), `GameManager.reconnect`, `game:resume` | `simulation.test.js` ; bout en bout (reprise après coupure) |
| EF-14 | Chat 200 caractères, limité | `sockets/index.js` (`chat:send`), `redis/rateLimit.js` | `anticheat.test.js` ; bout en bout (6e message refusé) |
| EF-15 | Échec si tous morts ; écran de résultats | `simulation.js` (fin de partie), `public/js/main.js#renderResults` | `simulation.test.js` |
| EF-16 | Sauvegarde fin de salle et fin de partie | `services/saveService.js`, `GameManager#save` | `save.test.js` |
| EF-17 | Classements général et hebdomadaire, rang, reconstructibles | `redis/leaderboard.js` | `bench-redis.js` ; bout en bout |
| EF-18 | Admin : recherche, suspension, équilibrage rechargé | `http/app.js` (`/api/admin/*`), `services/balanceService.js` | bout en bout |
| EF-19 | Session révocable, jeton refusé en < 1 s | `redis/sessions.js`, `AuthService.authenticate` | bout en bout : socket coupée en 4 ms, jeton refusé en 5 ms |
| EF-20 | Présence et refus de la double connexion | `SessionStore.claimPresence` | bout en bout (2e connexion refusée, 409) |
| EF-21 | Limitation partagée : 5 messages / 10 s, 30 entrées / s | `redis/rateLimit.js` (Lua) | `anticheat.test.js` |
| Ext. | Bestiaire : 5 biomes, 31 monstres à comportements, meutes et réveil, élites à affixes | `data/enemies.json`, `game/dungeon.js#composeRoom`, `simulation.js` (comportements) | `dungeon.test.js` (biomes, composition par rang, élites) |
| Ext. | 11 boss sur 5 raretés, tirage selon le rang du portail | `dungeon.js#pickBoss`, `simulation.js#updateBoss`, `public/js/bestiary.js` | `dungeon.test.js` (distribution des raretés), `simulation.test.js` |
| Ext. | Coffres, mimiques, bénédictions | `simulation.js#updateChests/#openChest`, `rules.json` (`chests`, `blessings`) | `dungeon.test.js` ; parcours navigateur |
| Ext. | Singularité : voies d'évolution, reliques, bonus passifs | `game/mods.js`, `player.js#choosePath`, `POST /api/character/path` | tests de simulation ; parcours navigateur |
| Ext. | Minimap sans dévoiler les portails, caméra, HUD sous la carte | `public/js/game.js#drawMinimap/updateCamera` | parcours navigateur (Playwright) |

## Exigences non fonctionnelles

| ID | Critère | Code / outil | Résultat |
|---|---|---|---|
| ENF-01 | 60 images/s | `public/js/game.js` (requestAnimationFrame, décor pré-rendu) | rendu léger : décor dessiné une fois par salle |
| ENF-02 | Tick 20 Hz, salle de 4 joueurs < 5 ms | `scripts/bench-tick.js` | p99 0,133 ms |
| ENF-03 | RTT < 100 ms, jouable à 150 ms | interpolation à 100 ms côté client ; `loadtest-realtime.js` | p95 3,5 ms en local ; voir `resultats.md` pour le test à 150 ms |
| ENF-04 | 50 groupes de 4 avec bots, CPU < 70 % | `scripts/loadtest-realtime.js` | CPU moyen 44,5 %, max 57 % |
| ENF-05 | REST p95 < 100 ms, 200 clients | `scripts/loadtest-rest.js` | profil p97,5 66 ms ; sauvegarde p97,5 81 ms |
| ENF-06 | 100 k joueurs, 1 M parties, 2 M messages ; < 50 ms ; explain avant/après | `scripts/volumetrie.js` | à exécuter avec MongoDB (voir `resultats.md`) |
| ENF-07 | Marchand atomique, verrouillage optimiste | `MongoRepo.merchantTransaction`, `replacePlayer` | `merchant.test.js`, `save.test.js` |
| ENF-08 | TTL chat 7 j, parties 30 j | `INDEXES` dans `mongoRepo.js` | index TTL |
| ENF-09 | mongodump / mongorestore, durée mesurée | `scripts/backup.sh`, `scripts/restore.sh` | durée affichée + contrôle du nombre de documents |
| ENF-10 | bcrypt, JWT à durée limitée, jeton vérifié à la connexion Socket.IO | `authService.js`, `io.use(...)` | bout en bout |
| ENF-11 | Serveur autoritaire, vitesse vérifiée, fréquence limitée | `simulation.js`, `validateInput`, `rateLimit.js` | `anticheat.test.js` |
| ENF-12 | Toutes les entrées validées | `services/validation.js` (zod, `.strict()`) | `anticheat.test.js` |
| ENF-13 | 30 tests automatisés | `test/*.test.js` | **96 tests**, tous réussis |
| ENF-14 | Journaux structurés, joueurs connectés, durée des ticks | `util/logger.js` (pino JSON), `GET /metrics` | — |
| ENF-15 | README, schémas, résultats chiffrés | `README.md`, `docs/` | — |
| ENF-16 | Session < 1 ms, rang < 2 ms (p95) | `scripts/bench-redis.js` | session 0,053 ms, rang 0,054 ms |
| ENF-17 | Plusieurs instances, parties et chat fonctionnels | `docker-compose.yml` (2 instances + nginx), adaptateur Redis, pub/sub | test à 2 instances : chat B → A, entrées B → hôte A |
| ENF-18 | Classements reconstruits ; panne des bases sans perte de progression | `Leaderboard.rebuild`, file `pending:saves` | `save.test.js` (pannes MongoDB et Redis) |

## Évolutions ajoutées (Dragon&Dongeon)

| Fonction | Code | Test |
|---|---|---|
| Portails E à S, 2-3 sorties par salle, vote, boss en 5ᵉ salle selon le rang | `dungeon.js` (`rollDoors`), `simulation.js` (`#doorOf`, `#enterRoom`) | `gates-classes.test.js` |
| Difficulté du donjon (pondération des rangs) | `rules.json` (`gates.difficulties`), `party:difficulty` | `gates-classes.test.js` |
| Classes Assassin et Nécromancien, titres d'évolution | `classes.json`, `simulation.js` (`stealth`, `flurry`, `drain`, `summon`, `domain`, `#updateAllies`) | `gates-classes.test.js` |
| Évolution des sorts aux niveaux 8 et 15 | `skills.js` (`resolveSkill`, `evolutionTitle`) | `evolution-collision.test.js` |
| Forge, matériaux, rareté mythique | `player.js` (`fuse`), `loot.js` (`rollMaterials`) | `forge.test.js` |
| Collisions fines, traversée des monstres | `physics.js`, `simulation.js` (`#pushEnemies`, `#unstick`) | `evolution-collision.test.js` |
| Boutique et forge en partie, resynchronisation (rejeu compris) | `playerService.js`, `gameManager.syncInventory`, `replay.js` (`sys: 'sync'`) | `merchant.test.js`, `gates-classes.test.js` |
| Exposition publique ngrok | `scripts/start-public.sh`, `scripts/start-public.ps1`, `docker-compose.yml` (profil `public`) | configuration validée (`docker compose config`) |
| Salles à formes aléatoires, décor, étages et escaliers | `dungeon.js` (formes, `roomy`, `decor`, `stairs`), `simulation.js` (phase `stairs`, `floorDescend`) | `grande-aventure.test.js`, `dungeon.test.js` |
| Butin plus rare, 940 objets, 6 emplacements | `items.json`, `rules.loot.itemChance`, `mods.js` (`EQUIP_TYPES`) | `loot.test.js`, `grande-aventure.test.js` |
| Objets d'une autre classe (affinité, trait de domaine, compétence d'arme) | `mods.js`, `skills.js` (`weaponSkill`), `rules.affinity` | `grande-aventure.test.js`, `merchant.test.js` |
| Don unique par joueur (résonance, nouveau tirage) | `dons.js`, `playerService.rerollDon`, `POST /api/character/don/reroll` | `grande-aventure.test.js` |
| Sac de donjon limité, abandon, amélioration | `progression.js` (`backpackCapacity`), `simulation.js` (`packFull`, `drop`), `POST /api/backpack/upgrade` | `grande-aventure.test.js`, `anticheat.test.js` |
| Échange d'objets entre joueurs | `sockets/index.js` (`trade:*`), `playerService.trade`, `repo.replacePlayers` | `grande-aventure.test.js` |
| Classes Élémentaliste et Gardien (provocation) | `classes.json`, `simulation.js` (`chain`, `taunt`) | `grande-aventure.test.js` |
| Intelligence des monstres par niveau | `enemies.json` (`ai`), `simulation.js` (`#enemyIq`, `#pickTarget`, `#tryDodge`) | `grande-aventure.test.js` |
| Progression jusqu'au niveau 100 | `stats.js` (`xpForLevel`), `rules.progression` | `progression.test.js` |
