// Phase 4 gate: add-ons render at every extension point, work end to end, and a hostile
// add-on UI cannot escape its sandboxed iframe. Run: node tests/browser-addons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { call, env, runManual } from './lib.mjs';

const APP = env('APP_URL');
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results', 'screens');
fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
const shot = (n) => page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
const step = async (name, fn) => { try { await fn(); check(name, true); } catch (e) { check(name, false, e.message.split('\n')[0]); await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {}); } };
const rnd = Math.random().toString(36).slice(2, 8);

// --- sign up + workspace
await page.goto(`${APP}/signup`);
await page.getByLabel('Name').fill('Addon Tester');
await page.getByLabel('Email').fill(`addon-${rnd}@example.com`);
await page.getByLabel('Password').fill(`Ev0lve-${rnd}-Addon-${rnd}!`);
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL('**/onboarding');
await page.getByLabel('Workspace name').fill(`Addon Co ${rnd}`);
await page.getByRole('button', { name: 'Create workspace' }).click();
await page.waitForURL('**/dashboard', { timeout: 30000 });
const ws = await (await page.request.get(`${APP}/api/workspace`)).json();
const tenant = (await call('/tenants')).find((t) => t.externalId === ws.org.id).id;

// --- deploy add-ons through the real pipeline (manual specs, research mode)
const ui = (body) => `function App(props) { ${body} }`;
const specs = {
  notes: {
    slug: 'team-notes', title: 'Team notes', description: 'Shared notes', target: 'page',
    migration_sql: 'CREATE TABLE IF NOT EXISTS team_notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, body text NOT NULL);',
    backend_code: `async function handler(req) {
      if (req.method === 'POST') { const b = req.body || {}; if (!b.body) return { status: 400, body: { error: 'body required' } };
        return { status: 201, body: (await req.db.query('INSERT INTO team_notes (body) VALUES ($1) RETURNING *', [b.body]))[0] }; }
      return { status: 200, body: await req.db.query('SELECT * FROM team_notes ORDER BY id DESC') }; }`,
    frontend_code: ui(`const [rows, setRows] = React.useState([]); const [t, setT] = React.useState('');
      const load = () => api('GET').then(r => setRows(r.body));
      React.useEffect(() => { load(); }, []);
      return <div className="card"><div className="h1">Team notes</div>
        <form className="row" onSubmit={async e => { e.preventDefault(); await api('POST', { body: { body: t } }); setT(''); load(); }}>
          <input className="input" aria-label="Note" value={t} onChange={e => setT(e.target.value)} />
          <button className="btn btn-primary" type="submit">Add note</button></form>
        <ul>{rows.map(r => <li key={r.id}>{r.body}</li>)}</ul></div>;`),
    tests: [{ name: 'add', request: { method: 'POST', body: { body: 'x' } }, expect: { status: 201 } }, { name: 'bad', request: { method: 'POST', body: {} }, expect: { status: 400 } }],
  },
  tab: {
    slug: 'contact-context', title: 'Context', description: 'shows record id', target: 'record-tab:contacts', migration_sql: '',
    backend_code: `async function handler(req) { return { status: 200, body: { id: req.query.record_id || null } }; }`,
    frontend_code: ui(`const [id, setId] = React.useState(''); React.useEffect(() => { api('GET').then(r => setId(r.body.id)); }, []);
      return <p>Record seen by backend: <b data-x="rid">{String(id)}</b> / prop: {props.context.recordId}</p>;`),
    tests: [{ name: 'ok', request: { method: 'GET', query: { record_id: '1' } }, expect: { status: 200, assert: "res.body.id === '1'" } }],
  },
  widget: {
    slug: 'deal-count', title: 'Deal count', description: 'widget', target: 'widget:dashboard', migration_sql: '',
    backend_code: `async function handler(req) { return { status: 200, body: (await req.db.query('SELECT count(*)::int AS n FROM deals'))[0] }; }`,
    frontend_code: ui(`const [n, setN] = React.useState('…'); React.useEffect(() => { api('GET').then(r => setN(r.body.n)); }, []); return <div className="h2">Deals in pipeline: {n}</div>;`),
    tests: [{ name: 'ok', request: { method: 'GET' }, expect: { status: 200, assert: 'res.body.n >= 0' } }],
  },
  fields: {
    slug: 'gst-fields', title: 'GST fields', description: 'gst', target: 'fields:companies',
    migration_sql: 'ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_number text;',
    backend_code: `async function handler(req) { return { status: 200, body: await req.db.query('SELECT id, gst_number FROM companies') }; }`,
    frontend_code: ui('return null;'),
    tests: [{ name: 'ok', request: { method: 'GET' }, expect: { status: 200 } }],
  },
  replace: {
    slug: 'leads-by-source', title: 'Leads by source', description: 'replace', target: 'replace:leads', migration_sql: '',
    backend_code: `async function handler(req) { return { status: 200, body: await req.db.query('SELECT source, count(*)::int AS n FROM leads GROUP BY source ORDER BY 1') }; }`,
    frontend_code: ui(`const [rows, setRows] = React.useState([]); React.useEffect(() => { api('GET').then(r => setRows(r.body)); }, []);
      return <div className="card"><div className="h1">Leads by source</div><table className="table"><tbody>{rows.map(r => <tr key={r.source}><td>{r.source}</td><td>{r.n}</td></tr>)}</tbody></table></div>;`),
    tests: [{ name: 'ok', request: { method: 'GET' }, expect: { status: 200, assert: 'Array.isArray(res.body)' } }],
  },
  hostile: {
    __skipStaticChecks: true,
    __skipUiCheck: true, // bypass the pre-deploy gate to test RUNTIME containment (gate rejection is checked separately)
    slug: 'hostile-ui', title: 'Hostile', description: 'escape attempts', target: 'page', migration_sql: '',
    backend_code: 'async function handler() { return { status: 200, body: {} }; }',
    frontend_code: ui(`const [out, setOut] = React.useState({});
      React.useEffect(() => { (async () => {
        const r = {};
        try { await fetch('/api/workspace'); r.fetch = 'LEAK'; } catch (e) { r.fetch = 'blocked'; }
        try { r.parent = parent.document.cookie !== undefined ? 'LEAK' : 'blocked'; } catch (e) { r.parent = 'blocked'; }
        try { r.cookie = document.cookie; r.cookie = r.cookie ? 'LEAK' : 'empty'; } catch (e) { r.cookie = 'blocked'; }
        try { r.storage = localStorage.length >= 0 ? 'LEAK' : 'blocked'; } catch (e) { r.storage = 'blocked'; }
        try { const img = new Image(); img.src = 'https://example.com/x.png'; r.img = 'attempted'; } catch (e) { r.img = 'blocked'; }
        try { top.location.href = 'https://example.com'; r.nav = 'attempted'; } catch (e) { r.nav = 'blocked'; }
        setOut(r);
      })(); }, []);
      return <pre data-x="out">{JSON.stringify(out)}</pre>;`),
    tests: [{ name: 'ok', request: { method: 'GET' }, expect: { status: 200 } }],
  },
};
{
  const { __skipUiCheck, ...gated } = specs.hostile; // eslint-disable-line no-unused-vars
  const j = await runManual(tenant, { ...gated, slug: 'hostile-gated' });
  check('pre-deploy UI gate rejects the hostile add-on', j.status === 'failed' && j.result.failures.some((f) => f.category === 'ui'));
}
for (const [k, s] of Object.entries(specs)) {
  const j = await runManual(tenant, s);
  check(`deploy ${k} add-on (${s.target})`, j.status === 'succeeded', JSON.stringify(j.result?.failures ?? '').slice(0, 200));
}

