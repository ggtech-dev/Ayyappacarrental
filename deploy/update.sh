#!/usr/bin/env bash
# Pull the latest code, rebuild both sites and restart the API. Run on the server:  ./deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
(cd server && npm ci --omit=dev)
(cd user && npm ci && npm run build)
(cd admin && npm ci && npm run build)
pm2 restart ayyappa-car-rental --update-env 2>/dev/null || pm2 start deploy/ecosystem.config.cjs   # migrations run automatically on start
pm2 status ayyappa-car-rental
