# Dragon&Dongeon

Action-RPG 2D rétro en vue de dessus, seul ou à 4, inspiré de *Solo Leveling* : des **portails classés de E à S**, des fenêtres « Système », des **changements de classe** et un nécromancien qui lève une armée d'ombres. Le donjon fait 5 salles : à la fin de chaque salle, 2 ou 3 portails s'ouvrent et le groupe choisit le sien (plus dur = ennemis plus forts et plus nombreux, meilleur butin). La 5ᵉ salle est toujours celle du **Gardien des Braises** (2 phases), d'autant plus puissant et généreux que son portail est haut. La progression est persistante : XP jusqu'au niveau 20, 5 classes évolutives, butin en 5 raretés, forge, marchand, classements.

Côté technique : **serveur autoritaire** Node.js (simulation à 20 Hz), **Socket.IO**, **MongoDB** (persistance, transactions, index TTL), **Redis** (sessions révocables, présence, limitation de débit partagée, groupes, classements, communication entre instances). Le client est en **Canvas 2D**.

![Partie en cours](docs/captures/jeu.png)

Autres captures dans `docs/captures/` : hub, personnage, marchand, salon, résultats (antérieures à la nouvelle direction artistique rétro bleu-violet-rouge).

## Démarrage rapide

### Option 0 : en ligne pour jouer avec des amis (Docker + ngrok)

```bash
./scripts/start-public.sh            # Windows : powershell -ExecutionPolicy Bypass -File scripts\start-public.ps1
```

