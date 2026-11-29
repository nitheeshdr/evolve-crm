# Evaluation protocol (Phase 6)

All scripts run against a local stack started with `./scripts/setup-env.sh --dev && docker compose up -d --build`
(research mode enables the manual-spec and core-candidate endpoints; it is refused in production).

| RQ | Question | Script | Output |
|---|---|---|---|
| RQ1 | How often does the agent deliver a working, isolated add-on from one natural-language request? | `node tests/run-eval.mjs --label full` (50 requests, `tests/requests.json`) | success, first-try success, attempts, latency, tokens, target accuracy |
| RQ2 | How much do the repair loop, the staging gates and the UI gate contribute? | `./tests/eval-matrix.sh "<models>"` (full / no-repair / no-staging / no-uicheck) | ablation table |
| RQ3 | How do different LLMs compare? | same matrix, several Groq models | per-model table |
| RQ4 | Does isolation hold against hostile generated code? | `npm run test:attacks`, `npm run test:web` | contained / leaked per attack |
| RQ5 | Do tenant add-ons survive core evolution? | `node tests/core-upgrade-experiment.mjs` | survival per change type |
| RQ6 | Does the product work end to end? | `node tests/browser-e2e.mjs`, `node tests/browser-crm.mjs` | browser checks |

Aggregate everything with `node tests/analyze-results.mjs` (writes `tests/results/summary.md`).

## Metrics

- **Success**: add-on deployed (all gates passed) within `MAX_ATTEMPTS`.
- **First-try success**: deployed on attempt 1 (no repair).
- **Target match**: the agent chose the expected extension point (`expected_target` in the benchmark).
- **Failure taxonomy**: `llm`, `static`, `migration`, `core_regression`, `addon_regression`, `tests`, `deploy`.
- **Cost**: tokens per request (Groq usage); **latency**: wall-clock seconds per request.

## Threats to validity (write these up honestly)

- Generated tests are written by the same model that writes the code: passing them is
  necessary, not sufficient. Mitigate with a manual review of a random sample of 10 add-ons
  (does the UI work in the browser? does it match the request?).
- Free-tier rate limits add latency unrelated to the method; report LLM time separately (`llm_s`).
- The benchmark was written by the authors; publish it with the paper for replication.
- The UI gate checks that the interface works (no crash, no 5xx, no reload); it does not judge whether the UI *matches the request*: keep the manual review sample for that.
