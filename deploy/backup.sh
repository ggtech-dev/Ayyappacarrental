#!/usr/bin/env bash
# Daily backup of the database + uploaded files. Keeps the last 14 days.
#   crontab -e  ->  30 2 * * * /var/www/ayyappa-car-rental/deploy/backup.sh >> /var/log/ayyappa-backup.log 2>&1
# Copy the backups folder off the server too (Google Drive / another machine) — a backup on the same disk is not enough.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$APP_DIR/backups"
STAMP="$(date +%F_%H%M)"
mkdir -p "$OUT"
set -a; . "$APP_DIR/server/.env"; set +a
PGPASSWORD="$PGPASSWORD" pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Fc -f "$OUT/db_$STAMP.dump"
tar -czf "$OUT/uploads_$STAMP.tar.gz" -C "$APP_DIR/server" uploads
find "$OUT" -type f -mtime +14 -delete
echo "$(date) backup ok: db_$STAMP.dump uploads_$STAMP.tar.gz"
