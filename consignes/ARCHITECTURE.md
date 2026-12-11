# Architecture (résumé pour contributeurs)

La version détaillée est dans [`docs/architecture.md`](../docs/architecture.md). Ici, l'essentiel pour savoir **où** faire une modification.

## Arborescence

```
data/                 Contenu et équilibrage (JSON), validés au démarrage
  rules.json          Toutes les règles chiffrées : combat, progression, donjon, butin, paliers,
                      groupe, maîtrise, enchantement, mystères, coffres, portails…
  classes.json        5 classes : stats, sorts (4 emplacements, rangs, évolutions aux niv. 8/15),
                      voies d'évolution (2 choix aux niv. 8 et 15), skins, titres
  enemies.json        Monstres (types), biomes, budget de salle, élites, boss (phases, attaques, butin unique)
  items.json          Raretés, objets (armes, armures, reliques, consommables, matériaux, uniques)
  balance.defaults.json  Multiplicateurs modifiables à chaud par un admin
src/
  server.js           Démarrage (HTTP + Socket.IO + Redis + repo)
  config.js           Variables d'environnement
  game/               ★ Logique de jeu PURE (pas d'E/S) — testable sans serveur
    gameData.js       Chargement + validation des data/*.json + index (bandsBy, uniques, relicsBy…)
    simulation.js     ★ La partie : tick 20 Hz, salles, ennemis, boss, sorts, coffres, mystères, instantanés
    dungeon.js        Génération déterministe des salles, portails, événements mystère, choix du boss
    progression.js    Paliers, salles selon le groupe, maîtrise, enchantement
    player.js         Opérations sur le profil : équiper, acheter, fusionner, enchanter, récompenses
    mods.js           effectiveStats() : stats finales = classe + niveau + équipement + voies + maîtrise + enchant
    skills.js         Rangs de sorts, points, évolutions
    loot.js           Tirages de butin (bandes de niveau, uniques, matériaux)
    stats.js          Courbe d'XP, stats par niveau
    physics.js        Collisions cercle/rectangle, poussée entre entités
    bot.js            IA de bots (tests, équilibrage, bench)
    replay.js         Rejoue une partie depuis son enregistrement
    rng.js            Générateur pseudo-aléatoire à graine (le SEUL hasard autorisé dans game/)
  services/           Orchestration : gameManager (boucle des parties), playerService, authService, validation (zod)
  sockets/index.js    Événements temps réel (party:*, game:*, chat)
  http/app.js         API REST (/api/…)
  redis/              Groupes, sessions, classement, limitation de débit
  repo/               Stockage : mongoRepo / memoryRepo (même interface)
public/               Client, servi statiquement (pas de build)
  index.html, css/style.css
  js/main.js          Hub : onglets, salon, personnage, marchand, forge, classements, options
  js/game.js          ★ Client de jeu : rendu Canvas, HUD, minimap, entrées clavier/souris/manette
  js/sprites.js       Héros et skins ; js/bestiary.js : familles de monstres et boss ; js/vfx.js : effets
  js/itemIcons.js     Icônes d'objets dessinées depuis `item.icon`
  js/keybinds.js      Actions et touches par défaut, éditeur de touches
test/                 node --test : un fichier par domaine
scripts/              bench, charge, sauvegarde/restauration, ngrok (start-public.sh), replay
```

## Le cycle d'une partie

1. **Salon.** `party:*` dans `sockets/index.js`. L'état du groupe est dans Redis (`redis/parties.js`) : membres, classe, difficulté, **palier**.
2. **Lancement.** `gameManager.start()` lit les profils, borne le palier à `unlockedTier` (le minimum des membres), puis crée `new Simulation({ seed, players, rules, tier, difficulty… })`.
3. **Boucle.** Toutes les 50 ms : `sim.step(inputs)`, puis `sim.snapshot()` est diffusé. Les entrées des clients sont validées par zod, puis appliquées au tick suivant.
4. **Salles.**
   - `#enterRoom()` génère la salle avec `generateRoom()` (dungeon.js), à partir de la graine, de l'index, du rang du portail et de l'événement mystère.
   - Le nombre de salles, boss compris, vient de `roomsForParty(n)` : 1 joueur → 6, 4 joueurs → 9.
   - **Étages** : `#enterRoom(index, …, floor)` peut produire une salle de 2 ou 3 étages (`sim.floor`, `sim.floors`). Une fois un étage nettoyé, la phase passe à `stairs` : un joueur qui reste 1 s sur l'escalier, ou l'attente de 20 s, déclenche `floorDescend` et regénère la même salle à l'étage suivant. Les portails, `roomsCleared` et le chemin (`path`) ne changent qu'au dernier étage. Les graines du butin et les identifiants de coffres incluent l'étage.
   - Les ennemis sont renforcés par `tierScaling(tier)` et `partyScaling(n)`.
