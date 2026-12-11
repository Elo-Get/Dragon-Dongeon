#!/usr/bin/env bash
# ENF-09 : sauvegarde MongoDB (mongodump) avec mesure de la durée.
# Usage : MONGO_URL="mongodb://localhost:27017/?replicaSet=rs0" ./scripts/backup.sh [base=embers] [dossier=backups]
# Avec Docker : docker compose exec mongo bash /scripts/backup.sh embers /backups
set -euo pipefail
DB="${1:-embers}"
DIR="${2:-backups}"
URL="${MONGO_URL:-mongodb://localhost:27017/?replicaSet=rs0}"
mkdir -p "$DIR"
FILE="$DIR/${DB}-$(date +%Y%m%d-%H%M%S).archive.gz"
START=$(date +%s.%N)
mongodump --uri="$URL" --db="$DB" --archive="$FILE" --gzip
END=$(date +%s.%N)
SIZE=$(du -h "$FILE" | cut -f1)
printf "Sauvegarde : %s (%s) en %s s\n" "$FILE" "$SIZE" "$(awk "BEGIN{printf \"%.1f\", $END-$START}")"
echo "$FILE" > "$DIR/LATEST"
