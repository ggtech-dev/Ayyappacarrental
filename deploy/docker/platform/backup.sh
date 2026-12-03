#!/usr/bin/env bash
# Nightly backup of EVERY app database in the postgres container + Ayyappa uploads. Keeps 14 days.
#   crontab:  30 2 * * * /opt/platform/backup.sh >> /var/log/platform-backup.log 2>&1
# Also copy /opt/platform/backups off this server regularly — a backup on the same disk is not enough.
set -euo pipefail
cd "$(dirname "$0")"
STAMP="$(date +%F_%H%M)"
mkdir -p backups
for DB in $(docker exec postgres psql -U postgres -Atc "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'"); do
  docker exec postgres pg_dump -U postgres -Fc -f "/backups/${DB}_${STAMP}.dump" "$DB"
  echo "$(date) db ok: ${DB}_${STAMP}.dump"
done
docker exec postgres pg_dumpall -U postgres --globals-only > "backups/globals_${STAMP}.sql"   # users/roles
if [ -d /opt/apps/ayyappa-car-rental/server/uploads ]; then
  tar -czf "backups/ayyappa_uploads_${STAMP}.tar.gz" -C /opt/apps/ayyappa-car-rental/server uploads
  echo "$(date) uploads ok"
fi
find backups -type f -mtime +14 -delete
