# Pièges connus

Des problèmes déjà rencontrés sur ce projet. Vérifiez-les avant de déclarer une tâche terminée.

| Piège | Conséquence | Parade |
|---|---|---|
| `Math.random()` ou `Date.now()` dans `src/game/` | La partie n'est plus rejouable ; `replay` diverge et des tests échouent au hasard | `this.rng`, ou `createRng(deriveSeed(seed, …))` (rng.js), et `this.time` |
| Nouveau paramètre de partie (palier, mode…) non enregistré | `npm run replay` rejoue une autre partie | Ajoutez-le dans `record()` (simulation.js) et dans `replay.js` |
| Chemin du projet avec espace ou accent (`3e année`) | `import.meta.url` comparé à `process.argv[1]` sans décodage : le serveur quitte sans rien dire | Utilisez `fileURLToPath(import.meta.url)` |
| Instantané trop gros | Bande passante × 20 Hz × joueurs | Clés courtes ; arrondis (`Math.round(x*100)/100`) ; n'envoyez que le nécessaire |
| HUD qui masque la carte | Signalé plusieurs fois par le joueur | Pas de surimpression en bas (barre de sorts) ni au centre ; tiroirs latéraux ; marge caméra `padT` ; les toasts restent dans le coin bas-gauche, 4 au maximum |
| Touche par défaut choisie d'après la lettre QWERTY | En AZERTY, `KeyM` s'affiche « , » et `KeyA` donne « Q » | Choisissez des touches placées au même endroit sur les deux claviers (`KeyN`, `KeyI`, chiffres), ou vérifiez l'étiquette affichée |
| Nouveau champ de profil | Les anciens comptes plantent (`undefined`) | Valeur par défaut dans `player.js` (normalisation au chargement), et test d'un ancien profil |
| Nombre de salles en dur | Le nombre de salles dépend maintenant de la taille du groupe (`roomsForParty`) | Utilisez `sim.roomsTotal`, côté client `this.total` |
| Rang de portail visible sur la minimap | Spoile le choix des salles (demande explicite du joueur) | La minimap affiche « ? » pour les salles à venir et « ☠ » pour le boss |
| Bots qui entrent par accident dans un portail | Équilibrage faussé | Le vote d'un portail demande 1 s de présence devant (`gates`) |
| Cases de gouffre (`v: 1`) | Dans la simulation, ce sont des obstacles comme les autres (déplacements et tirs bloqués). Seul le client les dessine en abîme. Un décor ou un compte d'« obstacles solides » qui les inclut est faux | Filtrez `o.v` pour compter ou dessiner les blocs pleins. Côté client, `blockedGrid` vaut 2 pour le vide |
| Meute placée sur une case libre mais étroite (salle en L, galeries) | Monstre coincé dans un mur | Placez les meutes avec `roomy()` (la case et ses 8 voisines sont libres), et ne revenez à `freeCell()` qu'en dernier recours |
| Salle identifiée par son seul index | Avec les étages, le client ne redessine pas la salle (même index) | La clé est (index, étage), à la fois dans `setRoom` (`game.js`) et dans les identifiants (`c{index}f{étage}-…`, `saveId`) |
| Test qui « tue tout » puis attend les portes | Avec les étages, les portes n'existent qu'au dernier étage | Utilisez `clearAll(sim)` (`test/helpers.js`), qui descend les étages |
| Nouvelle compétence d'arme ou nouveau sort hors des 4 emplacements | L'index 5 est réservé à la compétence d'arme (`cd[5]`, entrée `skill: 5`) | Ne réutilisez pas l'index 5 ; la validation accepte `skill` de 1 à 5 |
| Échange modifié après validation | Un joueur accepte une offre qui a changé | Toute nouvelle offre annule les deux validations (`trade:offer`). La transaction finale relit les profils (`players.trade`) |
| Arrêter les conteneurs Docker du propriétaire | Perte de ses données de jeu | N'arrêtez que ce que vous avez lancé, par son nom |
| `git push --force` ou push sur `main` | Historique détruit, ou travail non validé en production | Voir [WORKFLOW.md](WORKFLOW.md) |

## Tests e2e en navigateur

Il n'y a pas de dépendance Playwright dans le projet, pour garder l'image Docker légère. Pour un test navigateur :

1. Installez Playwright **hors du dépôt** (dossier temporaire).
2. Démarrez un Redis jetable sur un port libre et le serveur avec `STORAGE=memory PORT=39xx REDIS_URL=redis://localhost:63xx`.
3. Pilotez la page. Pour simuler une manette, remplacez `navigator.getGamepads` dans `addInitScript` par une fausse manette au mapping `standard`.
4. Vérifiez qu'il n'y a **aucune erreur console** (`page.on('pageerror')` et `page.on('console')`).
