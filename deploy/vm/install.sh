#!/usr/bin/env bash
# Installation du serveur permanent Dragon&Dongeon sur une VM Ubuntu (à lancer une seule fois, avec sudo).
#   sudo bash deploy/vm/install.sh [options]
#     --user <nom>      compte qui fait tourner le jeu          (défaut : celui qui lance sudo)
#     --dir <chemin>    clone de production                     (défaut : /opt/dragon-dongeon)
#     --branch <nom>    branche déployée automatiquement        (défaut : main)
#     --domain <nom>    domaine ngrok fixe, ex. xxx.ngrok-free.dev (défaut : valeur déjà dans .env)
#     --repo <url>      dépôt git                               (défaut : origin du dépôt courant)
# Jeton ngrok : variable NGROK_AUTHTOKEN, sinon repris de la configuration ngrok de l'utilisateur.
# Ce que fait le script : installe Docker, clone le dépôt, crée .env (secrets générés),
# installe et active les services systemd (démarrage au boot + mise à jour chaque minute).
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "À lancer avec sudo : sudo bash $0 $*" >&2; exit 1; }

SRC_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RUN_USER="${SUDO_USER:-}"; APP_DIR=/opt/dragon-dongeon; BRANCH=main; DOMAIN=""; REPO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --user) RUN_USER="$2"; shift 2 ;;
    --dir) APP_DIR="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --domain) DOMAIN="${2#https://}"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    *) echo "Option inconnue : $1" >&2; exit 1 ;;
  esac
done
[ -n "$RUN_USER" ] && [ "$RUN_USER" != root ] || { echo "Précisez --user <compte non root>" >&2; exit 1; }
RUN_HOME="$(getent passwd "$RUN_USER" | cut -d: -f6)"
[ -n "$REPO" ] || REPO="$(git -C "$SRC_DIR" remote get-url origin)"
say() { printf '\e[34m▶\e[0m %s\n' "$*"; }
as_user() { sudo -u "$RUN_USER" -H "$@"; }

# ---------------------------------------------------------------- 1. Docker Engine + compose
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  say "Installation de Docker Engine (dépôt officiel Docker)"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker containerd
usermod -aG docker "$RUN_USER"
say "Docker $(docker --version | cut -d' ' -f3 | tr -d ,) prêt, $RUN_USER ajouté au groupe docker"

# ---------------------------------------------------------------- 2. clone de production
if [ ! -d "$APP_DIR/.git" ]; then
  say "Clonage de $REPO ($BRANCH) dans $APP_DIR"
  install -d -o "$RUN_USER" -g "$(id -gn "$RUN_USER")" "$APP_DIR"
  as_user git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
chown -R "$RUN_USER:" "$APP_DIR"
[ -x "$APP_DIR/deploy/vm/boot.sh" ] || {
  echo "deploy/vm/boot.sh est absent de la branche $BRANCH : fusionnez d'abord la configuration de déploiement." >&2; exit 1; }

# ---------------------------------------------------------------- 3. .env (secrets générés une seule fois)
cd "$APP_DIR"
[ -f .env ] || as_user cp .env.example .env
chmod 600 .env
get_env() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }
set_env() {
  local tmp; tmp="$(mktemp)"
  grep -v -E "^$1=" .env >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  cat "$tmp" >.env; rm -f "$tmp"
}
rand() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
[ -n "$(get_env JWT_SECRET)" ] || { set_env JWT_SECRET "$(rand 64)"; say "Secret JWT généré"; }
if [ -z "$(get_env ADMIN_PASSWORD)" ] || [ "$(get_env ADMIN_PASSWORD)" = admin12345 ]; then
  set_env ADMIN_PASSWORD "$(rand 16)"; say "Mot de passe administrateur généré (dans $APP_DIR/.env)"
fi
TOKEN="${NGROK_AUTHTOKEN:-$(get_env NGROK_AUTHTOKEN)}"
if [ -z "$TOKEN" ]; then
  for f in "$RUN_HOME"/snap/ngrok/current/.config/ngrok/ngrok.yml "$RUN_HOME"/.config/ngrok/ngrok.yml; do
    [ -f "$f" ] && TOKEN="$(sed -n 's/^[[:space:]]*authtoken:[[:space:]]*//p' "$f" | head -n1 | tr -d '"')" && [ -n "$TOKEN" ] && break
  done
fi
[ -n "$TOKEN" ] || { echo "Jeton ngrok introuvable : relancez avec NGROK_AUTHTOKEN=... sudo -E bash $0" >&2; exit 1; }
set_env NGROK_AUTHTOKEN "$TOKEN"
[ -n "$DOMAIN" ] && set_env NGROK_DOMAIN "$DOMAIN"
[ -n "$(get_env NGROK_DOMAIN)" ] || { echo "Domaine ngrok fixe requis : --domain xxx.ngrok-free.dev" >&2; exit 1; }
set_env DEPLOY_BRANCH "$BRANCH"
chown "$RUN_USER:" .env

# ---------------------------------------------------------------- 4. services systemd
say "Installation des services systemd"
for unit in dragon-dongeon.service dragon-dongeon-update.service dragon-dongeon-update.timer; do
  sed -e "s#@USER@#$RUN_USER#g" -e "s#@APP_DIR@#$APP_DIR#g" "deploy/vm/systemd/$unit" >"/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable dragon-dongeon.service dragon-dongeon-update.timer
say "Démarrage du jeu (première construction : quelques minutes)…"
systemctl restart dragon-dongeon.service
systemctl start dragon-dongeon-update.timer

echo
echo "  Dragon&Dongeon est en ligne : https://$(get_env NGROK_DOMAIN)"
echo "  En local                    : http://localhost:8080"
echo "  Admin                       : $(get_env ADMIN_PSEUDO) / mot de passe dans $APP_DIR/.env"
echo "  Journaux                    : journalctl -u dragon-dongeon -u dragon-dongeon-update -f"
