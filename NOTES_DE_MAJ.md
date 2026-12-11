# Notes de mise à jour

Chaque branche `feature/…` ou `fix/…` ajoute son entrée **en haut** de ce fichier, avec le statut **À valider**.

Le propriétaire du projet relit l'entrée, essaie la branche, puis change le statut :

- **Validée — fusionnée le JJ/MM/AAAA**, s'il fusionne sur `main` ;
- **Refusée**, avec la raison.

Le déroulé complet est décrit dans [consignes/WORKFLOW.md](consignes/WORKFLOW.md).

<details>
<summary>Modèle d'entrée (à copier)</summary>

```markdown
## [À valider] Titre court — `feature/nom-de-branche`

- **Date** : AAAA-MM-JJ · **Auteur** : …
- **Résumé** : une ou deux phrases.

### Pour le joueur
- …

### Technique
- Fichiers / données modifiés, nouvelles routes, migrations de sauvegarde…

### Vérifications
- `npm test` : N/N · `npm run bench:tick` : p99 … ms
- Parties jouées / e2e / équilibrage (bots) : …

### Points d'attention
- Compatibilité des anciens comptes, ce qui n'a pas pu être testé…
```
</details>

---

## [À valider] Grande aventure : salles à étages, 6 emplacements, dons, sac de donjon, échanges, 2 classes — `feature/grande-aventure`

