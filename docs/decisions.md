# Décisions d'interprétation

Le document de règles et le cahier des exigences laissent quelques points ouverts. Voici ce qui a été retenu, et pourquoi. Tous les chiffres restent modifiables dans `data/*.json`.

## Règles du jeu

| Point ouvert | Choix retenu |
|---|---|
| « Personnage persistant » et choix de classe à chaque partie | Un compte possède **un personnage par classe** (XP, niveau, équipement propres). La monnaie et l'inventaire (30 emplacements) sont communs au compte. C'est cohérent avec un marchand qui vend les objets de toutes les classes et avec le refus d'équiper un objet d'une autre classe (UC-06). |
| Équipement de départ | Chaque personnage commence avec l'arme et l'armure communes de sa classe, plus 100 or et 3 potions (`rules.starter`). Sans cela, un niveau 1 n'a pas d'arme. |
| Taille du groupe | **1 à 4 joueurs** (PDF section 10). Le cahier dit « 2 à 4 » (EF-09, UC-02) : on peut jouer seul en lançant un groupe d'un joueur. |
| Arrondi des bonus d'objets rares | Valeurs du catalogue reprises telles quelles (ex. Bâton de cristal Att. +8, Cuir renforcé PV +23). |
| « Valeur de rachat » (inventaire plein) | Même valeur que la vente au marchand : 40 % de la valeur, arrondi inférieur. |
| Garantie « au moins un rare » après le boss | Si les 3 tirages ne contiennent aucun équipement rare ou mieux, le 3e objet est remplacé par un équipement tiré parmi les raretés rare à légendaire, selon leurs poids relatifs. Un consommable ne compte pas. |
| `multiplicateurButinRare` | Multiplie les chances rare, épique et légendaire ; le commun prend le reste. Au-delà de 100 %, les chances rare+ sont renormalisées et le commun tombe à 0. |
| XP et monnaie des ennemis en coopération | Chaque joueur reçoit l'XP et la monnaie de **chaque** ennemi vaincu (« récompenses individuelles »). Le compteur d'ennemis vaincus, lui, est personnel (dernier coup porté), pour le score. |
| Montée de niveau en cours de partie | L'XP est acquise en fin de salle. Les nouvelles statistiques s'appliquent au début de la salle suivante, en gardant la proportion de PV. |
| Élixir de force | +25 % sur l'attaque totale (classe + équipement). Pas de délai ; une nouvelle prise relance les 15 s. |
| Pluie de flèches | ×1,2 **par impact** ; 3 impacts à 0, 1 et 2 s ; point visé ramené à 8 cases maximum. |
| Boule de feu | Explose au contact d'un ennemi, d'un obstacle ou au point visé (7 cases maximum), rayon 2. |
| Tir précis | Flèche perforante : ×2 sur chaque ennemi traversé, portée 9. |
| Attaque de base du guerrier | Frappe l'ennemi le plus proche dans un arc de 120° devant lui, portée 1,5. |
| Cri de guerre | Réduction de 30 % appliquée après la formule de dégâts (minimum 1). |
| Bouclier arcanique | Absorbe d'abord les dégâts subis, jusqu'à 25 % des PV max, pendant 6 s. |
| Prêtre des cendres | Soigne 15 % des PV max **de l'allié soigné**. S'il n'y a aucun blessé, il tire un projectile faible (attaque 6) au lieu de rester inactif. Il garde ses distances (5 cases). |
| Invocations du boss | 2 Brûlegriffes toutes les 15 s en phase 2. Facteur de difficulté de la salle du boss (×2,2), coopération comprise. Ils rapportent XP et or et disparaissent à la mort du boss. |
| Salve de braises en phase 2 | Les règles ne la listent pas en phase 2 : la phase 2 enchaîne charge (4 s), nova (8 s) et invocation (15 s). |
| Passage de la porte | La salle suivante démarre quand tous les joueurs vivants et connectés sont devant la porte, ou au bout de 15 s. |
| Joueur hors combat | Aucune action possible ; il revient au début de la salle suivante avec 50 % de ses PV max et reçoit les gains de la salle. |
| Échec | Les gains de la salle en cours sont perdus. Ceux des salles terminées, déjà sauvegardés, sont conservés. Les consommables utilisés restent décomptés. |
| Score d'un joueur retiré (déconnexion > 60 s) | Il est calculé à la fin de la partie avec les valeurs collectives. Un score nul n'est pas envoyé au classement. |

## Exigences

| Exigence | Choix |
|---|---|
| EF-21 « limitation de débit partagée » | Compteurs dans Redis, communs à toutes les instances (scripts Lua atomiques). Chat : fenêtre glissante exacte. Entrées : fenêtre fixe d'1 s. |
| EF-19 « jeton révoqué refusé en moins de 1 s » | Le jeton JWT porte un identifiant de session. La session est vérifiée dans Redis **à chaque requête**, et la suspension coupe immédiatement les sockets sur toutes les instances. Mesuré : 4 à 5 ms. |
| EF-20 « une seule session active » | Une connexion REST est refusée si le compte est déjà présent. Une reconnexion Socket.IO avec la **même** session remplace l'ancien onglet, ce qui permet de recharger la page en jeu. |
| ENF-07 « transaction multi-documents » | Achat et vente : mise à jour du joueur (avec contrôle de version) + écriture du journal `merchantLogs` dans une transaction MongoDB. Un conflit de version annule tout. |
| UC-09 « conflit de version à la sauvegarde » | Relecture et nouvelle application, jusqu'à 5 fois, puis alerte `SAVE_CONFLICT` dans les journaux et mise en file. |
| UC-14 « Enregistrer une partie » (sans exigence liée) | Graine + paramètres d'équilibrage + état initial des joueurs + entrées horodatées, dans `gameRecords` (TTL 30 jours, ENF-08). `node scripts/replay.js <id>` rejoue la partie et vérifie qu'on obtient le même résultat, ce qui détecte une partie falsifiée. |
| EF-02 « supprimer son compte » | Confirmation par mot de passe + saisie de « SUPPRIMER ». Le profil, les messages et le journal marchand sont effacés ; le joueur est retiré des résumés de parties et des classements ; il est anonymisé dans les enregistrements de rejeu. |
| Marchand « hors partie » | Inventaire, équipement et marchand sont refusés pendant une partie (409). |

## Corrections suggérées pour le cahier des exigences

- Feuille *Synthèse* : `Durée totale estimée` pointe vers une feuille *Planning* absente (`#REF!`). La formule des cas d'utilisation compte `A5:A17` alors qu'elle devrait compter `A5:A18` (UC-14 est oublié).
- UC-14 : ajouter une exigence liée, par exemple « EF-22 Enregistrer et rejouer une partie (graine + entrées) ».
- EF-09 et UC-02 : « 2 à 4 joueurs » contredit le PDF (« 1 à 4 »).
- Textes tronqués à compléter (le nom de la technologie a sauté) :
  - EF-17 : « servis par Redis et reconstructibles depuis MongoDB »
  - UC-13 : « crée une session Redis »
  - ENF-18 : « classements reconstruits depuis MongoDB ; panne des bases sans perte de progression »
- ENF-17 : faute de frappe « plueieurs ».
- PDF : « DUGUESCLN » (titre) et « Dugueslin » (section 1).
