// Replays the add-ons a study deployed through ANOTHER engine (e.g. a hardened build) with no
// LLM: the exact generated spec, in a fresh workspace, through every gate (static policy,
// replica, core contract, tests under the runtime role, UI gate). Answers: how many of the
// study's add-ons would still be accepted by the hardened pipeline, and why not?
// Run: SOURCE_ENGINE_URL=http://localhost:4000 ENGINE_PORT=4001 \
//      node tests/hardening-replay.mjs tests/results/runs/main-gpt-oss-120b.json
import fs from 'node:fs';
import { env, freshTenant, runManual } from './lib.mjs';

const file = process.argv[2] || 'tests/results/runs/main-gpt-oss-120b.json';
const SOURCE = process.env.SOURCE_ENGINE_URL || 'http://localhost:4000';
const token = env('ENGINE_API_TOKEN');
const rows = Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).rows ?? JSON.parse(fs.readFileSync(file, 'utf8')));
const deployed = rows.filter((r) => r.status === 'succeeded');

const out = [];
for (const r of deployed) {
  const res = await fetch(`${SOURCE}/jobs/${r.job}`, { headers: { 'x-engine-token': token } });
  const job = await res.json();
  const spec = job?.result?.spec;
  if (!spec) { out.push({ id: r.id, category: r.category, outcome: 'no-spec' }); continue; }
  const tenant = await freshTenant('rp');
  const j = await runManual(tenant, spec);
  const f = (j.result?.failures ?? []).at(-1);
  const row = { id: r.id, category: r.category, target: spec.target, outcome: j.status === 'succeeded' ? 'accepted' : 'rejected',
    gate: f?.category ?? null, error: f ? (f.errors ?? []).join(' | ').slice(0, 300) : null };
  out.push(row);
  console.log(`${row.outcome === 'accepted' ? 'ACCEPT' : 'REJECT'} ${r.id} ${spec.target}${row.gate ? `  [${row.gate}] ${row.error}` : ''}`);
}
const accepted = out.filter((x) => x.outcome === 'accepted').length;
console.log(`\n${accepted}/${out.length} previously deployed add-ons accepted by this engine`);
const dir = process.env.RESULTS_DIR || 'tests/results';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/hardening-replay.json`, JSON.stringify({ at: new Date().toISOString(), source: file, accepted, total: out.length, rows: out }, null, 2));
