#!/usr/bin/env bash
# Démarrage du jeu au boot de la VM (service systemd dragon-dongeon.service).
# Affiche la page de maintenance « Démarrage du serveur » sur l'URL publique pendant que
# la base, l'image et les instances démarrent. Idempotent : peut être relancé à tout moment.
source "$(dirname "$0")/lib.sh"

take_lock -w 3600
[ -f .env ] || { log "Fichier .env absent : lancez d'abord deploy/vm/install.sh"; exit 1; }

plan_step db     "Démarrage de la base de données" 20
plan_step build  "Construction de l'image du jeu"  15
plan_step start  "Démarrage des instances du jeu"  10
plan_step health "Vérification du serveur"         10

begin_maintenance boot "$(git rev-parse HEAD)" "$(git log -1 --format=%s)"
start_front

step db
"${COMPOSE[@]}" up -d --wait mongo redis

step build
"${COMPOSE[@]}" build --quiet

step start
"${COMPOSE[@]}" up -d --remove-orphans
reload_nginx

step health
if ! wait_healthy 240; then
  write_status "Le serveur ne répond pas : consultez « docker compose logs app1 »."
  log "Échec : les instances ne répondent pas"
  exit 1
fi
end_maintenance
log "Dragon&Dongeon est en ligne : $(env_get NGROK_DOMAIN)"
