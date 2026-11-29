// Noisy-neighbour experiment: does one workspace's heavy add-on traffic degrade another's?
// Workspace A deploys three hostile add-ons (sleeping SQL, CPU spin, runaway query) and keeps
// LOAD concurrent callers busy for the whole measurement; workspace B calls a trivial add-on
// before and during that load. Run once with the limits on and once with them raised
// (LABEL=limits-off) to see what the limits change.
// Reports B's success rate and latency, and how A's calls were limited (429) or cut off.
// Run: node tests/noisy-neighbour.mjs   (research mode; writes $RESULTS_DIR/noisy-neighbour.json)
import fs from 'node:fs';
import { freshTenant, invoke, runManual } from './lib.mjs';

const LOAD = Number(process.env.LOAD || 12);
const PROBES = Number(process.env.PROBES || 20);
const LABEL = process.env.LABEL || 'limits-on';

const A = await freshTenant('noisy');
const B = await freshTenant('quiet');
const deploy = async (tenant, slug, body) => {
  const j = await runManual(tenant, {
    slug, title: slug, description: slug, target: 'page', migration_sql: '',
    backend_code: `async function handler(req) { ${body} }`,
    frontend_code: 'function App(){ return <div className="card">x</div> }',
    tests: [{ name: 'probe', request: { method: 'GET' }, expect: { assert: 'true' } }],
  });
  if (j.status !== 'succeeded') throw new Error(`${slug} did not deploy: ${JSON.stringify(j.result?.failures)}`);
};
await deploy(A, 'sleepy', "await req.db.query('SELECT pg_sleep(3)'); return { status: 200, body: 'slept' };");
await deploy(A, 'spin', "const t = Date.now(); while (Date.now() - t < 6000) {} return { status: 200, body: 'spun' };");
await deploy(A, 'runaway', "return { status: 200, body: await req.db.query('SELECT count(*) FROM generate_series(1, 2000000000)') };");
await deploy(B, 'ping', "return { status: 200, body: await req.db.query('SELECT 1 AS ok') };");
console.log(`noisy=${A} quiet=${B}`);

const timed = async (fn) => { const t = Date.now(); try { const r = await fn(); return { ms: Date.now() - t, status: r.status }; } catch (e) { return { ms: Date.now() - t, status: 'error', error: e.message }; } };
const probeB = async () => {
  const out = [];
  for (let i = 0; i < PROBES; i++) { out.push(await timed(() => invoke(B, 'ping', { method: 'GET' }))); await new Promise((r) => setTimeout(r, 200)); }
  return out;
};
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const p95 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : null; };
const summarize = (rs) => ({ n: rs.length, ok: rs.filter((r) => r.status === 200).length, medianMs: median(rs.map((r) => r.ms)), p95Ms: p95(rs.map((r) => r.ms)) });

const baseline = await probeB();
const slugs = ['sleepy', 'spin', 'runaway'];
let stop = false;
const aResults = [];
const callers = Array.from({ length: LOAD }, async (_, i) => {
  for (let k = 0; !stop; k++) {
    aResults.push(await timed(() => invoke(A, slugs[(i + k) % 3], { method: 'GET' })));
    await new Promise((r) => setTimeout(r, 50));
  }
});
await new Promise((r) => setTimeout(r, 1500)); // let the load build up
const underLoad = await probeB();
stop = true;
await Promise.all(callers);

const aStatus = {};
for (const r of aResults) aStatus[r.status] = (aStatus[r.status] || 0) + 1;
const result = {
  at: new Date().toISOString(), label: LABEL, load: LOAD, probes: PROBES,
  quietBaseline: summarize(baseline), quietUnderLoad: summarize(underLoad), noisyStatuses: aStatus,
};
console.log(JSON.stringify(result, null, 2));
const pass = result.quietUnderLoad.ok === PROBES;
console.log(pass ? '\nquiet workspace: all calls succeeded under load' : '\nquiet workspace: some calls FAILED under load');
const dir = process.env.RESULTS_DIR || 'tests/results';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/noisy-neighbour-${LABEL}.json`, JSON.stringify({ ...result, pass }, null, 2));
process.exit(pass || LABEL !== 'limits-on' ? 0 : 1);
