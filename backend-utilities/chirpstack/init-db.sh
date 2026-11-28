#!/bin/sh
# สร้าง role / database ของ ChirpStack ใน utilities-db (รันซ้ำได้ ไม่ทับข้อมูลเดิม)
#   ใช้ superuser ของ utilities-db (POSTGRES_USER) — ChirpStack v4 ต้องมี extension pg_trgm
set -eu

: "${CHIRPSTACK_DB_PASSWORD:?ต้องตั้ง CHIRPSTACK_DB_PASSWORD ใน .env}"
DB_USER="${CHIRPSTACK_DB_USER:-chirpstack}"
DB_NAME="${CHIRPSTACK_DB_NAME:-chirpstack}"
export PGPASSWORD="$POSTGRES_PASSWORD"
PSQL="psql -h utilities-db -U $POSTGRES_USER -v ON_ERROR_STOP=1 -q"

$PSQL -d "$POSTGRES_DB" \
  -v u="$DB_USER" -v p="$CHIRPSTACK_DB_PASSWORD" -v d="$DB_NAME" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'u', :'p')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'u') \gexec
SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', :'u', :'p') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'d', :'u')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'d') \gexec
SQL

$PSQL -d "$DB_NAME" -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm;'
echo "chirpstack database ready: $DB_NAME (owner $DB_USER)"
