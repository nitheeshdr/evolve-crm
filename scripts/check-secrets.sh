#!/usr/bin/env bash
# Fails if anything that looks like a secret is committed in source files.
# Usage: ./scripts/check-secrets.sh
set -uo pipefail
cd "$(dirname "$0")/.."

PATTERNS=(
  'gsk_[A-Za-z0-9]{20,}'                       # Groq keys
  'sk-[A-Za-z0-9_-]{20,}'                      # OpenAI/Anthropic-style keys
  'ghp_[A-Za-z0-9]{30,}'                       # GitHub tokens
  'AKIA[0-9A-Z]{16}'                           # AWS access keys
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'postgres(ql)?://[^:/ ]+:[^@$ {]+@'          # DB URLs with inline passwords
  '(PASSWORD|SECRET|TOKEN|API_KEY)[A-Z_]*=[A-Za-z0-9+/=_-]{12,}'  # assigned secrets
)

found=0
for p in "${PATTERNS[@]}"; do
  if grep -rInE --exclude-dir={node_modules,.next,.git,dist,results} \
       --exclude='.env' --exclude='*.lock' --exclude='package-lock.json' -- "$p" . ; then
    found=1
  fi
done

if [[ $found -eq 1 ]]; then
  echo "✖ possible secrets found (see above)" >&2
  exit 1
fi
echo "✔ no secrets found in source"
