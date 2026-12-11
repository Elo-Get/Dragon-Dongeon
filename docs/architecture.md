# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph Clients
    B1[Navigateur<br/>Canvas 2D]
    B2[Navigateur]
  end
  N[nginx<br/>répartiteur WebSocket]
  subgraph Instances Node.js
    A1[app1<br/>Express + Socket.IO<br/>simulations en mémoire]
    A2[app2<br/>Express + Socket.IO<br/>simulations en mémoire]
  end
  R[(Redis<br/>sessions · présence · groupes<br/>limitation de débit · classements<br/>pub/sub + adaptateur Socket.IO)]
  M[(MongoDB replica set<br/>joueurs · parties · chat<br/>journal marchand · équilibrage)]
  B1 -- REST + WebSocket --> N
  B2 -- REST + WebSocket --> N
  N --> A1
  N --> A2
  A1 <--> R
  A2 <--> R
  A1 <--> M
  A2 <--> M
```

## Principes

| Principe | Mise en œuvre |
|---|---|
| Serveur autoritaire | Le client n'envoie que des **intentions** (`move`, `aim`, `attack`, `skill`, `use`). Positions, dégâts, XP, butin et monnaie sont calculés par `src/game/simulation.js`. |
| Pas fixe, 20 Hz | Une boucle par partie (`GameManager#schedule`) avec rattrapage de dérive ; l'état est diffusé à chaque tick (`game:state`, envoi `volatile`). |
| Déterminisme | Tout l'aléatoire vient d'un générateur à graine (`rng.js`). Graine + entrées horodatées par n° de tick ⇒ partie rejouable à l'identique (`replay.js`, UC-14). |
| État en mémoire | Une partie en cours vit dans la mémoire de l'instance hôte ; la base n'est écrite qu'**en fin de salle et en fin de partie** (EF-16). |
| Données hors code | Règles chiffrées dans `data/*.json`, chargées et validées au démarrage (section 13). Paramètres d'équilibrage en base, rechargés toutes les 60 s (EF-18). |

## Déroulement d'une partie

```mermaid
sequenceDiagram
  participant C as Clients
  participant I as Instance du chef (hôte)
  participant J as Autre instance
  participant R as Redis
  participant M as MongoDB
  C->>I: party:launch
  I->>M: lecture des personnages
  I->>R: registre game:{id} (hôte), statut du groupe
  I-->>C: game:start (salle 1)
  loop 20 fois par seconde
    C->>J: game:input (joueur connecté à J)
    J->>R: limitation de débit partagée
    J->>R: PUBLISH instance:{hôte}
    R->>I: intention relayée
    I->>I: step() de la simulation
    I-->>C: game:state (adaptateur Redis → toutes instances)
  end
  I->>M: fin de salle : sauvegarde (verrouillage optimiste)
  I->>M: fin de partie : résumé + enregistrement de rejeu
  I->>R: classements (ZADD GT)
```

## Distribution sur plusieurs instances (ENF-17)

- **Connexions** : le client n'utilise que le transport WebSocket ; nginx répartit (`least_conn`) sans sessions collantes.
- **Salles Socket.IO partagées** : `@socket.io/redis-adapter` diffuse `game:state`, `party:update`, `chat:message` à toutes les instances.
- **Hébergement d'une partie** : l'instance qui reçoit `party:launch` héberge la simulation. Elle s'inscrit dans `game:{id}` (TTL 30 s rafraîchi toutes les 10 s).
- **Routage des intentions** : une instance qui reçoit une entrée pour une partie hébergée ailleurs la publie sur le canal `instance:{hôte}`.
- **Panne d'une instance** : la clé `game:{id}` expire ; les joueurs ne restent pas bloqués « en partie ». Leur progression est sauvegardée jusqu'à la dernière salle terminée.

## Résilience (ENF-18)

| Panne | Effet | Mécanisme |
|---|---|---|
| MongoDB indisponible | Les parties continuent | Les sauvegardes sont mises en file dans Redis (`pending:saves`), ou en mémoire si Redis est aussi tombé. Elles sont rejouées toutes les 5 s. Le `saveId` rend l'application idempotente : aucune progression perdue, aucun gain en double. |
| Redis vidé ou remplacé | Sessions à rouvrir | Les classements sont reconstruits depuis MongoDB : automatiquement au démarrage s'ils manquent, sinon par l'admin ou par `npm run rebuild:leaderboards`. |
| Instance arrêtée | Ses parties en cours s'arrêtent | Les gains des salles déjà terminées sont en base. Les autres instances continuent de servir. |

## Arborescence

```
data/                 règles du jeu (classes, ennemis, objets, règles, équilibrage par défaut)
src/game/             moteur pur, sans E/S : simulation, donjon, combat, butin, joueur, rejeu, bot
src/repo/             persistance : MongoRepo (production) et MemoryRepo (démo/tests), même interface
src/redis/            sessions/présence, limitation de débit, groupes, classements, registre des parties
src/services/         authentification, joueurs/marchand, sauvegarde, équilibrage, gestion des parties, validation
src/http/app.js       API REST
src/sockets/index.js  temps réel
public/               client navigateur (HTML/CSS/JS, Canvas)
scripts/              mesures, tests de charge, volumétrie, sauvegarde/restauration, rejeu, admin
test/                 tests automatisés (node:test)
```
