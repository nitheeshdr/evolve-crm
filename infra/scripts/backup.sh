#!/usr/bin/env bash
# Encrypted nightly backup of the whole database (all tenants + platform).
#   cron: 15 2 * * *  cd /opt/evolve && ./infra/scripts/backup.sh >> backups/backup.log 2>&1
# Restore: openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in FILE \
#          | gunzip | docker compose exec -T postgres psql -U "$POSTGRES_SUPERUSER" -d "$POSTGRES_DB"
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a
: "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE in .env (at least 24 chars)}"
[[ ${#BACKUP_PASSPHRASE} -ge 24 ]] || { echo "BACKUP_PASSPHRASE too short" >&2; exit 1; }

mkdir -p backups && chmod 700 backups
out="backups/evolve-$(date -u +%Y%m%dT%H%M%SZ).sql.gz.enc"
docker compose exec -T postgres pg_dumpall -U "$POSTGRES_SUPERUSER" --clean --if-exists \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$out"
chmod 600 "$out"
echo "$(date -u) backup written: $out ($(du -h "$out" | cut -f1))"

# Retention
find backups -name 'evolve-*.sql.gz.enc' -mtime +"${BACKUP_RETENTION_DAYS:-14}" -delete
