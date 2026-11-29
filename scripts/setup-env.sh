#!/usr/bin/env bash
# Creates or updates .env from .env.example:
#   - keeps every value you already set (e.g. GROQ_API_KEY)
#   - adds any new keys from .env.example
#   - generates strong random values for empty secrets
# Usage: ./scripts/setup-env.sh [--dev]   (--dev enables research mode + demo tenants)
set -euo pipefail
cd "$(dirname "$0")/.."

command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }

DEV=false
[[ "${1:-}" == "--dev" ]] && DEV=true

touch .env
chmod 600 .env

get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- || true; }
set_kv() {
  local k="$1" v="$2" tmp
  tmp="$(mktemp)"
  if grep -qE "^$k=" .env; then
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' .env > "$tmp"
  else
    cp .env "$tmp"; echo "$k=$v" >> "$tmp"
  fi
  cat "$tmp" > .env; rm -f "$tmp"
}

# 1. Add keys missing from .env (with the example's non-secret default).
while IFS= read -r line; do
  [[ "$line" =~ ^[A-Z_]+= ]] || continue
  k="${line%%=*}"
  grep -qE "^$k=" .env || echo "$line" >> .env
done < .env.example

# 2. Generate empty secrets.
hex() { openssl rand -hex "$1"; }
gen_if_empty() { [[ -n "$(get "$1")" ]] || { set_kv "$1" "$2"; echo "generated $1"; }; }

gen_if_empty POSTGRES_SUPERUSER_PASSWORD "$(hex 24)"
gen_if_empty ENGINE_DB_PASSWORD "$(hex 24)"
gen_if_empty WEB_DB_PASSWORD "$(hex 24)"
gen_if_empty ENGINE_API_TOKEN "$(hex 32)"
gen_if_empty TENANT_CRED_KEY "$(openssl rand -base64 32)"
gen_if_empty BETTER_AUTH_SECRET "$(hex 32)"
gen_if_empty BACKUP_PASSPHRASE "$(hex 24)"

if $DEV; then
  set_kv EVOLVE_RESEARCH_MODE true
  set_kv EVOLVE_SEED_DEMO true
  # Test suites sign up many users from one IP; production keeps the strict default (3/min).
  set_kv AUTH_SIGNUP_MAX_PER_MIN 30
  echo "dev mode: research endpoints + demo tenants enabled"
fi

[[ -n "$(get GROQ_API_KEY)" ]] || echo "NOTE: GROQ_API_KEY is empty - AI features stay disabled until you set it in .env"
echo ".env ready (permissions 600)"
