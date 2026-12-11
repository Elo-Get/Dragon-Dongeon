#!/usr/bin/env bash
# Dragon&Dongeon — démarrage complet + lien public ngrok à partager.
#   ./scripts/start-public.sh          lance (ou relance) tout et affiche le lien
#   ./scripts/start-public.sh --stop   arrête tout
# Prérequis : Docker (avec docker compose) et un jeton ngrok gratuit (demandé au premier lancement).
set -euo pipefail
cd "$(dirname "$0")/.."

BOLD=$'\e[1m'; RED=$'\e[31m'; BLUE=$'\e[34m'; MAG=$'\e[35m'; RESET=$'\e[0m'
say() { printf '%s\n' "${BLUE}▶${RESET} $*"; }
die() { printf '%s\n' "${RED}✖ $*${RESET}" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker est introuvable : installez Docker Desktop (https://www.docker.com/)."
docker info >/dev/null 2>&1 || die "Docker ne répond pas : démarrez Docker Desktop puis relancez ce script."
docker compose version >/dev/null 2>&1 || die "« docker compose » est introuvable (Docker Compose v2 requis)."

if [ "${1:-}" = "--stop" ]; then
  docker compose --profile public down
  rm -f public-url.txt
  say "Dragon&Dongeon est arrêté."
  exit 0
fi

# ---- .env : créé au besoin, secrets générés automatiquement
[ -f .env ] || { cp .env.example .env; say "Fichier .env créé à partir de .env.example"; }
get_env() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }
set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  grep -v -E "^$key=" .env > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  mv "$tmp" .env
}
rand() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }

# un serveur exposé sur Internet ne doit jamais garder le secret JWT ni le mot de passe admin par défaut
if [ -z "$(get_env JWT_SECRET)" ]; then set_env JWT_SECRET "$(rand 64)"; say "Secret JWT généré"; fi
if [ -z "$(get_env ADMIN_PASSWORD)" ] || [ "$(get_env ADMIN_PASSWORD)" = "admin12345" ]; then
  set_env ADMIN_PASSWORD "$(rand 16)"; say "Mot de passe administrateur généré (voir .env)"
fi

TOKEN="${NGROK_AUTHTOKEN:-$(get_env NGROK_AUTHTOKEN)}"
if [ -z "$TOKEN" ]; then
  echo
  echo "${BOLD}Un jeton ngrok (gratuit) est nécessaire pour obtenir un lien public.${RESET}"
  echo "  1. Créez un compte : https://dashboard.ngrok.com/signup"
  echo "  2. Copiez votre jeton : https://dashboard.ngrok.com/get-started/your-authtoken"
  read -r -s -p "Collez votre jeton ngrok puis Entrée : " TOKEN; echo
  [ -n "$TOKEN" ] || die "Aucun jeton saisi."
  set_env NGROK_AUTHTOKEN "$TOKEN"
  say "Jeton enregistré dans .env (fichier ignoré par git)"
fi
export NGROK_AUTHTOKEN="$TOKEN"

# ---- démarrage
say "Construction et démarrage des conteneurs (la première fois peut prendre quelques minutes)…"
docker compose --profile public up -d --build

say "Attente du serveur de jeu…"
for i in $(seq 1 90); do
  if curl -fsS http://localhost:8080/health >/dev/null 2>&1; then break; fi
  [ "$i" -eq 90 ] && die "Le serveur ne répond pas. Journaux : docker compose logs app1"
  sleep 2
done

say "Ouverture du tunnel ngrok…"
URL=""
for i in $(seq 1 60); do
  URL="$(curl -fsS http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -o '"public_url":"https://[^"]*' | head -n1 | cut -d'"' -f4 || true)"
  [ -n "$URL" ] && break
  sleep 2
done
[ -n "$URL" ] || die "Lien ngrok introuvable. Vérifiez le jeton : docker compose logs ngrok"

echo "$URL" > public-url.txt
if command -v pbcopy >/dev/null 2>&1; then printf '%s' "$URL" | pbcopy; COPIED=" (copié dans le presse-papiers)";
elif command -v xclip >/dev/null 2>&1; then printf '%s' "$URL" | xclip -selection clipboard; COPIED=" (copié dans le presse-papiers)";
else COPIED=""; fi

echo
echo "${MAG}╔══════════════════════════════════════════════════════════════╗${RESET}"
echo "${MAG}║${RESET}  ${BOLD}Dragon&Dongeon est en ligne !${RESET}"
echo "${MAG}║${RESET}  Lien à partager : ${BOLD}${RED}${URL}${RESET}${COPIED}"
echo "${MAG}║${RESET}  En local        : http://localhost:8080"
echo "${MAG}║${RESET}  Admin           : $(get_env ADMIN_PSEUDO) / mot de passe dans .env"
echo "${MAG}║${RESET}  Arrêter         : ./scripts/start-public.sh --stop"
echo "${MAG}╚══════════════════════════════════════════════════════════════╝${RESET}"
echo "(lien aussi écrit dans public-url.txt ; ngrok affiche une page d'avertissement au premier accès : cliquer sur « Visit Site »)"
