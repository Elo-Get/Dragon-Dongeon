# Consignes pour les agents (et les humains) qui font évoluer Dragon&Dongeon

Lisez ce dossier **avant** de toucher au code. Il résume ce qu'il faut savoir pour ajouter une fonctionnalité sans rien casser.

| Fichier | Contenu |
|---|---|
| [WORKFLOW.md](WORKFLOW.md) | **Obligatoire.** Branches `feature/…`, note de mise à jour, tests, ce qui est interdit. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Comment le jeu est construit : serveur autoritaire, simulation déterministe, client Canvas, stockage. |
| [AJOUTER_CONTENU.md](AJOUTER_CONTENU.md) | Recettes pas à pas : objet, objet unique, monstre, boss, biome, événement mystère, nœud de maîtrise, sort, classe. |
| [PIEGES.md](PIEGES.md) | Les erreurs déjà commises et comment les éviter. |

Et à la racine du projet :

- [`NOTES_DE_MAJ.md`](../NOTES_DE_MAJ.md) : le journal des mises à jour. **Chaque branche y ajoute son entrée.**
- [`README.md`](../README.md) : la documentation joueur et exploitation.
- [`docs/`](../docs) : architecture détaillée, décisions de conception, traçabilité des exigences, résultats de mesures.

## Le projet en 10 lignes

- Action-RPG 2D coopératif (1 à 4 joueurs) en navigateur, très inspiré de *Solo Leveling* : portails classés E→S, « [SYSTÈME] », boss rares à légendaires.
- Node.js ≥ 20, ES modules, **aucune étape de build** : le client est servi tel quel depuis `public/`.
- Serveur **autoritaire** : la simulation (`src/game/simulation.js`) tourne côté serveur à 20 Hz et est **déterministe** (graine + journal des entrées → même partie, rejouable avec `npm run replay`).
- Temps réel en Socket.IO, groupes et sessions dans Redis, comptes et sauvegardes dans MongoDB (ou en mémoire avec `STORAGE=memory`).
- **Tout le contenu est dans `data/*.json`**. Ajouter un monstre, un objet ou un boss ne demande presque jamais de code serveur. `src/game/gameData.js` valide ces fichiers au démarrage et refuse de lancer le serveur si quelque chose est incohérent.
- La progression long terme est dans `src/game/progression.js` : paliers, salles selon la taille du groupe, maîtrise, enchantement.
- Le client (`public/js/`) dessine tout au Canvas 2D, sans image : les sprites sont du code (`sprites.js`, `bestiary.js`, `itemIcons.js`).
- Tests : `npm test` (runner natif `node --test`). Performance : `npm run bench:tick` (objectif p99 < 5 ms par tick).
- Interface et commentaires **en français**.
- Le joueur cible est français, avec un clavier AZERTY : les touches sont stockées en codes physiques (`KeyW`) et affichées selon la disposition (`Z`).

## Démarrer en local

```bash
npm install
docker run -d --rm --name dd-dev-redis -p 6379:6379 redis:7-alpine   # Redis est obligatoire
npm run dev          # STORAGE=memory : pas besoin de Mongo, données perdues à l'arrêt
# → http://localhost:3000
npm test             # avant chaque commit
```

Pour la pile complète (Mongo + Redis + serveur), utilisez `docker compose up`. Pour un lien public ngrok, utilisez `npm run public` (voir README).
