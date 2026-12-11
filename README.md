# Dragon&Dongeon

Action-RPG 2D rétro en vue de dessus, seul ou à 4, inspiré de *Solo Leveling* : des **portails classés de E à S**, des fenêtres « Système », des **changements de classe** et un nécromancien qui lève une armée d'ombres. Le donjon fait 3 salles en solo (pour farmer) et jusqu'à 6 à quatre, puis le boss : à la fin de chaque salle, 2 ou 3 portails s'ouvrent et le groupe choisit le sien (plus dur = ennemis plus forts et plus nombreux, meilleur butin). Les salles sont grandes et de taille variable, réparties en 7 biomes, peuplées de 42 espèces de monstres, d'élites et de coffres (parfois des mimiques) ; parfois un portail **mystère** violet mène à un événement au butin unique. La dernière salle est toujours celle d'un **boss**, parmi 17, du commun au légendaire quasi introuvable, d'autant plus puissant et généreux que son portail est haut. Chaque joueur forge sa singularité : voies d'évolution, reliques, objets à effets et bénédictions. La progression est pensée sur le long terme, comme un MMO : niveau 60, **50 paliers** de donjon, **maîtrise** après le niveau 20, **enchantement +1 à +15**, **objets uniques** (un exemplaire par compte), 5 classes évolutives, 191 objets en 6 raretés, forge, marchand, classements. Jouable au clavier, à la souris et **à la manette**.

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
| Compétence d'arme (objet d'une autre classe) | T ou 7 (manette : clic du stick gauche) |
| Améliorer un sort | Ctrl maintenu + touche du sort, ou bouton « + » du sort |
| Potion de soin / Élixir de force | 5 / 6, ou C / V |
| Équipement, relique, bonus passifs et voies (équiper pour la salle suivante) | I |
| Tableau des scores (chasseurs, niveaux, éliminations, chemin de portails) | Tab maintenu |
| Chat de groupe (désactivé en partie par défaut) | Entrée |
| Afficher / masquer la minimap | N |
| Menu (touches, chat, quitter) | Échap (non modifiable) |

