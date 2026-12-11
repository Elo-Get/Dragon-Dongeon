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
| Arrêter les conteneurs Docker du propriétaire | Perte de ses données de jeu | N'arrêtez que ce que vous avez lancé, par son nom |
| `git push --force` ou push sur `main` | Historique détruit, ou travail non validé en production | Voir [WORKFLOW.md](WORKFLOW.md) |

## Tests e2e en navigateur

Il n'y a pas de dépendance Playwright dans le projet, pour garder l'image Docker légère. Pour un test navigateur :

1. Installez Playwright **hors du dépôt** (dossier temporaire).
2. Démarrez un Redis jetable sur un port libre et le serveur avec `STORAGE=memory PORT=39xx REDIS_URL=redis://localhost:63xx`.
3. Pilotez la page. Pour simuler une manette, remplacez `navigator.getGamepads` dans `addInitScript` par une fausse manette au mapping `standard`.
4. Vérifiez qu'il n'y a **aucune erreur console** (`page.on('pageerror')` et `page.on('console')`).
