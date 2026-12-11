#!/usr/bin/env bash
# Fonctions communes aux scripts du serveur permanent (boot.sh, update.sh).
# L'état de maintenance est écrit dans .runtime/ (ignoré par git), monté en lecture seule dans nginx :
#   .runtime/maintenance.on   présent = nginx répond la page de maintenance à tout le monde
#   .runtime/status.json      progression lue par la page (deploy/maintenance/index.html)
#   .runtime/durations        durée de chaque étape au dernier passage (pour estimer la barre)
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME="$APP_DIR/.runtime"
cd "$APP_DIR"
mkdir -p "$RUNTIME" "$APP_DIR/backups"

env_get() { [ -f .env ] && grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }
BRANCH="$(env_get DEPLOY_BRANCH)"; BRANCH="${BRANCH:-main}"
# docker compose avec le commit courant exposé aux instances (/health → version)
dc() { APP_VERSION="$(git rev-parse --short HEAD)" docker compose --profile public "$@"; }

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }

# ---------------------------------------------------------------- verrou (un seul déploiement à la fois)
take_lock() { # $1 = -n (abandon si occupé) ou -w <secondes>
  exec 9>"$RUNTIME/deploy.lock"
  flock "$@" 9
}

# ---------------------------------------------------------------- progression
STEP_KEYS=(); STEP_LABELS=(); STEP_DEFAULT=()
M_KIND=""; M_STARTED=0; M_COMMIT=""; M_SUBJECT=""
CUR_STEP=0; CUR_STEP_START=0

plan_step() { STEP_KEYS+=("$1"); STEP_LABELS+=("$2"); STEP_DEFAULT+=("$3"); }

eta_of() { # durée mémorisée de l'étape, sinon valeur par défaut
  local key="$1" def="$2" v
  v="$(grep -E "^$key=" "$RUNTIME/durations" 2>/dev/null | tail -n1 | cut -d= -f2 || true)"
  [[ "$v" =~ ^[0-9]+$ ]] && [ "$v" -gt 0 ] && echo "$v" || echo "$def"
}

json_str() { # échappement JSON minimal
  local s="$1"
  s="${s//\\/\\\\}"; s="${s//\"/\\\"}"; s="${s//$'\n'/ }"; s="${s//$'\r'/ }"; s="${s//$'\t'/ }"
  printf '"%s"' "$s"
}

write_status() { # $1 = message d'erreur facultatif
  local err="${1:-}" total=0 before=0 i etas=() labels="" eta
  for i in "${!STEP_KEYS[@]}"; do
    eta="$(eta_of "${STEP_KEYS[$i]}" "${STEP_DEFAULT[$i]}")"; etas+=("$eta"); total=$((total + eta))
    labels+="${labels:+,}$(json_str "${STEP_LABELS[$i]}")"
  done
  for ((i = 0; i < CUR_STEP - 1; i++)); do before=$((before + etas[i])); done
  local cur_eta="${etas[$((CUR_STEP - 1))]:-1}"
  local p0=$((before * 100 / total)) p1=$(((before + cur_eta) * 100 / total))
  local tmp="$RUNTIME/status.json.tmp"
  cat >"$tmp" <<JSON
{"active":true,"kind":$(json_str "$M_KIND"),"step":$CUR_STEP,"total":${#STEP_KEYS[@]},
 "label":$(json_str "${STEP_LABELS[$((CUR_STEP - 1))]:-}"),"steps":[$labels],
 "percent_start":$p0,"percent_end":$p1,"step_started_at":$CUR_STEP_START,"step_eta":$cur_eta,
 "now":$(date +%s),"started_at":$M_STARTED,"target_commit":$(json_str "$M_COMMIT"),
 "target_subject":$(json_str "$M_SUBJECT"),"error":$(json_str "$err")}
JSON
  chmod 644 "$tmp"; mv -f "$tmp" "$RUNTIME/status.json"
}

record_duration() {
  [ "$CUR_STEP" -gt 0 ] || return 0
  local key="${STEP_KEYS[$((CUR_STEP - 1))]}" d=$(($(date +%s) - CUR_STEP_START)) tmp="$RUNTIME/durations.tmp"
  [ "$d" -gt 0 ] || d=1
  { grep -v -E "^$key=" "$RUNTIME/durations" 2>/dev/null || true; echo "$key=$d"; } >"$tmp"
  mv -f "$tmp" "$RUNTIME/durations"
}

begin_maintenance() { # $1 = update | boot | rollback, $2 = commit visé, $3 = titre du commit
  M_KIND="$1"; M_COMMIT="${2:-}"; M_SUBJECT="${3:-}"; M_STARTED=$(date +%s)
  CUR_STEP=1; CUR_STEP_START=$M_STARTED
  write_status
  touch "$RUNTIME/maintenance.on"
  log "Maintenance activée ($M_KIND ${M_COMMIT:0:7})"
}

step() { # $1 = clé de l'étape
  record_duration
  local i
  for i in "${!STEP_KEYS[@]}"; do [ "${STEP_KEYS[$i]}" = "$1" ] && CUR_STEP=$((i + 1)); done
  CUR_STEP_START=$(date +%s)
  write_status
  log "Étape $CUR_STEP/${#STEP_KEYS[@]} : ${STEP_LABELS[$((CUR_STEP - 1))]}"
}

end_maintenance() {
  record_duration
  rm -f "$RUNTIME/maintenance.on"
  printf '{"active":false,"finished_at":%s}\n' "$(date +%s)" >"$RUNTIME/status.json.tmp"
  chmod 644 "$RUNTIME/status.json.tmp"; mv -f "$RUNTIME/status.json.tmp" "$RUNTIME/status.json"
  STEP_KEYS=(); STEP_LABELS=(); STEP_DEFAULT=(); CUR_STEP=0
  log "Maintenance terminée"
}

# ---------------------------------------------------------------- services
wait_healthy() { # les deux instances doivent répondre 200 sur /health
  local timeout="${1:-180}" i ids restarts
  for ((i = 0; i < timeout; i += 3)); do
    if curl -fsS -m 2 http://127.0.0.1:3001/health >/dev/null 2>&1 &&
       curl -fsS -m 2 http://127.0.0.1:3002/health >/dev/null 2>&1; then return 0; fi
    # échec rapide : une instance qui plante au démarrage redémarre en boucle, inutile d'attendre
    ids="$(dc ps -a -q app1 app2 2>/dev/null || true)"
    if [ -n "$ids" ]; then
      restarts="$(docker inspect -f '{{.RestartCount}}' $ids 2>/dev/null | sort -n | tail -n1)"
      if [ "${restarts:-0}" -ge 3 ]; then log "Les instances redémarrent en boucle ($restarts redémarrages)"; return 1; fi
    fi
    sleep 3
  done
  return 1
}

start_front() { # nginx + tunnel ngrok d'abord : la page de maintenance est visible tout de suite
  dc up -d nginx ngrok
}

reload_nginx() { # prend en compte un nginx.conf modifié (la config précédente reste si la nouvelle est invalide)
  dc exec -T nginx nginx -c /etc/nginx/deploy/nginx.conf -s reload || log "Rechargement nginx impossible"
}

backup_db() { # sauvegarde MongoDB avant mise à jour, on garde les 10 dernières
  dc exec -T mongo bash /scripts/backup.sh embers /backups || return 1
  dc exec -T mongo sh -c 'ls -1t /backups/*.archive.gz 2>/dev/null | tail -n +11 | xargs -r rm -f' || true
}
