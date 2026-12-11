# Workflow : de l'idée à la fusion sur `main`

## Règle d'or

**On ne pousse jamais directement sur `main`, et on ne fusionne jamais soi-même.** Chaque fonctionnalité vit sur sa propre branche. Le propriétaire du projet relit la note de mise à jour, essaie la branche, puis décide de la fusionner ou non.

## 1. Créer la branche

Le nom de branche suit le format `feature/<nom-court-en-kebab-case>`.

```bash
git checkout main && git pull
git checkout -b feature/montures
```

> Pourquoi pas `feature : montures` ? Git refuse les espaces et les `:` dans un nom de branche. `feature/` est la forme valide la plus proche, et les outils (GitHub, VS Code) la regroupent en dossier.

Pour un correctif, utilisez `fix/<nom>`. Les règles sont les mêmes.

## 2. Développer

- Lisez [ARCHITECTURE.md](ARCHITECTURE.md) et la recette correspondante dans [AJOUTER_CONTENU.md](AJOUTER_CONTENU.md).
- Préférez les **données** (`data/*.json`) au code. Si une valeur d'équilibrage apparaît en dur dans le code, déplacez-la dans `data/rules.json`.
- Toute nouvelle règle serveur doit garder la **simulation déterministe** : pas de `Math.random()` ni de `Date.now()` dans `src/game/`. Utilisez le générateur à graine (`src/game/rng.js`) et le temps de simulation (`this.time`).
- Ajoutez des tests dans `test/`, un fichier par fonctionnalité de préférence. Exemple : `test/progression-mmo.test.js`.
- Si vous ajoutez un champ à la sauvegarde d'un joueur, gérez les **anciens comptes**, qui n'ont pas ce champ (valeur par défaut dans `src/game/player.js`).

## 3. Vérifier

```bash
npm test               # doit afficher « # fail 0 »
npm run bench:tick     # p99 < 5 ms
node --check public/js/*.js
```

Si l'interface change, lancez le jeu (`npm run dev`) et jouez au moins une partie complète avec la console du navigateur ouverte : **aucune erreur ne doit apparaître**.

Pour l'équilibrage, faites jouer des bots (`src/game/bot.js`) sur plusieurs graines et donnez les taux de victoire par classe dans la note de mise à jour.

## 4. Écrire la note de mise à jour

Ajoutez **en haut** de [`NOTES_DE_MAJ.md`](../NOTES_DE_MAJ.md) une entrée qui suit le modèle du fichier :

- le statut **« À valider »** (seul le propriétaire le passe à « Validée — fusionnée » ou « Refusée ») ;
- la branche, la date et le résumé ;
- ce qui change pour le joueur, en langage simple ;
- ce qui change techniquement : fichiers, données, migrations ;
- comment cela a été testé : nombre de tests, bench, parties jouées, équilibrage ;
- les points d'attention : compatibilité des sauvegardes, ce qui n'a pas pu être testé.

Mettez aussi à jour le `README.md` si le joueur ou l'exploitant voit une différence, et `docs/tracabilite.md` / `docs/resultats.md` si le nombre de tests ou les mesures changent.

## 5. Committer et pousser la branche

```bash
git add <fichiers>          # jamais .env, node_modules, backups/, .claude/settings.local.json
git commit -m "feature(montures): ajoute les montures et leur écurie

Co-Authored-By: <votre attribution>"
git push -u origin feature/montures
```

- **Pas de `git push --force`** sur une branche partagée, et jamais sur `main`.
- **Pas de fusion vers `main`.** Vous pouvez ouvrir une pull request vers `main` si on vous le demande : sa description reprend l'entrée de `NOTES_DE_MAJ.md`.

## Interdits

- Committer des secrets : `.env`, jetons ngrok, mots de passe, clés JWT.
- Arrêter ou supprimer des conteneurs Docker que vous n'avez pas lancés. Le propriétaire a des piles `embers-*` et `dragon-dongeon-*` avec ses données. Pour vos tests, lancez un Redis jetable sous un nom à vous, sur un autre port (`docker run -d --rm --name test-redis-xyz -p 6391:6379 redis:7-alpine`), puis arrêtez-le à la fin.
- Renommer la base `embers`, la clé de stockage des touches, ou les identifiants existants (`id` d'objets, de monstres, de classes). Des sauvegardes existantes y font référence.
- Casser la compatibilité des anciennes sauvegardes sans migration.
