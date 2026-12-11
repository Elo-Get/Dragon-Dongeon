# Recettes : ajouter du contenu

Après chaque ajout, faites deux choses :

- **lancez `npm test`**. Le premier test charge `data/*.json` avec `loadGameData()`, qui signale toute incohérence (référence inconnue, champ manquant, rareté invalide…) ;
- **lancez le jeu**, pour voir le résultat à l'écran.

Les identifiants (`id` et clés) sont **définitifs** une fois publiés, car les sauvegardes les référencent. Utilisez le kebab-case pour les objets (`u-oeil-tempete`) et le camelCase pour les monstres et les boss (`roiGobelin`).

---

## 1. Un objet (arme, armure, relique)

Fichier : `data/items.json`, tableau `items`.

```json
{ "id": "lame-des-marees-25", "name": "Lame des marées", "type": "weapon", "class": "guerrier",
  "rarity": "epique", "minLevel": 25, "value": 900,
  "bonus": { "attaque": 18, "pv": 20 },
  "mods": { "lifesteal": 0.03 },
  "icon": ["sword", { "blade": "#7cc4ff", "hilt": "#1f2a40" }] }
```

- `type` vaut `weapon`, `armor`, `relic` (toutes classes : mettez `"class": null` ou omettez la classe), `consumable` ou `material`.
- `rarity` vaut `commun`, `rare`, `epique`, `legendaire` ou `mythique`. Le cas `unique` est traité au §2.
- `minLevel` place l'objet dans une **bande de niveau** : sans `minLevel` (base), 25 (« de l'Éveil »), 45 (« des Abysses »). Le butin tire dans la bande la plus haute que le joueur peut porter (`loot.pickBand`). La fusion reste dans la même bande.
  - Pour une nouvelle bande, par exemple 60, il suffit d'ajouter des objets avec `"minLevel": 60` : `gameData.buildIndexes` crée la bande automatiquement.
  - Prévoyez au moins un objet par classe × type × rareté, sinon le tirage retombe sur la bande inférieure.
- `bonus` : stats plates (`attaque`, `defense`, `pv`).
- `mods` : bonus en pourcentage ou effets passifs. Les clés autorisées sont dans `MOD_KEYS` (`src/game/mods.js`) : `atk`, `hp`, `def`, `speed`, `cdr`, `crit`, `critDmg`, `lifesteal`, `burn`, `execute`, `thorns`, `dodge`, `regen`, `xp`, `gold`, `bossDmg`, `uniqueDrop`… Leurs libellés sont dans `rules.mods.names`.
- `icon` : `[forme, couleurs]`. Les formes disponibles sont dans `SPEC` (`public/js/itemIcons.js`) : `sword`, `plate`, `staff`, `robe`, `bow`, `vest`, `daggers`, `tome`, `gem`, `shard`, `key`, `heart`, `hourglass`, `crown`, `shield`, `fang`, `amulet`. Sans `icon`, une icône de repli est choisie selon la classe. Pour une nouvelle forme, ajoutez une fonction de dessin dans `itemIcons.js`.
- Le marchand vend automatiquement les objets communs et rares de la bande de base. Voir `merchant.test.js` si vous changez cette règle.

## 2. Un objet unique

C'est un objet comme au §1, avec `"rarity": "unique"`, `"unique": true` et une `desc` (citation d'ambiance).

- Il existe **un seul exemplaire par compte**. Un doublon est converti en `eclat-unique` (`player.applyRewards`). La liste est dans `profile.uniquesFound`.
- Un unique ne se vend pas en boutique, ne se fusionne pas et ne sort jamais d'un tirage normal.
- Pour qu'il puisse tomber, il faut **au moins une source** :
  - un boss : `"uniqueDrop": { "item": "u-…", "chance": 0.08 }` dans `enemies.json` (`bosses`) ;
  - un coffre mystère : tirage `rollUnique` parmi les uniques de la classe (ou les reliques), avec la chance `rules.chests.kinds.mystere` ;
  - un événement mystère : la clé `unique` de l'événement dans `rules.mystery.events`.

## 3. Un monstre

Fichier : `data/enemies.json`, objet `types`.

```json
"gobelin": { "name": "Gobelin", "biome": "foret", "family": "goblin",
  "palette": ["#5f9e3a", "#2f4a1c", "#ffd54f"], "behavior": "melee", "minRank": "E",
  "cost": 1, "weight": 6, "pv": 30, "attaque": 10, "defense": 1, "range": 1.1, "cadence": 0.9,
  "xp": 11, "or": 6, "speed": 3.6, "radius": 0.32, "sword": true }
```