Le script vérifie Docker, crée `.env` au besoin, **génère un secret JWT et un mot de passe administrateur** (jamais les valeurs par défaut sur un serveur exposé), demande une seule fois votre [jeton ngrok gratuit](https://dashboard.ngrok.com/get-started/your-authtoken), démarre toute la pile (`docker compose --profile public up -d --build`), attend que le serveur réponde puis **affiche le lien public HTTPS** (copié dans le presse-papiers et écrit dans `public-url.txt`). Envoyez ce lien à vos amis : ils créent un compte et rejoignent votre groupe avec son code. Au premier accès, ngrok affiche une page d'avertissement : cliquer sur « Visit Site ».

- Arrêter : `./scripts/start-public.sh --stop` (ou `npm run public:stop`).
- Sans le script : renseignez `NGROK_AUTHTOKEN` dans `.env`, puis `docker compose --profile public up -d --build` ; le lien s'affiche dans `docker compose logs public-url`.
- Lien fixe : réservez un domaine statique gratuit sur ngrok et mettez-le dans `NGROK_DOMAIN`.
- Serveur permanent (démarrage au boot de la VM, mise à jour automatique à chaque merge sur `main` avec page de maintenance) : voir [deploy/vm/README.md](deploy/vm/README.md).

### Option 1 : architecture complète (Docker)

```bash
docker compose up --build
```

Ouvrir **http://localhost:8080**. Cela démarre nginx, 2 instances Node, MongoDB en replica set et Redis. Un compte administrateur `admin` / `admin12345` est créé (variables `ADMIN_PSEUDO` / `ADMIN_PASSWORD`).

Pour jouer à plusieurs sur la même machine, ouvrez une deuxième fenêtre **en navigation privée** (la session est gardée par onglet) et rejoignez le groupe avec son code.

### Option 2 : démo sans MongoDB

Il faut Node ≥ 20 et un Redis local (`docker run -p 6379:6379 redis:7`).

```bash
npm install
npm run dev          # STORAGE=memory : données perdues à l'arrêt
```

Ouvrir http://localhost:3000. Ajoutez `ADMIN_PSEUDO=admin ADMIN_PASSWORD=admin12345` devant la commande pour avoir un compte administrateur.

### Option 3 : local avec MongoDB

```bash
cp .env.example .env        # renseigner JWT_SECRET, MONGO_URL, REDIS_URL
npm install
node --env-file=.env src/server.js
```

MongoDB doit être lancé en replica set (`mongod --replSet rs0`, puis `rs.initiate()`), car les transactions du marchand en ont besoin.

## Contrôles

Toutes les touches se modifient dans l'onglet **Options** du hub, ou en partie avec **Échap** (2 raccourcis par action, clavier ou souris, enregistrés dans le navigateur). Par défaut :

| Action | Touche |
|---|---|
| Se déplacer | Z Q S D (W A S D en QWERTY) ou flèches |
| Attaque de base | clic gauche ou espace (visée à la souris) |
| Sorts 1 à 4 (le 4 est l'ultime) | 1 2 3 4, ou A E R F (Q E R F en QWERTY) |
| Améliorer un sort | Ctrl maintenu + touche du sort, ou bouton « + » du sort |
| Potion de soin / Élixir de force | 5 / 6, ou C / V |
| Équipement (sac, équiper pour la salle suivante) | I |
| Tableau des scores (chasseurs, niveaux, éliminations, chemin de portails) | Tab maintenu |
| Chat de groupe (désactivé en partie par défaut) | Entrée |
| Menu (touches, chat, quitter) | Échap (non modifiable) |

En partie, la **barre du haut reste accessible** : Marchand, Forge, Personnage, Classements… s'ouvrent par-dessus le jeu, qui continue (le bouton « Retour au jeu » ou Échap referme). Achats, ventes et fusions sont aussitôt synchronisés avec la partie (nouvelles potions utilisables, sac d'équipement à jour). Le chat en partie s'active dans le menu Échap ou l'onglet *Options*.

## Déroulement d'une partie : portails et difficulté

- Avant de lancer, le chef de groupe choisit la **difficulté** dans le salon : *Facile*, *Normal*, *Difficile* ou *Cauchemar*. Elle change la probabilité de chaque rang de portail (Facile : surtout E et D ; Cauchemar : surtout A et S).
- À la fin de chaque salle, **2 ou 3 portails** s'ouvrent sur le mur de droite, triés du plus facile (en haut) au plus dur. Pour choisir, on se place devant : si tout le groupe est devant le même portail, on le franchit ; sinon, au bout de 30 s, le portail le plus choisi l'emporte (à égalité, le plus facile).
- Rang du portail → multiplicateurs (dans `data/rules.json`, clé `gates`) : E ×0,8 puissance, ×0,75 ennemis, ×0,7 butin … S ×2,15 puissance, ×1,6 ennemis, ×3,2 butin. Plus le rang est haut, plus l'XP, l'or, la rareté du butin et les matériaux augmentent.
- La **5ᵉ salle est toujours le Gardien** : son rang est celui du portail choisi dans la 4ᵉ salle.

## Classes, sorts et progression

- **5 classes** : le guerrier frappe le plus fort et encaisse le mieux (PV, attaque et défense les plus élevés), mais doit aller au contact ; l'archer tient la distance et se replie ; le mage contrôle les groupes (zones, ralentissement) mais reste fragile ; l'**assassin** fait de gros dégâts en rafale, devient furtif (les ennemis le perdent de vue) et se soigne en frappant ; le **nécromancien** invoque des soldats et des chevaliers de l'ombre qui combattent pour lui et draine la vie de ses ennemis.
- **Changement de classe** aux niveaux 8 (Éveil) et 15 (Ascension) : la classe prend un nouveau titre (ex. Nécromancien → Seigneur des ombres → Monarque des ombres), gagne +6 % puis +12 % de PV et d'attaque de base, et **chaque sort devient une version supérieure** (nouveau nom, plus de projectiles, zones plus larges, plus de puissance, recharge réduite). Fenêtre « Système » et effet d'évolution en partie, aura bleue puis violette autour du héros.
- **4 sorts par classe** (Q, W, E et l'ultime R), chacun avec des rangs, comme dans un MOBA : **1 point de compétence par niveau** (XP des monstres tués et des salles terminées). Un sort de base monte au plus jusqu'au rang (niveau ÷ 2, arrondi supérieur), 5 rangs au maximum ; l'ultime se débloque aux niveaux 6, 11 et 16 (3 rangs). Chaque rang augmente la puissance et réduit le temps de recharge. Les points se dépensent dans l'onglet *Personnage* ou en partie, et sont sauvegardés.

| Classe | Q | W | E | R (ultime) |
|---|---|---|---|---|
| Guerrier | Coup puissant (arc large) | Cri de guerre (réduction de dégâts du groupe) | Charge (dash, étourdit) | Tourbillon (frappe tout autour) |
| Mage | Boule de feu (explosion) | Bouclier arcanique | Nova de givre (ralentit) | Météore (zone, après 1 s) |
| Archer | Tir précis (perforant) | Pluie de flèches | Roulade (repli + cadence de tir) | Volée (éventail de flèches) |
| Assassin | Lacération (entaille) | Furtivité (invisible, embuscade ×1,5 à ×2,5) | Pas de l'ombre (traverse et lacère) | Exécution (frappe jusqu'à 4 à 8 ennemis, +50 % sous 35 % PV) |
| Nécromancien | Trait d'âme (perforant) | Lève-toi ! (2 à 6 soldats de l'ombre) | Drain d'âme (vol de vie en zone) | Domaine du Monarque (terreur + chevaliers de l'ombre) |