**À la manette** (mapping standard Xbox / PlayStation, détectée automatiquement) : stick gauche = déplacement ; stick droit = viser et attaquer (sinon visée automatique sur l'ennemi le plus proche) ; RT/RB = attaque ; A B X Y = sorts 1 à 4 ; LB maintenu + sort = améliorer ; croix haut/bas = potion/élixir, gauche = équipement, droite = minimap ; Start = menu ; Select maintenu = scores. Une action pressée juste avant la fin d'une recharge est mémorisée et part dès que possible.

La **barre du haut** (Marchand, Forge, Personnage, Classements…) est disponible dans le hub et **dans le salon d'avant-partie** : on peut acheter, forger ou changer d'équipement, puis revenir au salon par l'onglet « ⚑ Salon ». Elle est **masquée pendant la partie**, qui occupe tout l'écran : la carte suit le héros (caméra), la barre des sorts et des PV est placée **sous** la carte et n'en cache plus le bas. En haut à droite, une **minimap** montre les zones explorées par le groupe (brouillard de guerre), les coffres repérés, les monstres à portée de vue et les portails — sans leur rang, pour ne rien dévoiler — ainsi que le chemin parcouru (les salles à venir restent « ? », celle du boss est « ☠ »). La minimap et la liste du groupe s'estompent quand le héros passe derrière ; l'équipement en jeu (I) s'ouvre en tiroir sur le côté et les messages restent dans le coin bas-gauche, pour ne jamais masquer le combat. Le chat en partie s'active dans le menu Échap ou l'onglet *Options*.

## Déroulement d'une partie : portails et difficulté

- Avant de lancer, le chef de groupe choisit la **difficulté** dans le salon : *Facile*, *Normal*, *Difficile* ou *Cauchemar*. Elle change la probabilité de chaque rang de portail (Facile : surtout E et D ; Cauchemar : surtout A et S).
- À la fin de chaque salle, **2 ou 3 portails** s'ouvrent sur le mur de droite, triés du plus facile (en haut) au plus dur. Pour choisir, on se place devant : si tout le groupe est devant le même portail, on le franchit ; sinon, au bout de 30 s, le portail le plus choisi l'emporte (à égalité, le plus facile).
- Rang du portail → multiplicateurs (dans `data/rules.json`, clé `gates`) : E ×0,8 puissance, ×0,75 ennemis, ×0,7 butin … S ×2,15 puissance, ×1,6 ennemis, ×3,2 butin. Plus le rang est haut, plus l'XP, l'or, la rareté du butin et les matériaux augmentent.
- Pour franchir un portail, il faut **rester 1 s devant** (un anneau se remplit autour du héros) : on ne vote plus par accident en finissant un combat près d'un mur.
- **Solo ou groupe** : seul, le donjon compte **6 salles**, boss compris (idéal pour farmer) ; à 2, 3 ou 4 joueurs, **7, 8 ou 9 salles**, avec plus de monstres, plus d'élites, des boss rares plus fréquents et un meilleur butin (`rules.dungeon.roomsByParty`, `rules.party`).
- La **dernière salle est toujours celle d'un boss**, tiré selon le rang du dernier portail (voir *Bestiaire*).
- **Paliers (1 à 50)** : battre le boss d'un palier débloque le suivant. Chaque palier renforce les monstres (+30 % PV, +16 % attaque par palier) et augmente XP, or et butin. Le chef choisit le palier dans le salon, au maximum le plus bas débloqué par les membres. Un niveau conseillé est affiché.
- **Donjons mystère** : environ 1 fois sur 8, une salle terminée ouvre un portail violet « ? » en bas. Il mène à un événement : **Gobelin du trésor** (il fuit avec son sac et disparaît au bout de 28 s), **Arène du Système** (3 vagues) ou **Sanctuaire scellé** (des élites gardent un coffre verrouillé). Chacun se termine par un **coffre mystère**, qui a une forte chance de contenir un objet unique.

## Bestiaire, coffres et boss

- **5 biomes** (Cavernes de cendre, Crypte oubliée, Marais putride, Forteresse orque, Abysse du néant), chacun avec ses couleurs et ses monstres ; les biomes profonds n'apparaissent que derrière des portails de rang suffisant (Marais dès D, Forteresse dès C, Abysse dès A).
- **57 types de monstres** (10 biomes) avec des comportements différents : mêlée, tireurs, soigneurs, *chargeurs* (élan annoncé au sol puis ruée), *kamikazes* (mèche puis explosion), *lanceurs de sorts* (zone au sol à esquiver), *invocateurs*, monstres qui *se téléportent*, ralentissements, régénération… Plus le portail est haut, plus la salle est grande, peuplée et composée de monstres lourds.
- Les monstres vivent en **meutes** et dorment (« z ») tant qu'ils n'ont pas vu le groupe ; en alerter un réveille toute sa meute.
- **Élites** (5 % en D → 25 % en S) : plus gros, plus de PV, un **affixe** (Enragé, Blindé, Vampirique, Explosif, Glacial) et 40 % de chances de lâcher un coffre.
- **Coffres** posés dans les salles (0 à 2 selon le rang) : bois, argent, or, **coffre du Système** (bénédiction pour toute la partie : vol de vie, critique, vitesse…) et **coffre d'éclat**. On les ouvre en marchant dessus ; chaque joueur reçoit son propre butin. Attention : à partir du rang D, certains sont des **mimiques** (4 % → 18 %) qui gardent un trésor.
- **25 boss** sur 5 raretés, chacun avec ses attaques, une phase 2 et souvent un **objet unique** à faire tomber (6 nouveaux : Grizzlik le Roi gobelin, Sylvaroth l'Ent millénaire, l'Hydre putride, Ysolde Reine de l'Hiver, Vhaal Seigneur de la Fosse, et la calamité **Juge du Système**). Les 11 premiers :

| Rareté | Boss |
|---|---|
| Commun | Gardien des Braises, Reine Tisseuse, Kargal le Brise-Os |
| Rare | Grand Mimique, Chevalier Écarlate, Liche du Givre éternel |
| Épique | L'Œil de l'Abîme, Cerbère |
| Mythique | Le Colosse Souriant, Ignivore |
| **Légendaire (« CALAMITÉ »)** | **Le Monarque Déchu** |

  La rareté dépend du rang du portail : derrière un portail E, un boss mythique sort environ 1 fois sur 560 ; derrière un portail S, un mythique sur 8 et le Monarque Déchu environ 1 fois sur 80 (jamais avant le rang C). Plus la rareté est haute, plus le butin est riche (reliques garanties à partir d'épique). Charge, salves, anneaux et spirales de projectiles, novas, pluies de météores, téléportations, invocations : chaque attaque est annoncée au sol.

## Classes, sorts et progression

- **7 classes** (voir aussi l'Élémentaliste et le Gardien plus bas) : le guerrier frappe le plus fort et encaisse le mieux (PV, attaque et défense les plus élevés), mais doit aller au contact ; l'archer tient la distance et se replie ; le mage contrôle les groupes (zones, ralentissement) mais reste fragile ; l'**assassin** fait de gros dégâts en rafale, devient furtif (les ennemis le perdent de vue) et se soigne en frappant ; le **nécromancien** invoque des soldats et des chevaliers de l'ombre qui combattent pour lui et draine la vie de ses ennemis.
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

- **Vitesse de déplacement par classe** : assassin 4,75 cases/s, archer 4,15, guerrier 4,0, mage 3,55, nécromancien 3,45. Les lanceurs de sorts sont plus lents ; l'assassin est le plus mobile.
- **Singularité : voies d'évolution**. À l'Éveil (niveau 8) puis à l'Ascension (niveau 15), chaque joueur choisit **une voie sur deux** qui oriente durablement son héros (bonus passifs : critique, vol de vie, brûlure, exécution, épines, esquive, dégâts aux boss, réduction de recharge, puissance des invocations…). Exemples : guerrier *Berserker* ou *Paladin* puis *Briseur de rois* ou *Rempart vivant* ; nécromancien *Légion* ou *Faucheur d'âmes* puis *Monarque* ou *Fléau*. Le choix se fait en partie (fenêtre « Système » au changement de classe, ou bouton ★) ou dans l'onglet *Personnage* ; on peut changer de voie dans le hub contre 300 or.
- Les bonus passifs viennent aussi des **objets légendaires et mythiques** et des **reliques** (3ᵉ emplacement d'équipement, 17 reliques toutes classes, de commune à mythique), plus les **bénédictions** des coffres du Système (12, valables jusqu'à la fin du donjon). Deux héros de même classe et de même niveau peuvent donc avoir des forces très différentes.
- **Équilibrage** (bots seuls, 16 parties par cas, difficulté Normale, chemin le plus facile) : au niveau 10, guerrier 14/16, mage 12/16, archer 16/16, assassin 13/16, nécromancien 13/16. Le guerrier garde les PV, l'attaque et la défense les plus élevés ; les bots n'exploitent ni la furtivité ni les voies d'évolution.
- **Progression long terme** :
  - **Niveau 100** : la courbe d'XP est inchangée jusqu'au niveau 20, puis s'allonge fortement (niveau 60 ≈ 1 million d'XP, niveau 99 ≈ 1,15 million pour un seul niveau).
  - **Maîtrise** : à partir du niveau 20, 1 point par niveau dans 12 talents passifs (Force brute, Vitalité, Précision, Tueur de boss, Fortune…). Réinitialisation : 500 or.
  - **Enchantement +1 à +15** de l'arme, de l'armure et de la relique (onglet *Personnage*). Les chances baissent avec le niveau, et chaque échec ajoute +5 % de chance à la tentative suivante. Il coûte de l'or et des éclats de braise ; une **pierre d'éveil** est requise à partir de +6 (elle tombe à partir du palier 2), et un **éclat unique** à partir de +11. Des bonus spéciaux s'ajoutent à +5, +10 et +15. L'enchantement appartient à l'emplacement : on le garde en changeant d'objet.
  - **Bandes d'objets** : une gamme « de l'Éveil » (niveau 25) et une « des Abysses » (niveau 45). Le butin s'adapte au niveau du héros, et un objet ne peut pas être équipé sous son niveau requis.
  - **18 objets uniques** (armes, armures, reliques) aux effets combinés. Un seul exemplaire par compte : un doublon devient un éclat unique. Ils tombent des boss et des coffres mystère. On ne peut ni les acheter ni les fusionner.
- **Skins animés** : 3 apparences par classe (la 2ᵉ au niveau 5, la 3ᵉ au niveau 10), choisies dans l'onglet *Personnage*. Héros, monstres (14 familles de silhouettes, palettes par espèce, élites agrandies et auréolées) et boss sont dessinés et animés en Canvas (marche, attaque, flash de dégâts), sans fichier image.
- **Objets et forge** : 940 objets (dont 30 uniques et 38 reliques), chacun avec son **icône en pixel art** (épées, dagues, bâtons, grimoires, faux, arcs, armures, robes…), en 5 raretés : commun, rare, épique, légendaire et **mythique**, plus les **uniques** (0,5 % en salle, 3 % sur le boss, davantage derrière les portails de haut rang). L'onglet **Forge** fusionne **3 objets identiques** (même classe, type et rareté) en 1 objet de la rareté supérieure, contre de l'or et des matériaux : *Éclats de braise* (1 à 2 par salle) et *Cœur du Gardien* (50 % sur un boss, requis pour forger un mythique). Les épiques et au-delà ne s'achètent pas. La fusion reste dans la même gamme de niveau.
- **Collisions fines** : rayon des héros 0,3 case ; on **traverse les monstres en les poussant** (comme dans un MOBA), sans jamais être bloqué ; les boss, trop lourds, se laissent traverser. Glissement sur les angles des blocs, rayon propre à chaque projectile, et un filet de sécurité replace toute entité qui finirait dans un mur (vérifié sur des parties complètes de bots).
- **Butin équipable en partie** : l'équipement gagné rejoint le sac. Ouvrez l'équipement (I), choisissez une pièce : elle est portée **dès le début de la salle suivante**, puis sauvegardée sur le personnage (l'ancienne retourne dans l'inventaire). Les consommables gagnés sont aussi utilisables aux salles suivantes.

## Grande aventure : étages, équipement, dons, sac et échanges

- **Salles** : 9 formes tirées au hasard (rectangle, coude, carrefour, rotonde, caverne, fosse annulaire, arène octogonale, galeries, losange), avec des gouffres infranchissables et du décor sans collision (torches, braseros, runes, estrades, escaliers…). Certaines salles ont **2 ou 3 étages** (12 % en E → 40 % en S) : une fois l'étage nettoyé, un **escalier** s'ouvre. On descend en restant dessus 1 s, ou automatiquement au bout de 20 s. Les portails n'apparaissent qu'au dernier étage, où le butin est multiplié par 1,3.
- **Butin rare** : une salle donne un objet avec 30 % de chance. En salle, un rare sort 20 % du temps, un épique 5 %, un légendaire 0,8 % et un mythique 0,2 %.
- **6 emplacements** : casque, plastron, jambières, arme principale, arme secondaire, relique.
- **Affinité** : toute classe peut porter tout objet. Les bonus sont à 100 % pour sa classe, 85 % pour sa famille (Martiale : guerrier, gardien ; Arcanique : mage, élémentaliste, nécromancien ; Agile : archer, assassin) et 60 % sinon. Un objet d'un autre domaine ajoute un trait de ce domaine. Une arme d'une autre classe donne en plus une **compétence d'arme** (touche T) tirée des sorts de cette classe.
- **Don** : chaque héros reçoit un passif unique parmi 20 (Loup solitaire, Cœur de meute, Berserk, Vampire, Tueur de rois…). Il monte en rang (1 à 5) grâce à la résonance gagnée en jouant. Une pierre du destin permet d'en tirer un autre.
- **Sac de donjon** : le butin d'une partie tient dans un sac de 4 à 14 places, amélioré dans l'onglet *Personnage*. Quand il est plein, l'objet suivant est perdu. On peut abandonner un objet en jeu (I).
- **Échanges** : dans le salon, deux joueurs proposent des objets et de l'or, puis valident. L'échange se fait d'un bloc, ou pas du tout.
- **Élémentaliste** (foudre et givre : Éclair en chaîne, Orage, Transfert de givre, Tempête élémentaire) et **Gardien** (tank : Coup de bouclier, Provocation, Rempart, Bastion inébranlable).
- **Reliques à pouvoir** : Envol (vitesse), Aura de soin (soigne les alliés), Œil de l'orfèvre (objets de meilleure qualité), Poches infinies (+2 places de sac), Écho du temps (recharges plus courtes)…
- **IA des monstres** : 4 niveaux (Instinct, Tactique, Rusé, Stratège) selon le rang du portail, le palier et l'espèce. Les monstres contournent, tirent en mouvement, visent le héros le plus faible, esquivent et anticipent.
- **Niveau 100** : la courbe d'XP s'allonge fortement après le niveau 60. Estimation : environ 270 h de jeu pour atteindre le niveau 100.

## Commandes

| Commande | Rôle |
|---|---|
| `./scripts/start-public.sh` (ou `npm run public`) | démarre la pile Docker et affiche le lien public ngrok à partager |
| `npm test` | 96 tests automatisés (sans base de données) |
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

- **Pour contribuer (humains et agents IA)** : [consignes/](consignes/README.md). Chaque fonctionnalité se fait sur une branche `feature/<nom>` et ajoute une entrée « À valider » dans [NOTES_DE_MAJ.md](NOTES_DE_MAJ.md) avant d'être fusionnée sur `main`.

- [Architecture](docs/architecture.md) : schémas, routage entre instances, résilience
- [Schéma de données](docs/donnees.md) : collections MongoDB, index, clés Redis et durées de vie
- [Décisions d'interprétation](docs/decisions.md) : points des règles laissés ouverts, et corrections suggérées pour le cahier des exigences
- [Traçabilité](docs/tracabilite.md) : chaque EF / ENF → code → test ou mesure
- [Résultats chiffrés](docs/resultats.md) : tests, tick, Redis, charge temps réel et REST, multi-instances, révocation

## Modifier les règles sans toucher au code

- `data/classes.json`, `data/enemies.json`, `data/items.json`, `data/rules.json` : statistiques, compétences, ennemis, composition des salles, boss, catalogue de 191 objets, paliers (`tiers`), groupe (`party`), maîtrise (`mastery`), enchantement (`enchant`), donjons mystère (`mystery`), portails et difficultés (`gates`), invocations (`summons`), forge (`crafting`), XP, butin, économie, coopération, score. Ces fichiers sont validés au démarrage de chaque instance.
- Paramètres d'équilibrage (`multiplicateurDegats`, `multiplicateurXP`, `multiplicateurButinRare`, `multiplicateurPVEnnemis`, `pvEnnemisParJoueurSupp`, `soinEntreSalles`) : se règlent dans l'onglet *Administration*. Ils sont stockés en base et rechargés par toutes les instances (immédiatement, et au plus tard sous 60 s).

## API (résumé)

REST, avec le jeton `Authorization: Bearer <jeton>` :
`POST /api/auth/register|login|logout`, `GET|DELETE /api/me`, `POST /api/inventory/equip|unequip|discard`, `POST /api/character/skill|skills/reset|skin|path|enchant|mastery|mastery/reset`, `GET /api/merchant`, `POST /api/merchant/buy|sell` (aussi en partie), `POST /api/craft/fuse` (aussi en partie), `GET /api/leaderboard/global|weekly`, `GET /api/games/:id`, `GET /api/admin/players?q=`, `POST /api/admin/players/:id/suspend`, `GET|PUT /api/admin/balance`, `POST /api/admin/leaderboards/rebuild`, `GET /api/data`.

Socket.IO (jeton dans `auth.token`) :
- Client → serveur : `party:create|join|leave|class|ready|difficulty|launch`, `chat:send`, `game:input` (déplacement, visée, attaque, `skill` 1-4, `upgrade` q/w/e/r, `equip`, `use`), `game:leave`, `net:ping`.
- Serveur → client : `party:update`, `chat:message`, `game:start|room|state|event|end|resume|removed`.
