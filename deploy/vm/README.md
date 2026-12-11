# Serveur permanent : démarrage au boot et mise à jour automatique

Le jeu tourne en continu sur une VM Ubuntu. Il est joignable de partout à une adresse ngrok qui ne change pas.
Chaque merge sur `main` est déployé automatiquement.

```
Internet ──https──▶ ngrok (domaine fixe) ──▶ nginx :8080 ──▶ app1 / app2 ──▶ MongoDB + Redis
                                               │
                                               └─ page de maintenance quand .runtime/maintenance.on existe
```

## Installation (une seule fois)

La configuration de déploiement doit déjà être sur la branche déployée (`main`). Ensuite, depuis un clone du dépôt sur la VM :

```bash
sudo bash deploy/vm/install.sh --domain distant-ladle-gradation.ngrok-free.dev
```

Le script :

1. installe Docker Engine et le plugin compose, puis ajoute l'utilisateur au groupe `docker` ;
2. clone le dépôt dans `/opt/dragon-dongeon`. C'est le clone de production : on n'y modifie rien à la main, il suit `origin/main` ;
3. crée `/opt/dragon-dongeon/.env` (mode 600). Le secret JWT et le mot de passe admin y sont générés, et le jeton ngrok y est repris de la configuration ngrok de l'utilisateur ;
4. installe et active trois unités systemd :

| Unité | Rôle |
|---|---|
| `dragon-dongeon.service` | lance `deploy/vm/boot.sh` au démarrage de la VM, sans attendre de session ouverte. Ordre de démarrage : nginx et ngrok d'abord (la page « Démarrage du serveur » est visible tout de suite), puis la base, l'image et les instances, puis un contrôle de santé |
| `dragon-dongeon-update.timer` | lance `dragon-dongeon-update.service` chaque minute (premier passage 2 minutes après le boot) |
| `dragon-dongeon-update.service` | lance `deploy/vm/update.sh` |

Options : `--branch <nom>` (branche suivie), `--dir <chemin>`, `--user <compte>`, `--repo <url>`.

## Mise à jour à chaque merge sur `main`

`update.sh` fait un `git fetch`. Si `origin/main` a avancé, il déroule les étapes suivantes, et la barre de progression s'affiche sur l'URL publique pendant tout ce temps :

1. sauvegarde MongoDB dans `backups/` (les 10 dernières sont gardées) ;
2. `git reset --hard origin/main` ;
3. `docker compose build` ;
4. `docker compose up -d`, puis rechargement de nginx ;
5. attente de `/health` à 200 sur les deux instances.

La barre avance selon la durée réelle de chaque étape lors du déploiement précédent. Les joueurs déjà en jeu basculent sur la page de maintenance en 10 secondes au plus (`public/js/maintenance-watch.js`). La page se recharge seule quand le jeu répond de nouveau.

En cas d'échec :

- **La construction échoue** : les conteneurs en service n'ont pas été touchés. Le code revient à la version précédente.
- **Les instances ne répondent pas** : retour automatique à la version précédente (reconstruction et redémarrage).
- Dans les deux cas, le commit fautif est noté dans `.runtime/failed_commit` et n'est pas retenté. Le commit suivant poussé sur `main` sera déployé normalement.
- Si la VM s'arrête pendant un déploiement, ou si un démarrage échoue, la minute suivante relance les services et lève la maintenance dès que le jeu répond.

## Exploitation

```bash
journalctl -u dragon-dongeon -u dragon-dongeon-update -f        # journaux de démarrage et de déploiement
systemctl status dragon-dongeon dragon-dongeon-update.timer
sudo systemctl start dragon-dongeon-update                       # vérifier GitHub tout de suite
cd /opt/dragon-dongeon && deploy/vm/update.sh --force            # redéployer (retente aussi un commit en échec)
cd /opt/dragon-dongeon && docker compose --profile public logs -f app1 ngrok
sudo systemctl stop dragon-dongeon.service                       # arrêter le jeu (redémarrera au prochain boot)
sudo systemctl disable --now dragon-dongeon-update.timer         # suspendre les mises à jour automatiques
```

Remarques :

- **Domaine ngrok** : le compte gratuit dispose d'un domaine fixe (`*.ngrok-free.dev`), épinglé par `NGROK_DOMAIN` dans `.env`. Au premier accès depuis un navigateur, ngrok affiche une page d'avertissement : il faut cliquer sur « Visit Site ». Les offres payantes la suppriment.
- **Ports** : seul nginx (8080) écoute sur le réseau local. MongoDB, Redis et les instances (3001/3002) n'écoutent que sur `127.0.0.1`.
- **Restauration d'une sauvegarde** : voir `scripts/restore.sh`. Les archives sont dans `/opt/dragon-dongeon/backups`.