Évolutions (niveau 8 → 15), par exemple : Boule de feu → Boule infernale → Pluie de comètes (3 boules) ; Lève-toi ! → Légion des ombres → Armée des ombres ; Exécution → Danse des lames → Ballet funeste. Le détail de chaque palier est visible dans l'onglet *Personnage*.

- **Équilibrage** (bots seuls, 20 parties par cas, difficulté Normale, chemin le plus facile) : au niveau 10, guerrier 17/20, mage 19/20, archer 19/20, assassin 14/20, nécromancien 11/20 ; au niveau 16, toutes les classes 20/20. Le guerrier garde les PV, l'attaque et la défense les plus élevés ; les bots n'exploitent pas la furtivité ni le placement des ombres, un joueur humain tire bien plus de l'assassin et du nécromancien.
- **Skins animés** : 3 apparences par classe (la 2ᵉ au niveau 5, la 3ᵉ au niveau 10), choisies dans l'onglet *Personnage*. Héros, monstres et Gardien sont dessinés et animés en Canvas (marche, attaque, flash de dégâts), sans fichier image.
- **Objets et forge** : 54 objets, chacun avec son **icône en pixel art** (épées, dagues, bâtons, grimoires, faux, arcs, armures, robes…), en 5 raretés : commun, rare, épique, légendaire et **mythique** (0,5 % en salle, 3 % sur le Gardien, davantage derrière les portails de haut rang). L'onglet **Forge** fusionne **3 objets identiques** (même classe, type et rareté) en 1 objet de la rareté supérieure, contre de l'or et des matériaux : *Éclats de braise* (1 à 2 par salle) et *Cœur du Gardien* (50 % sur le boss, requis pour forger un mythique). Les épiques et au-delà ne s'achètent pas.
- **Collisions fines** : rayon des héros 0,3 case ; on **traverse les monstres en les poussant** (comme dans un MOBA), sans jamais être bloqué ; le Gardien, trop lourd, se laisse traverser. Glissement sur les angles des blocs, rayon propre à chaque projectile, et un filet de sécurité replace toute entité qui finirait dans un mur (vérifié sur des parties complètes de bots).
- **Butin équipable en partie** : l'équipement gagné rejoint le sac. Ouvrez l'équipement (I), choisissez une pièce : elle est portée **dès le début de la salle suivante**, puis sauvegardée sur le personnage (l'ancienne retourne dans l'inventaire). Les consommables gagnés sont aussi utilisables aux salles suivantes.

## Commandes

