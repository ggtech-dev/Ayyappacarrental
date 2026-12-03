#!/usr/bin/env bash
# Renews any certificate close to expiry, then reloads Nginx.
#   crontab:  0 3 * * 1 /opt/platform/renew-certs.sh >> /var/log/platform-certs.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
docker compose run --rm certbot renew --webroot -w /var/www/certbot --quiet
docker exec nginx nginx -s reload
echo "$(date) certificates checked"
