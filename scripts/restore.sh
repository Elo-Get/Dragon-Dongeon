#!/usr/bin/env bash
# ENF-09 : restauration testée (mongorestore) avec mesure de la durée, puis contrôle du nombre de documents.
# Usage : MONGO_URL=... ./scripts/restore.sh [archive=$BACKUP_DIR/LATEST] [base cible=embers_restore]
# Avec Docker : docker compose exec -e BACKUP_DIR=/backups mongo bash /scripts/restore.sh
# Par défaut on restaure dans une AUTRE base (embers_restore) pour vérifier sans écraser la production.
set -euo pipefail
BACKUP_DIR="${BACKUP_DIR:-backups}"
ARCHIVE="${1:-$(cat "$BACKUP_DIR/LATEST")}"
TARGET="${2:-embers_restore}"
URL="${MONGO_URL:-mongodb://localhost:27017/?replicaSet=rs0}"
SOURCE_DB=$(basename "$ARCHIVE" | sed -E 's/-[0-9]{8}-[0-9]{6}\.archive\.gz$//')
START=$(date +%s.%N)
mongorestore --uri="$URL" --archive="$ARCHIVE" --gzip --drop \
  --nsFrom="${SOURCE_DB}.*" --nsTo="${TARGET}.*"
END=$(date +%s.%N)
printf "Restauration de %s dans %s en %s s\n" "$ARCHIVE" "$TARGET" "$(awk "BEGIN{printf \"%.1f\", $END-$START}")"
mongosh "$URL" --quiet --eval "
  const s = db.getSiblingDB('${SOURCE_DB}'), t = db.getSiblingDB('${TARGET}');
  for (const c of ['players','games','gameRecords','chat','merchantLogs','settings']) {
    const a = s[c].estimatedDocumentCount(), b = t[c].estimatedDocumentCount();
    print(c.padEnd(14), 'source', a, '· restaurée', b, a === b ? 'OK' : 'ÉCART');
  }"
