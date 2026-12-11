#!/usr/bin/env sh
# Logical MongoDB backup of the docker-compose "mongo" service.
#   ./infrastructure/deployment/backup-mongo.sh [backup-dir]
# Produces <backup-dir>/shopsphere-<UTC timestamp>.archive.gz and keeps the newest $KEEP (default 14).
# Schedule with cron, e.g.:  0 2 * * * cd /opt/shopsphere-ai && ./infrastructure/deployment/backup-mongo.sh /var/backups/shopsphere
# For MongoDB Atlas use Atlas continuous backups instead (or run mongodump with the Atlas URI).
set -eu

BACKUP_DIR="${1:-./backups}"
KEEP="${KEEP:-14}"
DB_NAME="${DB_NAME:-shopsphere}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/shopsphere-$STAMP.archive.gz"

mkdir -p "$BACKUP_DIR"
docker compose exec -T mongo mongodump --db "$DB_NAME" --archive --gzip > "$FILE"
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"

# Retention
ls -1t "$BACKUP_DIR"/shopsphere-*.archive.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f

# Uploaded files (STORAGE_PROVIDER=local) live in the "uploads" volume; back them up too:
#   docker run --rm -v shopsphere_uploads:/data -v "$BACKUP_DIR":/backup alpine tar czf /backup/uploads-$STAMP.tgz -C /data .
