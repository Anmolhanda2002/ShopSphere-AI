#!/usr/bin/env sh
# Restores a backup created by backup-mongo.sh into the docker-compose "mongo" service.
#   ./infrastructure/deployment/restore-mongo.sh ./backups/shopsphere-20260101T020000Z.archive.gz
# WARNING: --drop replaces the existing collections of the database.
set -eu

FILE="${1:?usage: restore-mongo.sh <archive.gz>}"
DB_NAME="${DB_NAME:-shopsphere}"

printf 'This will DROP and restore database "%s" from %s. Type "yes" to continue: ' "$DB_NAME" "$FILE"
read -r answer
[ "$answer" = "yes" ] || { echo "Aborted."; exit 1; }

docker compose exec -T mongo mongorestore --archive --gzip --drop --nsInclude="$DB_NAME.*" < "$FILE"
echo "Restore complete. Restart the API so caches are rebuilt: docker compose restart backend"