- `biome` : l'une des clés de `biomes`, ou `null` pour un monstre qui n'apparaît que par script (exemple : `gobelinTresor`).
- `behavior` est l'une des IA existantes (`src/game/simulation.js`, méthode de l'IA ennemie) :
  - `melee` : corps à corps ;
  - `ranged` : tire à distance ;
  - `caster` : lance des sorts ;
  - `support` : soigne ses alliés ;
  - `summoner` : invoque d'autres monstres ;
  - `charger` : fonce sur sa cible ;
  - `blinker` : se téléporte ;
  - `bomber` : explose ;
  - `flee` : fuit.

  Une nouvelle IA s'ajoute comme un nouveau `case` dans ce `switch`, en restant déterministe (`this.rng`).
- `family` donne la silhouette dessinée par `public/js/bestiary.js` : `hound`, `skeleton`, `priest`, `imp`, `slime`, `golem`, `bat`, `wraith`, `knight`, `spider`, `mushroom`, `brute`, `eye`, `mimic`, `goblin`, `treant`, `serpent`, `demon`. `palette` la recolore : `[principal, sombre, accent]`.
  - Pour une **nouvelle famille** : écrivez une fonction `maFamille(ctx, o, P, C, opt)` dans `bestiary.js`, enregistrez-la dans la table des familles, puis ajoutez sa taille de base dans `FAMILY_BASE` (`game.js`) et dans `base` (`bestiary.js`).
- `cost` et `weight` règlent le tirage : le budget d'une salle vient de `budget[index]` et grandit avec la surface (`areaRef`) et le groupe. `minRank` est le rang minimal du portail (E, D, C, B, A, S).
- Les PV et l'attaque sont ensuite multipliés par le palier (`rules.tiers`), le groupe (`rules.party`) et la difficulté. Donnez donc des valeurs « palier 1, solo ».

## 4. Un boss

Fichier : `data/enemies.json`, objet `bosses`. Le plus simple est de copier un boss existant (`roiGobelin` par exemple).

- Rareté : `rarity` vaut `commun`, `rare`, `epique`, `mythique` ou `legendaire`. Les chances de tirage sont dans `bossRarities.weights`, et les plus rares sont favorisées par un portail haut et un groupe nombreux (`rules.party.bossRarityPerPlayer`). `minRank` interdit le boss sous un rang de portail ; `weight` règle sa fréquence au sein de sa rareté.
- Apparence : `sprite` réutilise une silhouette (`goblin`, `treant`, `serpent`, `demon`, `lich`, `statue`, `knight`, `dragon`, `monarch`, `spider`, `brute`, `mimic`, `hound`, `eye`), avec une `palette` et un `radius`. La correspondance est dans `famBy` (`bestiary.js` → `drawBoss`).
- Phases :
  - `phases."1"` et `phases."2"` sont des listes d'attaques ;
  - `phase2Threshold` est la part de PV sous laquelle la phase 2 démarre.
- Attaques disponibles (switch dans `simulation.js`) :
  - `nova`, `ring`, `salve` et `spiral` : projectiles, avec `projectiles`, `spread`, `speed`, `range` et `proj` (apparence) ;
  - `charge` ;
  - `blink` ;
  - `meteors` ;
  - `invocation`, avec `type` (le monstre à invoquer) et `count`.

  Chaque attaque a un `interval` et un `first` (délai avant la première utilisation), et éventuellement un `multiplier`.
- Butin : `xp`, `or`, et `uniqueDrop` (facultatif). Battre un boss débloque le palier suivant.
- Vérification : écrivez un test qui boucle sur des graines avec `pickBoss(seed, data, rank, boost)` jusqu'à tomber sur le nouveau boss, puis lance une `Simulation` contre lui. En jeu, mettez **temporairement** un `weight` énorme pour le rencontrer vite.

## 5. Un biome

`enemies.json` → `biomes` : `name`, `minRank`, `weight`, couleurs `floor`, `wall`, `block`, `spark`. Ajoutez ensuite des monstres avec `"biome": "<clé>"`. Prévoyez au moins 3 à 4 types, de coûts variés, sinon les salles seront monotones.

## 6. Un événement « donjon mystère »

