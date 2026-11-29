// End-to-end check of the pipeline WITHOUT the LLM, using hand-written add-ons.
// Run: node eval/pipeline-smoke.mjs
import { call, freshTenant, runManual, invoke } from './lib.mjs';

const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };

const notesSpec = {
  slug: 'customer-notes',
  title: 'Notes',
  description: 'Free-text notes per contact',
  target: 'page',
  migration_sql: `CREATE TABLE IF NOT EXISTS customer_notes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    contact_id bigint NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    note text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now());`,
  backend_code: `async function handler(req) {
    if (req.method === 'GET') {
      return { status: 200, body: await req.db.query('SELECT n.*, c.first_name AS customer FROM customer_notes n JOIN contacts c ON c.id = n.contact_id ORDER BY n.id DESC') };
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      if (!b.contact_id || !b.note) return { status: 400, body: { error: 'contact_id and note are required' } };
      const rows = await req.db.query('INSERT INTO customer_notes (contact_id, note) VALUES ($1, $2) RETURNING *', [b.contact_id, b.note]);
      return { status: 201, body: rows[0] };
    }
    return { status: 405, body: { error: 'method not allowed' } };
  }`,
  frontend_code: `function App() {
    const [rows, setRows] = React.useState([]);
    React.useEffect(() => { api('GET').then(r => setRows(r.body)); }, []);
    return <div className="card"><div className="h1">Notes</div>{rows.map(r => <div key={r.id}>{r.customer}: {r.note}</div>)}</div>;
  }`,
  tests: [
    { name: 'create note', request: { method: 'POST', body: { contact_id: 1, note: 'call back' } }, expect: { status: 201, assert: "res.body.note === 'call back'" } },
    { name: 'list notes', request: { method: 'GET' }, expect: { status: 200, assert: 'Array.isArray(res.body) && res.body.length >= 1' } },
    { name: 'reject bad input', request: { method: 'POST', body: {} }, expect: { status: 400 } },
  ],
};

const gstSpec = {
  slug: 'gst-number',
  title: 'GST',
  description: 'GST number on companies',
  target: 'fields:companies',
  migration_sql: 'ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_number text;',
  backend_code: `async function handler(req) {
    return { status: 200, body: await req.db.query('SELECT id, name, gst_number FROM companies ORDER BY id') };
  }`,
  frontend_code: 'function App() { return <div>GST</div>; }',
  tests: [{ name: 'list', request: { method: 'GET' }, expect: { status: 200, assert: "res.body.length > 0 && 'gst_number' in res.body[0]" } }],
};

const a = await freshTenant('smka');
const b = await freshTenant('smkb');
console.log(`tenants: ${a}, ${b}\n`);

let j = await runManual(a, notesSpec);
check('valid add-on deploys', j.status === 'succeeded', j.status !== 'succeeded' ? JSON.stringify(j.result?.failures) : '');
const uiStep = (j.steps || []).find((s) => s.step === 'staging.ui_check');
check('valid add-on passed the headless-browser UI gate', uiStep?.status === 'ok' && !uiStep.detail?.skipped, JSON.stringify(uiStep?.detail ?? 'no ui step'));

const inv = await invoke(a, 'customer-notes', { method: 'GET' });
check('add-on callable at runtime for owner tenant', inv.status === 200 && Array.isArray(inv.body), `${inv.status}`);
check('staging test data did not leak into live DB', Array.isArray(inv.body) && inv.body.length === 0, `rows=${inv.body?.length}`);

const created = await invoke(a, 'customer-notes', { method: 'POST', body: { contact_id: 2, note: 'live note' } });
check('add-on writes to tenant live DB', created.status === 201, `${created.status}`);

const other = await call(`/t/${b}/extensions`);
check('other tenant does NOT see the add-on', other.length === 0);
let blocked = false;
try { await invoke(b, 'customer-notes', { method: 'GET' }); } catch { blocked = true; }
check('other tenant cannot invoke the add-on', blocked);
const bSchema = await call(`/t/${b}/schema`);
check('other tenant schema unchanged (no customer_notes table)', !bSchema.customer_notes);