| Commande | Rôle |
|---|---|
| `./scripts/start-public.sh` (ou `npm run public`) | démarre la pile Docker et affiche le lien public ngrok à partager |
| `npm test` | 85 tests automatisés (sans base de données) |
| `npm run bench:tick` | durée d'un tick de simulation, salle de 4 joueurs (ENF-02) |
| `node scripts/bench-redis.js` | lecture de session et rang sur 100 000 joueurs (ENF-16) |
| `npm run load:realtime -- --url http://localhost:8080 --groups 50 --duration 120` | 200 bots qui jouent, latence et CPU (ENF-03/04) ; `--latency 150` simule la latence |
| `npm run load:rest -- --url http://localhost:8080 --clients 200` | p95 de l'API REST (ENF-05) |
| `npm run volumetrie` | 100 k joueurs, 1 M parties, 2 M messages, explain avant/après index (ENF-06) |
| `scripts/backup.sh` / `scripts/restore.sh` | mongodump / mongorestore chronométrés (ENF-09) |
| `npm run replay -- <gameId>` | rejoue une partie enregistrée et vérifie son résultat (UC-14) |
| `npm run rebuild:leaderboards` | reconstruit les classements Redis depuis MongoDB (ENF-18) |
| `npm run create-admin -- <pseudo> <motdepasse>` | crée ou promeut un administrateur |

Supervision : `GET /health` (état MongoDB / Redis) et `GET /metrics` (joueurs connectés, CPU, durée des ticks p95/max, entrées rejetées ou limitées, sauvegardes en attente). Les journaux sont en JSON (pino).

## Documentation

- [Architecture](docs/architecture.md) : schémas, routage entre instances, résilience
- [Schéma de données](docs/donnees.md) : collections MongoDB, index, clés Redis et durées de vie
- [Décisions d'interprétation](docs/decisions.md) : points des règles laissés ouverts, et corrections suggérées pour le cahier des exigences
- [Traçabilité](docs/tracabilite.md) : chaque EF / ENF → code → test ou mesure
- [Résultats chiffrés](docs/resultats.md) : tests, tick, Redis, charge temps réel et REST, multi-instances, révocation

## Modifier les règles sans toucher au code

- `data/classes.json`, `data/enemies.json`, `data/items.json`, `data/rules.json` : statistiques, compétences, ennemis, composition des salles, boss, catalogue de 54 objets, portails et difficultés (`gates`), invocations (`summons`), forge (`crafting`), XP, butin, économie, coopération, score. Ces fichiers sont validés au démarrage de chaque instance.
- Paramètres d'équilibrage (`multiplicateurDegats`, `multiplicateurXP`, `multiplicateurButinRare`, `multiplicateurPVEnnemis`, `pvEnnemisParJoueurSupp`, `soinEntreSalles`) : se règlent dans l'onglet *Administration*. Ils sont stockés en base et rechargés par toutes les instances (immédiatement, et au plus tard sous 60 s).

## API (résumé)

REST, avec le jeton `Authorization: Bearer <jeton>` :
`POST /api/auth/register|login|logout`, `GET|DELETE /api/me`, `POST /api/inventory/equip|unequip|discard`, `POST /api/character/skill|skills/reset|skin`, `GET /api/merchant`, `POST /api/merchant/buy|sell` (aussi en partie), `POST /api/craft/fuse` (aussi en partie), `GET /api/leaderboard/global|weekly`, `GET /api/games/:id`, `GET /api/admin/players?q=`, `POST /api/admin/players/:id/suspend`, `GET|PUT /api/admin/balance`, `POST /api/admin/leaderboards/rebuild`, `GET /api/data`.

Socket.IO (jeton dans `auth.token`) :
- Client → serveur : `party:create|join|leave|class|ready|difficulty|launch`, `chat:send`, `game:input` (déplacement, visée, attaque, `skill` 1-4, `upgrade` q/w/e/r, `equip`, `use`), `game:leave`, `net:ping`.
- Serveur → client : `party:update`, `chat:message`, `game:start|room|state|event|end|resume|removed`.
