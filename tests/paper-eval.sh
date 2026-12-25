#!/usr/bin/env bash
# Reduced-scope evaluation for the paper on NVIDIA's hosted API (OpenAI-compatible; set LLM_BASE_URL in .env).
# Resumable: each step skips finished requests; when a model's daily quota is hit the step
# exits 75 and this script waits, then retries. Safe to stop and restart at any time.
#   nohup ./tests/paper-eval.sh > tests/results/paper-eval.log 2>&1 &
set -uo pipefail
cd "$(dirname "$0")/.."
# 25 requests, stratified over all six categories (main study)
MAIN="R01,R02,R03,R04,R05,R11,R12,R13,R14,R15,R23,R24,R25,R26,R27,R31,R32,R33,R34,R35,R39,R40,R41,R45,R46"
# 8-request subset for ablations and model comparison
SUB="R01,R02,R11,R12,R23,R24,R31,R39"

step() { # label model repair staging ui only
  local label=$1 model=$2 repair=$3 staging=$4 ui=$5 only=$6
  while true; do
    echo "=== $(date '+%F %T') $label"
    GROQ_MODEL="$model" GROQ_FALLBACK_MODELS="" EVOLVE_ABLATE_REPAIR=$repair EVOLVE_ABLATE_STAGING=$staging EVOLVE_ABLATE_UICHECK=$ui \
      docker compose up -d engine >/dev/null 2>&1
    for i in $(seq 1 90); do curl -sf "http://localhost:${ENGINE_PORT:-4000}/health" >/dev/null && break; sleep 1; done
    sleep 3
    node tests/run-eval.mjs --label "$label" --only "$only"
    rc=$?
    [[ $rc -eq 0 ]] && return 0
    if [[ $rc -eq 75 ]]; then echo "quota reached for $model; waiting 45 min"; sleep 2700; continue; fi
    echo "runner error ($rc); retrying in 2 min"; sleep 120
  done
}
export EVAL_PAUSE_MS=1500
step models-minimax            minimaxai/minimax-m3.1-flash           false false false "$SUB"
step models-nemotron-lightning nvidia/nemotron-3.5-lightning-30b-a3b  false false false "$SUB"
step main-nemotron-super       nvidia/nemotron-3.5-super-vl-120b-a12b false false false "$MAIN"
step abl-norepair              nvidia/nemotron-3.5-super-vl-120b-a12b true  false false "$SUB"
step abl-nouicheck             nvidia/nemotron-3.5-super-vl-120b-a12b false false true  "$SUB"
step abl-nostaging             nvidia/nemotron-3.5-super-vl-120b-a12b false true  false "$SUB"
docker compose up -d engine >/dev/null 2>&1   # restore .env defaults
echo "=== $(date '+%F %T') ALL DONE"
# Regenerate every number and both PDFs from the finished results.
npm run paper && npm run paper:journal && echo "=== $(date '+%F %T') PAPERS REBUILT"

[[ -n "${NO_PUSH:-}" ]] && exit 0
# Publish the final results and PDFs to the paper's repository (github.com/nitheeshdr/evolve-crm).
git add tests/results paper && git commit -q -m "Final evaluation results and papers" && git push -q && echo "=== $(date '+%F %T') RESULTS PUSHED"