- **Date** : 2026-12-12 · **Auteur** : Claude (agent)
- **Dépend de** : `feature/progression-mmo` (branche créée à partir d'elle, pas encore fusionnée). Il faut valider et fusionner `feature/progression-mmo` d'abord, ou fusionner directement celle-ci, qui la contient.
- **Résumé** :
  - Le jeu devient beaucoup plus long : niveau 100, environ 270 h de jeu estimées.
  - Les donjons sont plus longs, avec des salles de formes variées, du décor et des étages reliés par des escaliers.
  - Le butin est bien plus rare. L'équipement passe à 6 emplacements, et les objets d'une autre classe sont utilisables avec une efficacité réduite.
  - Nouveautés : un don unique par joueur, un sac de donjon limité, l'échange d'objets entre joueurs, 2 classes (Élémentaliste et Gardien), 15 monstres, 8 boss, des reliques à pouvoirs et des IA de monstres par niveau.

### Pour le joueur

**Donjons plus longs et plus variés**
- **Nombre de salles** : 6 en solo, puis 7, 8 et 9 salles de 2 à 4 joueurs (avant : 3 à 6), boss compris.
- **9 formes de salle** tirées au hasard : rectangle, coude (L), carrefour (croix), rotonde (ovale), caverne, fosse annulaire, arène octogonale, galeries, losange. Les zones hors de la forme sont des gouffres infranchissables. Toute la surface jouable reste reliée.
- **Décor** : tapis, ossements, éboulis, flaques, mousse, runes, torches, braseros animés, estrades, escaliers décoratifs. Il n'a pas de collision.
- **Étages** : certaines salles ont 2 ou 3 étages (12 % en E → 40 % en S). Une fois un étage nettoyé, un **escalier** apparaît. On descend en restant 1 s dessus, ou automatiquement au bout de 20 s. Le HUD affiche « Étage 2/3 », et la minimap montre l'escalier. Les portails ne s'ouvrent qu'au dernier étage, et le butin y est multiplié par 1,3.
- **3 nouveaux biomes** : Désert des scarabées (dès D), Abysses englouties (dès B), Sanctuaire céleste (dès A), soit 10 biomes en tout.

**Butin plus rare**
- Une salle ne donne plus qu'**un objet, avec 30 % de chance** (avant : 2 objets garantis). Le boss en donne toujours.
- Chances de rareté en salle : rare 20 % (avant 28 %), épique 5 % (10 %), légendaire 0,8 % (2 %), mythique 0,2 % (0,5 %).
- **940 objets** (avant 191) répartis sur 6 types d'équipement, chacun avec une icône dessinée (31 nouvelles formes, halo pour les hautes raretés) : environ 180 par rareté, plus 30 uniques.

**Équipement : 6 emplacements**
- Casque, plastron, jambières, arme principale, arme secondaire (bouclier, carquois, grimoire, orbe…) et relique.
- Les anciens objets « armure » vont dans l'emplacement du plastron.

**Attribution permissive : affinité**
- Toutes les classes peuvent porter tous les objets. Les bonus sont à 100 % pour la même classe, à 85 % pour la même famille, et à 60 % sinon.
- Les familles sont Martiale (guerrier, gardien), Arcanique (mage, élémentaliste, nécromancien) et Agile (archer, assassin).
- Un objet d'une autre classe apporte aussi un **trait de son domaine**. Exemple : un bâton de mage sur un gardien donne « 60 % · Trait arcanique », avec de la réduction de recharge.
- **Compétence d'arme** (touche **T**, bouton 10 de la manette) : une arme ou une arme secondaire d'une autre classe donne l'un des sorts de cette classe, à un rang qui dépend de la rareté.

**Don unique (passif de stratégie)**
- Chaque héros reçoit un **don** parmi 20, en 3 raretés. Il oriente sa façon de jouer :
  - Loup solitaire : plus fort seul ;
  - Cœur de meute : plus fort en groupe ;
  - Canon de verre ;
  - Berserk : plus fort quand ses PV baissent ;
  - Élan du chasseur : bonus qui s'accumulent en tuant ;
  - Vampire ;
  - Tueur de rois ;
  - Avatar de la chance, et les autres.
- Le don monte en rang (jusqu'à 5, +15 % par rang) grâce à la **résonance**, gagnée en jouant : salles, étages et boss.
- On peut le retirer dans l'onglet *Personnage* avec une **pierre du destin** (rare, sur les boss).

**Sac de donjon**
- Le butin d'un donjon va dans un **sac limité** : 4 places au départ, +1 par niveau du sac (10 niveaux), soit 14 places, plus 2 avec une relique « Poches infinies ».
- Quand le sac est plein, l'objet suivant est perdu : un message prévient le joueur. On peut **abandonner** un objet du sac (touche I) pour faire de la place.
- Le sac s'améliore dans l'onglet *Personnage*, avec de l'or, des éclats et des pierres d'éveil.
- L'inventaire du compte passe à 48 places.

**Échange entre joueurs**
- Dans le salon, chaque joueur propose des objets et de l'or, puis valide.
- L'échange se fait en une seule transaction quand les deux ont validé. Toute modification d'une offre annule les validations.

**Nouvelles classes**
- **Élémentaliste** (mage de foudre et de givre, vitesse 3,6) : Éclair en chaîne, Orage, Transfert de givre, Tempête élémentaire.
- **Gardien** (tank, vitesse 3,8) : Coup de bouclier, Provocation (les monstres le ciblent), Rempart, Bastion inébranlable.
- Chacune a 3 skins animés, des évolutions et des voies.

**Monstres, boss et reliques**
- **15 nouveaux monstres** (57 en tout) : scarabées, harpies, momies, cultistes, crabes, élémentaires, sirènes, gardiens ailés, anomalie stellaire… Ils ont 5 nouvelles familles de silhouettes.
- **8 nouveaux boss** (25 en tout) : Khepri, Karkinos, Ankh-Ra, Thalassa, le Séraphin déchu, le Grand Prêtre du Culte, l'Archonte de lumière (mythique) et **l'Architecte du Système** (légendaire).
- **Intelligence des monstres** selon le rang du portail, le palier et le type (4 niveaux : Instinct, Tactique, Rusé, Stratège) :
  - contournement ;
  - tir en mouvement ;
  - focalisation sur le héros le plus faible ;
  - esquive des projectiles ;
  - tirs anticipés.

  Un marqueur au-dessus des monstres rusés le signale.
- **Reliques à pouvoir** (13), une seule portée à la fois :
  - Envol : vitesse ;
  - Aura de soin : soigne les alliés ;
  - Œil de l'orfèvre : objets de meilleure qualité ;
  - Poches infinies : +2 places de sac ;
  - Écho du temps : recharges plus courtes, avec une chance de relancer un sort ;
  - Fortune ;
  - Grâce partagée ;
  - Accès administrateur, entre autres.

**Progression**
- **Niveau maximum : 100**. Rien ne change jusqu'au niveau 60. Ensuite, la courbe s'allonge fortement : le niveau 99 demande environ 1,15 million d'XP.
- Estimation : niveau 41 en 8 h environ, niveau 61 en 16 h, niveau 81 en 65 h et niveau 100 en 270 h. Elle est calculée à partir des parties de bots, en supposant un joueur 2,5 fois plus lent qu'un bot.

### Technique
- **Nouveau fichier** `src/game/dons.js` : tirage, rang, résonance et modificateurs des dons.
- **Fichiers modifiés** :
  - `dungeon.js` : formes, vide (`v:1`), décor, escaliers, étages, placement des meutes sur des cases dégagées ;
  - `simulation.js` : phase `stairs`, étages, IA (`#enemyIq`, `#pickTarget`, `#tryDodge`), provocation, compétence d'arme (`cd[5]`), sac, `drop` ;
  - `skills.js` : `weaponSkill` ;
  - `mods.js` : `EQUIP_TYPES`, affinité ;
  - `stats.js` : segment de fin de la courbe d'XP.
- **Serveur** :
  - routes `POST /api/character/don/reroll` et `POST /api/backpack/upgrade` ;
  - événements socket `trade:open`, `trade:offer`, `trade:ready`, `trade:cancel` ;
  - `replacePlayers` transactionnel dans `mongoRepo` et `memoryRepo` ;
  - `collMod` du schéma Mongo pour l'inventaire de 64 entrées maximum ;
  - clé Redis `partyTrade`.
- **Données** : `data/*.json`. Les objets ont été générés par script puis committés tels quels : pour en ajouter, modifiez le JSON directement (voir `consignes/AJOUTER_CONTENU.md`). **Aucun identifiant existant n'a été renommé.**
- **Instantané** :
  - nouveaux champs `fl`, `fn` et `sl` ;
  - par joueur : `cd[5]`, `mo` et `tn` ;
  - par ennemi : `q` et `tb`.

### Vérifications
- `npm test` : 106/106 (dont 10 nouveaux tests dans `test/grande-aventure.test.js`) · `npm run bench:tick` : p99 0,155 ms.
- **Parties en navigateur** (Playwright, 2 joueurs, gardien et élémentaliste niveau 20), aucune erreur dans la console. Vérifié :
  - les 6 emplacements ;
  - le bâton de mage sur le gardien (60 %) ;
  - le tirage d'un nouveau don ;
  - l'amélioration du sac ;
  - un échange jambières contre 500 or ;
  - la compétence d'arme T ;
  - la descente d'un escalier vers l'étage 2/2 ;
  - plusieurs formes de salle.
- **Équilibrage** (bots seuls, niveau 10, 12 parties par classe) :

  | Classe | Victoires |
  |---|---|
  | Guerrier | 7/12 |
  | Mage | 8/12 |
  | Archer | 8/12 |
  | Assassin | 7/12 |
  | Nécromancien | 8/12 |
  | Élémentaliste | 7/12 |
  | Gardien | 10/12 |

  Ces taux sont plus bas qu'avant, parce que les donjons sont plus longs. À 4 joueurs de niveau 10 : 7 victoires sur 10.
- **Monstres dans les murs** : vérifiés sur 5 graines, aucun n'apparaît dans un mur.

### Points d'attention
- **Anciens comptes** : ils reçoivent un don commun au hasard et un sac de niveau 0. Leurs anciennes armures vont dans l'emplacement du plastron. Aucune migration manuelle n'est nécessaire.
- **MongoDB** : l'inventaire passe de 30 à 48 places, et le validateur de la collection `players` est mis à jour au démarrage (`collMod`).
- **Les bots** n'utilisent ni les dons, ni les voies, ni les échanges : un joueur s'en sortira mieux.
- **Pas testé** :
  - la manette, seulement simulée et pas sur une vraie ;
  - les escaliers, vérifiés en e2e avec 100 % de salles à étages (forcé), pas avec les chances normales ;
  - l'échange, essayé en mémoire et non sur MongoDB réel (la transaction est couverte par les tests du dépôt en mémoire).
- **L'estimation de 270 h** est une projection faite avec des bots, pas une mesure sur de vrais joueurs.

---

## [À valider] Progression MMO, solo/groupe, donjons mystère, manette — `feature/progression-mmo`

- **Date** : 2026-12-11 · **Auteur** : Claude (agent)
- **Résumé** :
  - La progression devient longue : niveau 60, 50 paliers, maîtrise, enchantement +15, objets uniques, bandes d'objets 25 et 45.
  - Le nombre de salles dépend de la taille du groupe.
  - Ajout de 6 boss, de 11 monstres et de 3 événements « donjon mystère ».
  - Le jeu se joue à la manette, et les salles sont plus grandes.
  - Le HUD ne cache plus la carte.

### Pour le joueur

**Progression**
- **Niveau maximum 60.** La courbe d'XP est inchangée jusqu'au niveau 20, puis s'allonge nettement : le niveau 60 demande environ 1 million d'XP.
- **Paliers 1 à 50.** Battre le boss d'un palier débloque le suivant. À chaque palier, les monstres sont plus forts, l'XP et l'or augmentent, et le butin est meilleur. Le chef du groupe choisit le palier dans le salon, jusqu'au palier le plus bas débloqué par tous les membres.
- **Maîtrise.** À partir du niveau 20, chaque niveau donne 1 point à placer dans 12 talents passifs. On peut les réinitialiser pour 500 or.
- **Enchantement +1 à +15** de l'arme, de l'armure et de la relique.
  - Les chances baissent avec le niveau. Chaque échec ajoute +5 % de chance à la tentative suivante.
  - Il coûte de l'or et des éclats de braise. À partir de +6, il faut aussi une **pierre d'éveil**, et à partir de +11 un **éclat unique**.
  - Les niveaux +5, +10 et +15 donnent des bonus spéciaux.
  - L'enchantement est lié à l'emplacement : changer d'arme ne le fait pas perdre.
- **Nouvelles bandes d'objets.** Les gammes « de l'Éveil » (niveau 25) et « des Abysses » (niveau 45) ajoutent 100 objets. Le butin s'adapte au niveau du joueur.
- **18 objets uniques.** Le compte ne peut en posséder qu'un exemplaire, et un doublon se transforme en éclat unique. Ils tombent des boss (chaque boss a son unique) et des coffres mystère.

**Solo et groupe**
- **Seul**, un donjon compte 3 salles puis le boss, pour farmer vite.
- **En groupe**, il compte 4 à 6 salles puis le boss. Il y a aussi plus de monstres, plus d'élites et des boss rares plus fréquents, mais un meilleur butin.

**Nouveau contenu**
- **Donjons mystère.** Parfois, une salle propose un portail violet « ? » qui mène à un événement :
  - le **Gobelin du trésor** fuit et disparaît au bout de 28 s ;
  - l'**Arène du Système** enchaîne 3 vagues ;
  - le **Sanctuaire scellé** est gardé par des élites.

  Chacun se termine par un coffre mystère, qui a une forte chance de contenir un objet unique.
- **6 nouveaux boss** :
  - Grizzlik, Roi gobelin ;
  - Sylvaroth, l'Ent millénaire ;
  - l'Hydre putride ;
  - Ysolde, Reine de l'Hiver ;
  - Vhaal, Seigneur de la Fosse (mythique) ;
  - le **Juge du Système** (calamité).

  Il y a maintenant 17 boss en tout.
- **11 nouveaux monstres**, dont deux biomes : Forêt (rang D) et Citadelle (rang B). On y trouve des gobelins, des tréants, des serpents et des démons. Il y a maintenant 42 types en tout.

**Jouabilité**
- **Manette** (mapping standard, Xbox ou PlayStation) :
  - stick gauche pour se déplacer ;
  - stick droit pour viser et attaquer ; sans lui, la visée se fait automatiquement sur l'ennemi le plus proche ;
  - RT ou RB pour attaquer ;
  - A, B, X et Y pour les sorts 1 à 4 ;
  - LB maintenu + un sort pour l'améliorer ;
  - croix haut et bas pour la potion et l'élixir, gauche pour l'inventaire, droite pour la minimap ;
  - Start pour le menu, Select maintenu pour les scores.
- Les actions sont **mémorisées** : une touche pressée juste avant la fin d'un temps de recharge est prise en compte.
- La caméra anticipe un peu la direction de la visée.
- Un voile rouge apparaît quand les PV sont bas.
- **Salles plus grandes** : 30 à 42 × 20 à 28 cases, et 38 × 26 pour la salle du boss.
- **Le HUD ne cache plus la carte** :
  - l'inventaire en jeu est un tiroir à droite ;
  - les bannières sont en haut, sous la barre ;
  - les messages s'affichent en bas à gauche, 4 au maximum ;
  - la minimap et la liste du groupe s'estompent quand le joueur passe derrière ;
  - la minimap se masque avec **N**.

### Technique
- Nouveau module `src/game/progression.js` : paliers, salles selon le groupe, maîtrise, enchantement.
- Nouvelles routes :
  - `POST /api/character/enchant` ;
  - `POST /api/character/mastery` et `POST /api/character/mastery/reset` ;
  - socket `party:tier`.
- Données :
  - `rules.json` : sections `tiers`, `party`, `mastery`, `enchant`, `mystery` et `loot.tierMaterials`, plus la courbe d'XP tardive ;
  - `items.json` : 191 objets, rareté `unique`, champ `icon` piloté par les données, champ `minLevel` ;
  - `enemies.json` : 42 types et 17 boss, avec `uniqueDrop`.
- Les nouveaux champs de profil (`enchant`, `enchantFails`, `mastery`, `maxTier` et `uniquesFound`) ont des valeurs par défaut. **Les anciens comptes fonctionnent sans migration** : ils démarrent au palier 1, sans maîtrise ni enchantement.
- Le palier est enregistré dans `record()`, donc les parties restent rejouables (`npm run replay`).
- Le dossier `consignes/` a été créé pour les prochains agents, avec ce fichier, `CLAUDE.md` et `AGENTS.md`.

### Vérifications
- `npm test` : **96/96**, dont 8 nouveaux tests dans `test/progression-mmo.test.js`.
- `npm run bench:tick` : p99 **0,133 ms** (objectif < 5 ms).
- Tests e2e en navigateur (Chromium), avec le mage et le guerrier au niveau 28 et au palier 3 :
  - enchantement +3 et maîtrise depuis l'onglet Personnage ;
  - choix du palier dans le salon ;
  - déplacement et sort avec une manette simulée ;
  - Gobelin du trésor ;
  - tiroir d'inventaire ;
  - affichage des 17 boss.

  **Aucune erreur console.**
- Équilibrage, bots seuls, 10 parties par classe :

  | Classe | Victoires au niveau 10 |
  |---|---|
  | Guerrier | 9/10 |
  | Mage | 8/10 |
  | Archer | 10/10 |
  | Assassin | 7/10 |
  | Nécromancien | 10/10 |

  Les résultats sont proches de la version précédente.

### Points d'attention
- La manette a été testée avec une **manette simulée**, pas avec une vraie manette.
- Les touches déjà personnalisées sont conservées. La nouvelle action « Minimap » prend la valeur par défaut **N**.
- Le choix du palier est limité par le joueur du groupe qui a le palier débloqué le plus bas.