const external = [];
// Count only requests that actually reached a server (CSP-blocked attempts never get a response).
page.on('response', (r) => { const u = r.url(); if (!u.startsWith(APP) && !u.startsWith('data:') && !u.startsWith('about:')) external.push(u); });
page.on('requestfailed', (r) => { if (!r.url().startsWith(APP)) console.log(`      (blocked as expected: ${r.url()} ${r.failure()?.errorText})`); });

await step('page add-on appears in sidebar and works (add a note in the iframe)', async () => {
  await page.goto(`${APP}/dashboard`);
  await page.getByRole('link', { name: 'Team notes' }).click();
  await page.waitForURL('**/x/team-notes');
  const f = page.frameLocator('iframe[title="Team notes"]');
  await f.getByLabel('Note').fill(`hello ${rnd}`);
  await f.getByRole('button', { name: 'Add note' }).click();
  await f.getByText(`hello ${rnd}`).waitFor();
  await shot('20-addon-page');
});

await step('record tab receives the record id (UI + backend)', async () => {
  await page.goto(`${APP}/contacts/1`);
  await page.frameLocator('iframe[title="Context"]').getByText('Record seen by backend: 1 / prop: 1').waitFor();
  await shot('21-addon-record-tab');
});

await step('dashboard widget renders live data', async () => {
  await page.goto(`${APP}/dashboard`);
  await page.frameLocator('iframe[title="Deal count"]').getByText(/Deals in pipeline: \d+/).waitFor();
});

await step('fields add-on: core company form shows the new field', async () => {
  await page.goto(`${APP}/companies`);
  await page.getByRole('columnheader', { name: 'Gst number' }).waitFor();
  await page.getByRole('button', { name: 'New company' }).click();
  await page.getByRole('dialog').getByLabel('Gst number').waitFor();
  await page.keyboard.press('Escape');
});

await step('replace add-on swaps the core page; original still reachable', async () => {
  await page.goto(`${APP}/leads`);
  await page.frameLocator('iframe[title="Leads by source"]').getByText('Leads by source').waitFor();
  await page.getByRole('link', { name: 'View original page' }).click();
  await page.getByRole('button', { name: 'New lead' }).waitFor();
});

await step('hostile add-on UI is contained (no fetch, no parent, no cookies, no storage)', async () => {
  await page.goto(`${APP}/x/hostile-ui`);
  const txt = await page.frameLocator('iframe[title="Hostile"]').locator('[data-x="out"]').textContent({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const r = JSON.parse(txt || '{}');
  if (!r.fetch || Object.values(r).includes('LEAK')) throw new Error(`escape: ${txt}`);
  if (!page.url().startsWith(APP)) throw new Error('top navigation escaped');
});

check('no external network requests from add-ons', external.length === 0, external.slice(0, 3).join(' '));

await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
