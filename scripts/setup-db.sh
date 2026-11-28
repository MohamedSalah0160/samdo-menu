#!/usr/bin/env bash
# One-time: create samdo_app role + samdo_db database, apply schema, write .env (PG part).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env already exists, not touching it"; exit 0; fi
PGPW="$(openssl rand -hex 16)"
su postgres -c "psql -v ON_ERROR_STOP=1 -c \"CREATE USER samdo_app WITH PASSWORD '$PGPW';\""
su postgres -c "psql -v ON_ERROR_STOP=1 -c 'CREATE DATABASE samdo_db OWNER samdo_app;'"
su postgres -c "psql -d samdo_db -v ON_ERROR_STOP=1 -f schema.sql"
su postgres -c "psql -d samdo_db -v ON_ERROR_STOP=1 -c 'ALTER TABLE menu_data OWNER TO samdo_app;'"
cat > .env <<ENVEOF
PORT=3006
PGHOST=127.0.0.1
PGPORT=5432
PGUSER=samdo_app
PGPASSWORD=$PGPW
PGDATABASE=samdo_db
ENVEOF
chmod 600 .env
echo "DB ready: samdo_db + samdo_app created, schema applied, .env written"
