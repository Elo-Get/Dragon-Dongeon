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
