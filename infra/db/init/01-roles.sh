#!/bin/sh
# First-boot bootstrap (runs once, as the superuser, inside the postgres container).
# Creates least-privilege roles; after this the superuser is never used by services.
set -eu
: "${POSTGRES_DB:?}" "${ENGINE_DB_USER:?}" "${ENGINE_DB_PASSWORD:?}" "${WEB_DB_USER:?}" "${WEB_DB_PASSWORD:?}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" \
  -v engine_user="$ENGINE_DB_USER" -v engine_pw="$ENGINE_DB_PASSWORD" \
  -v web_user="$WEB_DB_USER" -v web_pw="$WEB_DB_PASSWORD" <<'SQL'
-- Lock down defaults
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Engine: creates tenant roles/schemas (CREATEROLE, not superuser).
-- createrole_self_grant = 'set': it may SET ROLE to tenant roles it created (to own staging
-- schemas), but does not INHERIT their rights, so control-plane queries cannot read tenant
-- data. Migrations run with each tenant's own login; add-on code with a restricted runtime role.
CREATE ROLE :"engine_user" LOGIN PASSWORD :'engine_pw' CREATEROLE NOSUPERUSER NOCREATEDB NOREPLICATION NOBYPASSRLS;
ALTER ROLE :"engine_user" SET createrole_self_grant = 'set';
GRANT CONNECT ON DATABASE :"db" TO :"engine_user" WITH GRANT OPTION;
GRANT CREATE ON DATABASE :"db" TO :"engine_user";  -- needed to create tenant/staging schemas
CREATE SCHEMA platform AUTHORIZATION :"engine_user";

-- Web: owns auth + app schemas. Gets SET-only (no inherit) membership in each tenant
-- role, so it can only touch tenant data inside an explicit SET LOCAL ROLE transaction.
CREATE ROLE :"web_user" LOGIN PASSWORD :'web_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE :"db" TO :"web_user";
CREATE SCHEMA auth AUTHORIZATION :"web_user";
CREATE SCHEMA app AUTHORIZATION :"web_user";
ALTER ROLE :"web_user" SET search_path = app, auth;
SQL

echo "evolve: roles ${ENGINE_DB_USER}, ${WEB_DB_USER} created"