1. Dans `data/rules.json` → `mystery.events`, ajoutez la clé de l'événement avec `name`, `desc` (bannière [SYSTÈME]) et `weight` (fréquence), plus ses paramètres. La chance de voir un portail mystère est donnée par `mystery.doorChance`, plus `party.mysteryPerPlayer` par joueur.
2. Dans `src/game/dungeon.js` → `generateRoom()`, ajoutez une branche `else if (event === '<clé>')` qui compose les ennemis, les vagues (`waves`) et les coffres. Le coffre `mystere` peut être verrouillé (`locked`) jusqu'à la fin du combat.
3. Dans `src/game/simulation.js` :
   - initialisez l'état dans `#enterRoom()` ;
   - gérez l'événement dans `step()` (minuteurs, vagues) ;
   - émettez `this.events.push({ type: 'mystery', event: '<clé>', state: '…' })` ;
   - exposez au besoin des champs dans l'instantané `ev`.
4. Côté client (`public/js/game.js`), affichez la bannière et le texte du HUD (`#hud-event`) pour les nouveaux `state`.
5. Ajoutez un test dans `test/progression-mmo.test.js`. Cherchez une graine qui produit l'événement : une boucle sur `generateRoom` suffit (voir les tests `tresor`, `arene` et `sanctuaire`).

## 7. Un nœud de maîtrise (niveau 20 et plus)

`rules.json` → `mastery.nodes` : `{ "id": "…", "name": "…", "mods": { "<clé de mod>": valeurParPoint }, "max": 10 }`. Le panneau *Personnage* l'affiche automatiquement. Le joueur gagne 1 point par niveau au-delà de `fromLevel`.

## 8. Enchantement

Tout se règle dans `rules.json` → `enchant` :

- `chance[i]` : chance de passer de +i à +i+1 (15 valeurs) ;
- `pityPerFail` : bonus de chance cumulé par échec ;
- `cost` : coûts ;
- `perLevel` : mods par niveau d'enchantement, par emplacement ;
- `milestones` : bonus à +5, +10 et +15.

Les emplacements sont `weapon`, `armor` et `relic` (`ENCHANT_SLOTS`). L'enchantement est lié à **l'emplacement du personnage**, pas à l'objet : changer d'arme ne fait pas perdre les niveaux.

## 9. Un sort, une évolution de sort, une voie

`data/classes.json` → `<classe>.skills[]` :

- `slot` vaut `q`, `w`, `e` ou `r` (l'ultime) ;
- `type` est l'un des effets existants (switch dans `simulation.js`) : `arc`, `groupBuff`, `shield`, `explosive`, `piercing`, `rain`, `dash`, `roll`, `spin`, `frostNova`, `meteor`, `volley`, `stealth`, `flurry`, `drain`, `summon`, `domain` ;
- valeurs par rang : `cooldown[]`, `multiplier[]`…, avec `maxRank` ;
- `evolutions[]` : au niveau 8 puis 15, avec `power`, `cdr` et `set` (paramètres remplacés).

Les voies d'évolution sont dans `paths` : deux listes de 2 choix (niveau 8, puis niveau 15), chacune avec ses `mods`.

Pour un **nouveau type** de sort, il faut trois choses :

- un `case` dans `simulation.js` ;
- son effet visuel dans `public/js/vfx.js` et `game.js` ;
- son utilisation par les bots dans `src/game/bot.js`, sans quoi l'équilibrage automatique ne le testera pas.

## 10. Une classe

C'est la tâche la plus lourde. Copiez une classe de `classes.json` (stats `base` et `growth`, `speed`, `basicAttack`, 4 sorts, `paths`, `skins`, `titles`), puis :

- ajoutez ses objets de départ (`rules.starter`) et des objets pour chaque type × rareté × bande dans `items.json` ;
- ajoutez un skin dans `public/js/sprites.js` (`SKINS`, `DEFAULT_SKIN`) et une forme d'icône dans `CLASS_SHAPE` (`itemIcons.js`) ;
- les anciens comptes reçoivent automatiquement la nouvelle classe au niveau 1 (`player.js`, normalisation : `characters[cls] ??= newCharacter(...)`) ; ajoutez la classe à la liste `CLASSES` de `player.js` ;
- mettez à jour les tests qui comptent les classes, puis équilibrez avec les bots.

## 11. Équilibrage : où sont les leviers

| Levier | Où |
|---|---|
| Difficulté globale par palier | `rules.tiers` (`hpPerTier`, `attackPerTier`) |
| Groupe vs solo | `rules.dungeon.roomsByParty`, `rules.party` |
| Durée de la progression | `rules.progression` (courbe d'XP), `rules.tiers.rewardPerTier` |
| Rareté du butin | `items.rarities[*].chance`, `rules.tiers.lootPerTier`, `rules.party.lootPerPlayer` |
| Réglages à chaud (admin) | `data/balance.defaults.json` + onglet admin |
