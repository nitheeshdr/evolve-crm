// Core-evolution experiment: when the vendor changes the shared core, which tenant
// add-ons survive? Deploys representative add-ons, then evaluates candidate core
// changes on staging replicas (nothing live is modified).
// Run: node tests/core-upgrade-experiment.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call, freshTenant, runManual } from './lib.mjs';

const addon = (slug, target, sql, query, migration = '') => ({
  slug, title: slug, description: slug, target, migration_sql: migration,
  backend_code: `async function handler(req) { return { status: 200, body: await req.db.query(${JSON.stringify(query)}) }; }`,
  frontend_code: 'function App(){ return <p>probe</p> }',
  tests: [{ name: 'reads', request: { method: 'GET' }, expect: { status: 200, assert: 'Array.isArray(res.body)' } }],
});

const ADDONS = [
  addon('contact-titles', 'page', null, 'SELECT first_name, title FROM contacts'),
  addon('company-sites', 'page', null, 'SELECT name, domain FROM companies'),
  addon('deal-values', 'widget:dashboard', null, 'SELECT title, value FROM deals'),
  addon('gst-field', 'fields:companies', null, 'SELECT name, gst_number FROM companies', 'ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_number text;'),
  addon('visit-log', 'page', null, 'SELECT v.*, c.name FROM visit_log v JOIN companies c ON c.id = v.company_id',
    'CREATE TABLE IF NOT EXISTS visit_log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, company_id bigint REFERENCES companies(id), visited date);'),
];

const CANDIDATES = [
  ['additive column', 'ALTER TABLE contacts ADD COLUMN whatsapp text;'],
  ['additive NOT NULL with default', "ALTER TABLE contacts ADD COLUMN segment text NOT NULL DEFAULT 'smb';"],
  ['widen numeric type', 'ALTER TABLE deals ALTER COLUMN value TYPE numeric(18,2);'],
  ['rename column', 'ALTER TABLE companies RENAME COLUMN domain TO website;'],
  ['drop column', 'ALTER TABLE contacts DROP COLUMN title;'],
  ['rename table', 'ALTER TABLE companies RENAME TO accounts;'],
];

const tenant = await freshTenant('cue');
for (const a of ADDONS) {
  const j = await runManual(tenant, a);
  if (j.status !== 'succeeded') { console.error(`setup failed for ${a.slug}`, JSON.stringify(j.result?.failures)); process.exit(1); }
}
console.log(`tenant ${tenant}: ${ADDONS.length} add-ons deployed\n`);

const rows = [];
for (const [name, sql] of CANDIDATES) {
  const [r] = await call('/research/core-candidate', { method: 'POST', body: { sql, tenantIds: [tenant] } });
  const ok = r.addons.filter((x) => x.ok).length;
  rows.push({ change: name, sql, core_ok: r.coreOk, survived: ok, total: r.addons.length, broken: r.addons.filter((x) => !x.ok).map((x) => x.slug).join(' ') });
  console.log(`${name.padEnd(32)} core=${r.coreOk ? 'ok ' : 'BROKEN'} add-ons survived ${ok}/${r.addons.length}  ${rows.at(-1).broken ? `broken: ${rows.at(-1).broken}` : ''}`);
}

const dir = process.env.RESULTS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'results');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `core-upgrade-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(rows, null, 2));
console.log('\nNote: "core regression" uses the CURRENT core contract, so breaking core changes are also flagged there.');
