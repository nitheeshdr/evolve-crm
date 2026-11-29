#!/usr/bin/env bash
# Runs the benchmark under several configurations (models x ablations) for the paper.
# Usage: ./tests/eval-matrix.sh "openai/gpt-oss-120b,llama-3.3-70b-versatile" [--only R01,R02] [--repeat 1]
# Each config restarts the worker with env overrides; results -> tests/results/<label>-*.csv
set -euo pipefail
cd "$(dirname "$0")/.."
MODELS="${1:?comma-separated Groq model ids}"; shift || true
for model in ${MODELS//,/ }; do
  for abl in full no-repair no-staging no-uicheck; do
    repair=false; staging=false; ui=false
    [[ $abl == no-repair ]] && repair=true
    [[ $abl == no-staging ]] && staging=true
    [[ $abl == no-uicheck ]] && ui=true
    echo "=== model=$model ablation=$abl"
    GROQ_MODEL="$model" EVOLVE_ABLATE_REPAIR=$repair EVOLVE_ABLATE_STAGING=$staging EVOLVE_ABLATE_UICHECK=$ui docker compose up -d engine >/dev/null
    for i in $(seq 1 30); do curl -sf "http://localhost:${ENGINE_PORT:-4000}/health" >/dev/null && break; sleep 1; done
    node tests/run-eval.mjs --label "$(echo "$model" | tr '/:' '__')-$abl" "$@"
  done
done
docker compose up -d engine >/dev/null   # restore defaults from .env
node tests/analyze-results.mjs
