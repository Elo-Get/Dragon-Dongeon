# Dragon&Dongeon : instructions pour les agents

Lisez d'abord [`consignes/README.md`](consignes/README.md). Le dossier `consignes/` explique l'architecture, comment ajouter du contenu et les pièges connus.

Règles impératives (détail dans [`consignes/WORKFLOW.md`](consignes/WORKFLOW.md)) :

1. Travaillez sur une branche `feature/<nom>` (ou `fix/<nom>`), **jamais sur `main`**. Ne fusionnez pas, et ne faites pas de `push --force`.
2. Ajoutez une entrée **« À valider »** en haut de [`NOTES_DE_MAJ.md`](NOTES_DE_MAJ.md), en suivant le modèle.
3. `npm test` doit passer, et `npm run bench:tick` doit rester sous 5 ms au p99.
4. La simulation (`src/game/`) doit rester déterministe : pas de `Math.random()` ni de `Date.now()`.
5. Le contenu va dans `data/*.json`. Ne renommez pas les identifiants existants, car les sauvegardes y font référence.
6. Ne committez aucun secret (`.env`, jetons). N'arrêtez aucun conteneur Docker que vous n'avez pas lancé.
7. L'interface, les commentaires et les notes sont en français.