5. **Fin de salle.** XP et or sont sauvegardés à chaque salle (`finalSave` / `applyRewards`). Les objets passent par le **sac de donjon** (`p.packCap`, voir `backpackCapacity`) : un objet en trop émet `packFull` et n'est pas gagné. L'entrée `drop` abandonne un objet du sac (`lootDropped`). Tuer le boss renvoie `tierCleared`, ce qui débloque le palier suivant.
6. **Rejouabilité.** `record()` enregistre la graine et les entrées. `replay.js` doit retrouver exactement le même résultat. **Si vous ajoutez du hasard ou un paramètre de partie, passez-le dans `record()` et `replay.js`.**

## Instantanés (réseau)

`snapshot()` produit des objets compacts aux clés courtes : `p` joueurs, `e` ennemis, `ch` coffres, `ev` événement mystère `{id, w, n, esc}`, `fl`/`fn` étage courant et nombre d'étages, `sl` compte à rebours de l'escalier. Par joueur : `cd[5]` recharge de la compétence d'arme (−1 si aucune), `mo` élan du don, `tn` provocation active. Par ennemi : `q` IQ (si ≥ 2) et `tb` provoqué. Le client les lit dans `game.js`. Pour ajouter un champ, ajoutez-le des deux côtés et gardez les noms courts : l'instantané part 20 fois par seconde à chaque joueur.

## Progression long terme (progression.js)

| Système | Où | Données |
|---|---|---|
| Niveaux 1 → 60 | `stats.js` `xpForLevel` | `rules.progression` (courbe quadratique jusqu'au niveau 20, puis `lateCoefficient·(n−20)^lateExponent`) |
| Paliers 1 → 50 | `tierScaling`, `unlockedTier` | `rules.tiers` (PV, attaque, récompenses, butin par palier) |
| Taille du groupe | `roomsForParty`, `partyScaling` | `rules.dungeon.roomsByParty`, `rules.party` |
| Maîtrise (niv. 20+) | `masteryMods`, `upgradeMastery` | `rules.mastery.nodes` |
| Enchantement +1 → +15 par emplacement | `enchantCost`, `enchantChance`, `enchantMods` | `rules.enchant` (chances, pitié, coûts, paliers +5/+10/+15) |
| Bandes d'objets (Éveil 25, Abysses 45) | `loot.pickBand`, `gameData` `bandsBy` | `items.json` `minLevel` |
| Objets uniques | `loot.rollUnique`, `player.applyRewards` (doublon → éclat unique) | `items.json` `rarity: "unique"` ; boss `uniqueDrop` |
| Donjons mystère | `dungeon.rollDoors` / `generateRoom`, `simulation` (`event`) | `rules.mystery` |

Toutes les stats finales passent par `effectiveStats()` dans `mods.js`. Un nouveau bonus doit être une **clé de mod** (`MOD_KEYS`) avec un libellé dans `rules.mods.names`. Il est alors affiché partout automatiquement.

## Client

- `main.js` gère le hub, avec un rendu à base de `h('tag', attrs, ...enfants)`. Chaque onglet a sa fonction `renderXxx()`.
- `game.js` contient la classe `Game` : `act(action)` est le point d'entrée unique de toutes les actions, qu'elles viennent du clavier, de la souris ou de la manette. `pollGamepad()` lit la manette (mapping « standard »).
- Pour une nouvelle action : déclarez-la dans `keybinds.js` (`ACTIONS`), puis traitez-la dans `act()`, puis ajoutez un bouton de manette dans `pollGamepad()` si c'est utile.
- HUD : les éléments en surimpression évitent le bas de l'écran, réservé à la barre de sorts. La caméra garde une marge (`padT`) sous la barre du haut. Respectez ces zones pour ne pas masquer la carte.

## Équipement, affinité, dons et échanges

- **Équipement** : 6 emplacements (`EQUIP_TYPES`, mods.js). `characterMods()` applique l'affinité (`affinity()`, `rules.affinity`) et ajoute le trait de domaine des objets d'une autre classe. `weaponSkill()` (skills.js) donne la compétence d'arme, utilisée avec l'entrée `skill: 5`.
- **Dons** : `src/game/dons.js`. Le profil garde `don: { id, res }`, et la simulation reçoit le don dans le chargement du joueur. `donMods()` met les bonus à l'échelle du rang. Les bonus conditionnels (seul ou en groupe, PV bas, élan) sont évalués dans `#attackValue` (simulation.js).
- **Sac de donjon** : `profile.backpackLevel`, amélioré par `POST /api/backpack/upgrade` (playerService).
- **Échanges** : les événements socket `trade:*` gardent l'offre de chaque joueur dans Redis (`partyTrade`). Quand les deux ont validé, `players.trade()` relit les deux profils, vérifie les offres et écrit les deux joueurs d'un coup (`repo.replacePlayers`, une transaction Mongo).
