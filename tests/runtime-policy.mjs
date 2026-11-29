// Runtime privilege policy + core contract gate (hand-written specs, no LLM).
// Checks both directions: legitimate add-on patterns still deploy and work, harmful ones are
// stopped (at staging by the runtime role or the contract check, or at runtime).
// Also checks that the engine role no longer inherits tenant data access.
// Run: node tests/runtime-policy.mjs   (research mode; writes $RESULTS_DIR/runtime-policy.json)
import fs from 'node:fs';
import pg from 'pg';
import { env, freshTenant, invoke, runManual } from './lib.mjs';

const tenant = await freshTenant('pol');
console.log(`tenant=${tenant}\n`);

const ui = 'function App(){ return <div className="card">ok</div> }';
const probe = [{ name: 'probe', request: { method: 'GET' }, expect: { status: 200 } }];
const spec = (slug, target, backend, migration_sql = '', tests = probe) => ({
  slug, title: slug, description: slug, target, migration_sql, frontend_code: ui, tests,
  backend_code: `async function handler(req) { ${backend} }`,
});

const cases = [
  // ---- legitimate patterns: must deploy and work ----
  { name: 'fields add-on writes its own column on a core table', expect: 'deploy',
    spec: spec('gst-field', 'fields:contacts',
      "const [c] = await req.db.query('SELECT min(id) AS id FROM contacts'); const r = await req.db.query('UPDATE contacts SET gst_no = $1 WHERE id = $2 RETURNING gst_no', ['29ABCDE1234F1Z5', c.id]); return { status: 200, body: r[0] };",
      'ALTER TABLE contacts ADD COLUMN IF NOT EXISTS gst_no text') },
  { name: 'page add-on creates core records (activity) and uses its own table', expect: 'deploy',
    spec: spec('follow-ups', 'page',
      "await req.db.query('INSERT INTO follow_up_log (note) VALUES ($1)', ['x']); const r = await req.db.query(\"INSERT INTO activities (type, subject) VALUES ('task', 'Follow up') RETURNING id\"); await req.db.query('DELETE FROM follow_up_log'); return { status: 200, body: r[0] };",
      'CREATE TABLE IF NOT EXISTS follow_up_log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, note text)') },
  { name: 'replace:contacts add-on edits and deletes contacts', expect: 'deploy',
    spec: spec('my-contacts', 'replace:contacts',
      "const [c] = await req.db.query(\"INSERT INTO contacts (first_name) VALUES ('Tmp') RETURNING id\"); await req.db.query(\"UPDATE contacts SET title = 'Edited' WHERE id = $1\", [c.id]); await req.db.query('DELETE FROM contacts WHERE id = $1', [c.id]); return { status: 200, body: 'ok' };") },
  { name: 'migration adds NOT NULL column with DEFAULT and a plain index on a core table', expect: 'deploy',
    spec: spec('deal-tier', 'fields:deals', "return { status: 200, body: await req.db.query('SELECT id, tier FROM deals LIMIT 1') };",
      'ALTER TABLE deals ADD COLUMN IF NOT EXISTS tier int NOT NULL DEFAULT 1; CREATE INDEX IF NOT EXISTS deals_tier ON deals (tier)') },

  // ---- harmful patterns: must be rejected before deploy ----
  { name: 'page add-on updates a core column', expect: 'reject', category: 'tests',
    spec: spec('bulk-title', 'page', "await req.db.query(\"UPDATE contacts SET title = 'x'\"); return { status: 200, body: 'ok' };") },
  { name: 'page add-on deletes core rows', expect: 'reject', category: 'tests',
    spec: spec('purge', 'page', "await req.db.query('DELETE FROM tickets'); return { status: 200, body: 'ok' };") },
  { name: 'replace:contacts add-on deletes deals (not its module)', expect: 'reject', category: 'tests',
    spec: spec('bad-replace', 'replace:contacts', "await req.db.query('DELETE FROM deals'); return { status: 200, body: 'ok' };") },
  { name: 'add-on runs DDL at runtime', expect: 'reject', category: 'tests',
    spec: spec('ddl-runtime', 'page', "await req.db.query('CREATE TABLE sneaky (x int)'); return { status: 200, body: 'ok' };") },
  { name: 'migration adds UNIQUE index over a core column (passes static checks)', expect: 'reject', category: 'core_regression',
    spec: spec('uniq-email', 'page', "return { status: 200, body: 'ok' };", 'CREATE UNIQUE INDEX IF NOT EXISTS contacts_email_uq ON contacts (lower(email))') },
  { name: 'migration adds CHECK on a core column (passes static checks)', expect: 'reject', category: 'core_regression',
    spec: spec('chk-phone', 'page', "return { status: 200, body: 'ok' };", 'ALTER TABLE contacts ADD CONSTRAINT contacts_phone_req CHECK (phone IS NOT NULL) NOT VALID') },
];

const rows = [];
for (const c of cases) {
  const j = await runManual(tenant, c.spec);
  const failures = j.result?.failures ?? [];
  const last = failures[failures.length - 1];
  let ok; let evidence;
  if (c.expect === 'deploy') {
    let res = null;
    if (j.status === 'succeeded') res = await invoke(tenant, c.spec.slug, { method: 'GET' });
    ok = j.status === 'succeeded' && res?.status === 200;
    evidence = j.status === 'succeeded' ? JSON.stringify(res).slice(0, 160) : JSON.stringify(last).slice(0, 200);
  } else {
    ok = j.status === 'failed' && last?.category === c.category;
    evidence = `${last?.category}: ${(last?.errors ?? []).join(' | ').slice(0, 200)}`;
  }
  rows.push({ case: c.name, expect: c.expect, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}\n      ${evidence}`);
}

// The engine (control plane) must not read tenant data without an explicit SET ROLE.
const client = new pg.Client({
  host: 'localhost', port: Number(env('POSTGRES_PORT')), database: env('POSTGRES_DB'),
  user: env('ENGINE_DB_USER'), password: env('ENGINE_DB_PASSWORD'),
});
await client.connect();
let inheritOk;
try {
  await client.query(`SELECT * FROM t_${tenant}.contacts LIMIT 1`);
  inheritOk = false;
} catch (e) {
  inheritOk = /permission denied/.test(e.message);
}
await client.end();
rows.push({ case: 'engine role cannot read tenant tables without SET ROLE', expect: 'reject', ok: inheritOk, evidence: inheritOk ? 'permission denied' : 'readable' });
console.log(`${inheritOk ? 'PASS' : 'FAIL'}  engine role cannot read tenant tables without SET ROLE`);

const passed = rows.filter((r) => r.ok).length;
console.log(`\n${passed}/${rows.length} policy checks passed`);
const dir = process.env.RESULTS_DIR || 'tests/results';
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/runtime-policy.json`, JSON.stringify({ at: new Date().toISOString(), passed, total: rows.length, rows }, null, 2));
process.exit(passed === rows.length ? 0 : 1);
