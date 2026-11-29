// Benchmark runner: each request runs on a FRESH tenant through the real LLM pipeline.
// Resumable: results are persisted per label in tests/results/runs/<label>.json after every
// request; completed requests are skipped on re-run. Quota-aware: if the provider's daily
// quota blocks a request, nothing is recorded for it and the runner exits with code 75 so a
// scheduler can resume later (a quota refusal is not a failure of the system under test).
// Usage: node tests/run-eval.mjs --label <name> [--only R01,R02] [--category page]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call, freshTenant, waitJob } from './lib.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const label = arg('--label') ?? 'default';
const only = arg('--only')?.split(',') ?? null;
const category = arg('--category');

const status = await call('/status');
if (!status.aiEnabled) { console.error('GROQ_API_KEY not set in the engine.'); process.exit(1); }

const runsDir = path.join(dir, 'results', 'runs');
fs.mkdirSync(runsDir, { recursive: true });
const storePath = path.join(runsDir, `${label}.json`);
const store = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, 'utf8')) : {};
const save = () => fs.writeFileSync(storePath, JSON.stringify(store, null, 2));

const requests = JSON.parse(fs.readFileSync(path.join(dir, 'requests.json'), 'utf8'))
  .filter((r) => (!only || only.includes(r.id)) && (!category || r.category === category));
const todo = requests.filter((r) => !store[r.id]);
console.log(`[${label}] model=${status.model} done=${requests.length - todo.length}/${requests.length}`);

const QUOTA = /daily quota|tokens per day|TPD|requests per day|RPD/i;
// A per-minute size cap of the provider's tier that a single request cannot fit under (e.g. a
// model limited to 1,000 output tokens per minute). Not a failure of the model or the system:
// recorded as "provider_limit" and excluded from success rates (reported separately).
const PROVIDER_LIMIT = /Request too large for model|output tokens per minute|\(OTPM\)/i;

for (const r of todo) {
  const tenant = await freshTenant('ev');
  await new Promise((res) => setTimeout(res, Number(process.env.EVAL_PAUSE_MS ?? 1000)));
  const { jobId } = await call(`/t/${tenant}/features`, { method: 'POST', body: { prompt: r.prompt } });
  const j = await waitJob(jobId, 900000);
  const failures = j.result?.failures ?? [];
  if (failures.some((f) => (f.errors ?? []).some((e) => QUOTA.test(String(e))))) {
    console.log(`${r.id} blocked by provider daily quota: not recorded; stopping (resume later)`);
    process.exit(75);
  }
  const target = j.result?.spec?.target || '';
  store[r.id] = {
    label, id: r.id, category: r.category, expected_target: r.expected_target, target,
    target_match: target === r.expected_target,
    model: j.model,
    status: j.status === 'failed' && failures.some((f) => (f.errors ?? []).some((e) => PROVIDER_LIMIT.test(String(e)))) ? 'provider_limit' : j.status,
    attempts: j.attempts,
    total_s: ((j.result?.total_ms || 0) / 1000).toFixed(1), llm_s: ((j.result?.llm_ms || 0) / 1000).toFixed(1),
    tokens: j.result?.usage?.total_tokens || 0,
    failure_path: failures.map((f) => f.category).join('>'),
    slug: j.result?.spec?.slug || '', tenant, job: j.id, at: new Date().toISOString(),
  };
  save();
  const row = store[r.id];
  console.log(`${row.id} ${row.status.padEnd(9)} attempts=${row.attempts} ${row.total_s}s tokens=${row.tokens} ${row.failure_path}`);
}

const rows = Object.values(store);
const ok = rows.filter((x) => x.status === 'succeeded');
console.log(`[${label}] complete: success ${ok.length}/${rows.length}, first-try ${ok.filter((x) => x.attempts === 1).length}`);
