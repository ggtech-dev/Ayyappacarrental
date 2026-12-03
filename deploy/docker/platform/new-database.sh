#!/usr/bin/env bash
# Creates a separate database + login for an app inside the shared PostgreSQL 18 container.
#   ./new-database.sh <database_name> <user_name> '<password>'
#   e.g. ./new-database.sh car_rental_database car_rental 'S0me-Strong-Pass'
# Each app only gets rights on its own database. Use the container name "postgres" as PGHOST in the app.
set -euo pipefail
DB="${1:?database name}"; USER_NAME="${2:?user name}"; PASS="${3:?password}"
docker exec -i postgres psql -U postgres -v ON_ERROR_STOP=1 \
  -v db="$DB" -v usr="$USER_NAME" -v pw="$PASS" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'usr', :'pw') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'usr') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db') \gexec
SQL
echo "Created database '$DB' owned by '$USER_NAME'."