j = await runManual(a, gstSpec);
check('core-table extension (fields:companies) deploys', j.status === 'succeeded', JSON.stringify(j.result?.failures || ''));
const schA = await call(`/t/${a}/schema`);
const schB = await call(`/t/${b}/schema`);
check('tenant A companies table has gst_number', schA.companies.some((c) => c.name === 'gst_number'));
check('tenant B companies table unchanged', !schB.companies.some((c) => c.name === 'gst_number'));

j = await runManual(a, { ...gstSpec, slug: 'breaks-core', migration_sql: 'ALTER TABLE contacts ADD CONSTRAINT no_email CHECK (email IS NULL) NOT VALID;' });
check('change that breaks core create is rejected (core regression)', j.status === 'failed' && j.result.failures.some((f) => f.category === 'core_regression'), j.result?.failures?.[0]?.category);

j = await runManual(a, { ...notesSpec, slug: 'bad-tests', tests: [{ name: 'wrong expectation', request: { method: 'GET' }, expect: { status: 418 } }] });
check('add-on with failing tests is rejected', j.status === 'failed' && j.result.failures.some((f) => f.category === 'tests'));

j = await runManual(a, { ...notesSpec, slug: 'drop-notes', migration_sql: 'DROP TABLE customer_notes;', backend_code: 'async function handler(){ return {status:200, body:[]}; }', tests: [{ name: 'ok', request: { method: 'GET' }, expect: { status: 200 } }] });
check('change that breaks an existing add-on is rejected (add-on regression)', j.status === 'failed' && j.result.failures.some((f) => f.category === 'addon_regression'), j.result?.failures?.[0]?.category);

j = await runManual(a, { ...notesSpec, slug: 'notes-v2', migration_sql: 'DROP TABLE contacts;' });
check('static policy blocks dropping core table', j.status === 'failed' && j.result.failures.some((f) => f.category === 'static'));
j = await runManual(a, { ...notesSpec, slug: 'notes-v3', migration_sql: 'ALTER TABLE deals DROP COLUMN value;' });
check('static policy blocks dropping core columns', j.status === 'failed' && j.result.failures.some((f) => f.category === 'static'));
j = await runManual(a, { ...notesSpec, slug: 'notes-v4', migration_sql: "DELETE FROM contacts WHERE email IS NULL;" });
check('static policy blocks deleting core data in migrations', j.status === 'failed' && j.result.failures.some((f) => f.category === 'static'));
j = await runManual(a, { ...notesSpec, slug: 'bad-target', target: 'replace:platform' });
check('invalid extension target rejected', j.status === 'failed' && j.result.failures.some((f) => f.category === 'static'));

// UI gate (headless browser): a button that crashes, and a form that reloads the page.
j = await runManual(a, { ...notesSpec, slug: 'ui-crash', frontend_code: `function App() {
  return <div><p>Hello</p><button onClick={() => { throw new Error('boom'); }}>Explode</button></div>; }` });
check('UI gate rejects a button that throws', j.status === 'failed' && j.result.failures.some((f) => f.category === 'ui'), JSON.stringify(j.result?.failures?.at(-1)?.errors ?? '').slice(0, 160));
j = await runManual(a, { ...notesSpec, slug: 'ui-reload', frontend_code: `function App() {
  return <form onSubmit={() => api('POST', { body: { contact_id: 1, note: 'x' } })}><input aria-label="n" /><button type="submit">Save</button></form>; }` });
check('UI gate rejects a form that reloads the page', j.status === 'failed' && j.result.failures.some((f) => f.category === 'ui'), JSON.stringify(j.result?.failures?.at(-1)?.errors ?? '').slice(0, 160));

j = await runManual(a, { ...notesSpec, title: 'Notes v2' });
const hist = await call(`/t/${a}/extensions/history`);
const versions = hist.filter((e) => e.slug === 'customer-notes');
check('same slug creates a new version, old one inactive', j.status === 'succeeded' && versions.length === 2 && versions.find((v) => v.version === 1).status === 'inactive');
await call(`/t/${a}/extensions/customer-notes/activate/1`, { method: 'POST', body: {} });
const act = await call(`/t/${a}/extensions`);
check('rollback to v1 works', act.find((e) => e.slug === 'customer-notes')?.version === 1);

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
