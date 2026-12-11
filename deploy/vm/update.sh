#!/usr/bin/env bash
# Mise à jour automatique (timer systemd dragon-dongeon-update.timer, toutes les minutes).
# Si origin/<DEPLOY_BRANCH> (main par défaut) a avancé : page de maintenance avec progression,
# sauvegarde MongoDB, pull, reconstruction, redémarrage, contrôle de santé.
# En cas d'échec : retour automatique à la version précédente et commit mis de côté
# (il ne sera pas retenté ; le prochain commit poussé sur la branche le sera).
#   deploy/vm/update.sh           vérifie et déploie s'il y a du nouveau
#   deploy/vm/update.sh --force   redéploie même sans nouveau commit (et retente un commit en échec)
source "$(dirname "$0")/lib.sh"

FORCE=0; [ "${1:-}" = "--force" ] && FORCE=1
take_lock -n || exit 0   # un démarrage ou un déploiement est déjà en cours

# ---- auto-réparation : maintenance restée active (VM coupée en plein déploiement, démarrage raté…)
if [ -f "$RUNTIME/maintenance.on" ] && [ "$FORCE" = 0 ]; then
  log "Maintenance restée active : tentative de remise en route"
  "${COMPOSE[@]}" up -d --remove-orphans || true
  if wait_healthy 120; then end_maintenance; else log "Toujours indisponible, nouvel essai à la prochaine minute"; exit 1; fi
fi

git fetch --quiet origin "$BRANCH" || { log "git fetch impossible (réseau ?)"; exit 0; }
CURRENT="$(git rev-parse HEAD)"
TARGET="$(git rev-parse "origin/$BRANCH")"
FAILED="$(cat "$RUNTIME/failed_commit" 2>/dev/null || true)"

if [ "$FORCE" = 0 ]; then
  [ "$CURRENT" = "$TARGET" ] && exit 0
  [ "$TARGET" = "$FAILED" ] && exit 0
fi
SUBJECT="$(git log -1 --format=%s "$TARGET")"
log "Nouvelle version ${TARGET:0:7} « $SUBJECT » (actuelle ${CURRENT:0:7})"

plan_step backup "Sauvegarde de la base de données"   5
plan_step pull   "Récupération de la nouvelle version" 3
plan_step build  "Construction de l'image du jeu"     90
plan_step start  "Redémarrage des instances du jeu"   15
plan_step health "Vérification du serveur"            10

begin_maintenance update "$TARGET" "$SUBJECT"

step backup
backup_db || log "Sauvegarde impossible (on continue)"

step pull
git reset --hard --quiet "$TARGET"

step build
if ! "${COMPOSE[@]}" build --quiet; then
  # les conteneurs en service n'ont pas été touchés : on revient simplement au code précédent
  write_status "La construction a échoué : la version précédente reste en ligne."
  log "Échec de la construction de ${TARGET:0:7}, retour à ${CURRENT:0:7}"
  git reset --hard --quiet "$CURRENT"
  echo "$TARGET" >"$RUNTIME/failed_commit"
  sleep 5; end_maintenance; exit 1
fi

step start
"${COMPOSE[@]}" up -d --remove-orphans
reload_nginx

step health
if wait_healthy 180; then
  rm -f "$RUNTIME/failed_commit"
  end_maintenance
  log "Version ${TARGET:0:7} en ligne"
  exit 0
fi

# ---- rollback
log "La version ${TARGET:0:7} ne répond pas : retour à ${CURRENT:0:7}"
echo "$TARGET" >"$RUNTIME/failed_commit"
write_status "La nouvelle version ne répond pas : retour à la version précédente…"
sleep 3
STEP_KEYS=(); STEP_LABELS=(); STEP_DEFAULT=()
plan_step rb_pull   "Retour au code précédent"           3
plan_step rb_build  "Reconstruction de l'image"          30
plan_step rb_start  "Redémarrage des instances du jeu"   15
plan_step rb_health "Vérification du serveur"            10
begin_maintenance rollback "$CURRENT" "$(git log -1 --format=%s "$CURRENT")"
git reset --hard --quiet "$CURRENT"
step rb_build;  "${COMPOSE[@]}" build --quiet
step rb_start;  "${COMPOSE[@]}" up -d --remove-orphans; reload_nginx
step rb_health
if wait_healthy 180; then end_maintenance; log "Version précédente ${CURRENT:0:7} rétablie"; exit 1; fi
write_status "Le serveur ne redémarre pas : intervention nécessaire (journalctl -u dragon-dongeon-update)."
exit 1
