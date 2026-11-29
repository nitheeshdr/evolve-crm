// Core contract check (gate G3). Two parts, both run on the staging replica:
//  1. Catalog diff against a REFERENCE schema built from the core migrations alone: every core
//     table, column (type, nullability, default, identity), constraint and index must be
//     unchanged; additions to core tables must not be able to reject the CRM's own writes
//     (NOT NULL without default, new UNIQUE/CHECK/FK on core columns), and core tables may not
//     get triggers or row-level security.
//  2. Behaviour probes: create / read / update / delete on every core table with core fields only.
// It does not run the CRM's full end-to-end suite; see tests/browser-crm.mjs for that.
import type { Client } from 'pg';
import { admin } from './db';
import { CORE_MIGRATIONS, CORE_TABLES } from '@/shared/core-schema';

type Col = { type: string; notnull: boolean; def: string | null; identity: string; generated: string };
type Con = { table: string; name: string; type: string; def: string; cols: string[] };
type Idx = { table: string; name: string; def: string; unique: boolean; cols: (string | null)[] };
type Snapshot = {
  tables: Map<string, string>;           // name -> relkind
  columns: Map<string, Col>;             // "table.column"
  constraints: Map<string, Con>;         // "table.name"
  indexes: Map<string, Idx>;             // "table.name"
  triggers: string[];                    // "table.trigger"
  rls: string[];                         // tables with row-level security on
};

type Q = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function snapshot(c: Q, schema: string): Promise<Snapshot> {
  const strip = (s: string) => s.split(`${schema}.`).join('').split(`"${schema}".`).join('');
  const p = [schema, CORE_TABLES];
  const tables = await c.query(
    `SELECT c.relname, c.relkind, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = ANY($2)`, p);
  const cols = await c.query(
    `SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull,
            pg_get_expr(d.adbin, d.adrelid) AS def, a.attidentity, a.attgenerated
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = $1 AND c.relname = ANY($2) AND a.attnum > 0 AND NOT a.attisdropped`, p);
  const cons = await c.query(
    `SELECT c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid) AS def,
            ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attnum = ANY(k.conkey)) AS cols
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = ANY($2)`, p);
  const idx = await c.query(
    `SELECT c.relname, i.relname AS name, pg_get_indexdef(i.oid) AS def, x.indisunique,
            ARRAY(SELECT a.attname::text FROM unnest(x.indkey) WITH ORDINALITY k(attnum, o)
                    LEFT JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum ORDER BY o) AS cols
       FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class c ON c.oid = x.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = ANY($2)`, p);
  const trg = await c.query(
    `SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = ANY($2) AND NOT t.tgisinternal`, p);
  return {
    tables: new Map(tables.rows.map((r) => [r.relname, r.relkind])),
    columns: new Map(cols.rows.map((r) => [`${r.relname}.${r.attname}`, {
      type: r.type, notnull: r.attnotnull, def: r.def === null ? null : strip(r.def), identity: r.attidentity, generated: r.attgenerated,
    }])),
    constraints: new Map(cons.rows.map((r) => [`${r.relname}.${r.conname}`, { table: r.relname, name: r.conname, type: r.contype, def: strip(r.def), cols: r.cols }])),
    indexes: new Map(idx.rows.map((r) => [`${r.relname}.${r.name}`, { table: r.relname, name: r.name, def: strip(r.def), unique: r.indisunique, cols: r.cols }])),
    triggers: trg.rows.map((r) => `${r.relname}.${r.tgname}`),
    rls: tables.rows.filter((r) => r.relrowsecurity).map((r) => r.relname),
  };
}

const refCache = new Map<string, Snapshot>();

/** Catalog of the pristine core (+ an optional candidate core change), built in a rolled-back transaction. */
async function reference(extraCoreSql?: string): Promise<Snapshot> {
  const key = `${CORE_MIGRATIONS.length}:${extraCoreSql ?? ''}`;
  const hit = refCache.get(key);
  if (hit) return hit;
  const schema = `ref_core_${Math.random().toString(36).slice(2, 10)}`;
  const c = await admin.connect();
  try {
    await c.query('BEGIN');
    await c.query(`CREATE SCHEMA ${schema}`);
    await c.query(`SET LOCAL search_path TO ${schema}`);
    for (const m of CORE_MIGRATIONS) await c.query(m.sql);
    if (extraCoreSql) await c.query(extraCoreSql);
    const snap = await snapshot(c, schema);
    if (refCache.size > 20) refCache.clear();
    refCache.set(key, snap);
    return snap;
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}

/** Part 1: catalog diff of the core tables in `schema` against the reference. */
export async function coreContractDiff(c: Client, schema: string, extraCoreSql?: string): Promise<string[]> {
  const ref = await reference(extraCoreSql);
  const cur = await snapshot(c, schema);
  const errors: string[] = [];
  const err = (m: string) => { if (errors.length < 25) errors.push(`core contract: ${m}`); };

  for (const [table, kind] of ref.tables) {
    const k = cur.tables.get(table);
    if (!k) err(`core table ${table} is missing`);
    else if (k !== kind) err(`core table ${table} changed kind (${kind} -> ${k})`);
  }
  for (const [key, rc] of ref.columns) {
    const cc = cur.columns.get(key);
    if (!cc) { err(`core column ${key} is missing`); continue; }
    if (cc.type !== rc.type) err(`core column ${key} changed type (${rc.type} -> ${cc.type})`);
    if (cc.notnull !== rc.notnull) err(`core column ${key} changed nullability`);
    if (cc.def !== rc.def) err(`core column ${key} changed default (${rc.def ?? 'none'} -> ${cc.def ?? 'none'})`);
    if (cc.identity !== rc.identity || cc.generated !== rc.generated) err(`core column ${key} changed identity/generation`);
  }
  // Added columns on core tables: the CRM inserts rows without them, so they must be optional.
  for (const [key, cc] of cur.columns) {
    if (ref.columns.has(key) || !ref.tables.has(key.split('.')[0])) continue;
    if (cc.notnull && cc.def === null && !cc.identity && !cc.generated) err(`added column ${key} is NOT NULL without a DEFAULT, so core inserts would fail`);
  }
  for (const [key, rc] of ref.constraints) {
    const cc = cur.constraints.get(key);
    if (!cc) err(`core constraint ${key} was removed`);
    else if (cc.def !== rc.def) err(`core constraint ${key} changed (${rc.def} -> ${cc.def})`);
  }
  const isCoreCol = (table: string, col: string | null) => col === null || ref.columns.has(`${table}.${col}`);
  for (const [key, cc] of cur.constraints) {
    if (ref.constraints.has(key) || !ref.tables.has(cc.table)) continue;
    if (cc.cols.some((col) => isCoreCol(cc.table, col))) err(`new constraint ${key} (${cc.def}) restricts core columns`);
  }
  for (const [key, ri] of ref.indexes) {
    const ci = cur.indexes.get(key);
    if (!ci) err(`core index ${key} was removed`);
    else if (ci.def !== ri.def) err(`core index ${key} changed`);
  }
  for (const [key, ci] of cur.indexes) {
    if (ref.indexes.has(key) || !ref.tables.has(ci.table)) continue;
    // Expression columns (null) count as core: they may read core columns.
    if (ci.unique && ci.cols.some((col) => isCoreCol(ci.table, col))) err(`new UNIQUE index ${key} covers core columns and could reject core writes`);
  }
  for (const t of cur.triggers) if (!ref.triggers.includes(t)) err(`trigger ${t} was added to a core table`);
  for (const t of cur.rls) if (!ref.rls.includes(t)) err(`row-level security was enabled on core table ${t}`);
  return errors;
}

/** Part 2: core create/read/update/delete on every core table (rolled back). */
export async function coreProbes(c: Client): Promise<string[]> {
  const errors: string[] = [];
  const probe = async (what: string, fn: () => Promise<unknown>) => {
    await c.query('SAVEPOINT probe');
    try { await fn(); await c.query('RELEASE SAVEPOINT probe'); } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT probe').catch(() => {});
      errors.push(`core probe "${what}" failed: ${(e as Error).message}`);
    }
  };
  const one = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
  try {
    await c.query('BEGIN');
    let co: { id: string } | undefined; let ct: { id: string } | undefined; let dl: { id: string } | undefined;
    let pr: { id: string } | undefined; let qt: { id: string } | undefined;
    await probe('companies', async () => {
      co = await one("INSERT INTO companies (name, domain, tags) VALUES ('Probe Co', 'probe.example', '{a}') RETURNING id");
      await c.query("UPDATE companies SET industry = 'Probe', updated_at = now() WHERE id = $1", [co!.id]);
      await c.query('SELECT * FROM companies ORDER BY name LIMIT 25');
    });
    await probe('contacts', async () => {
      ct = await one("INSERT INTO contacts (first_name, email, company_id, lifecycle) VALUES ('Probe', 'probe@example.com', $1, 'lead') RETURNING id", [co?.id ?? null]);
      await c.query("UPDATE contacts SET title = 'Probe', lifecycle = 'customer' WHERE id = $1", [ct!.id]);
      await c.query("SELECT * FROM contacts WHERE first_name ILIKE '%pro%' OR lower(email) = 'probe@example.com' ORDER BY id DESC LIMIT 25");
    });
    await probe('pipeline_stages', async () => {
      const st = await one("INSERT INTO pipeline_stages (name, position, probability, kind) VALUES ('Probe stage', 99, 50, 'open') RETURNING id");
      await c.query("UPDATE pipeline_stages SET probability = 40 WHERE id = $1", [st.id]);
      await c.query('DELETE FROM pipeline_stages WHERE id = $1', [st.id]);
    });
    await probe('deals', async () => {
      const st = await one("SELECT id FROM pipeline_stages WHERE kind = 'open' ORDER BY position LIMIT 1");
      dl = await one('INSERT INTO deals (title, value, stage_id, contact_id, company_id) VALUES ($1, 100, $2, $3, $4) RETURNING id', ['Probe deal', st.id, ct?.id ?? null, co?.id ?? null]);
      await c.query('UPDATE deals SET value = 250, position = 2 WHERE id = $1', [dl!.id]);
      await c.query('SELECT s.id, s.name, count(d.id), coalesce(sum(d.value), 0) FROM pipeline_stages s LEFT JOIN deals d ON d.stage_id = s.id GROUP BY s.id ORDER BY s.position');
    });
    await probe('leads', async () => {
      const ld = await one("INSERT INTO leads (name, email, source, status, score) VALUES ('Probe lead', 'lead@example.com', 'website', 'new', 10) RETURNING id");
      await c.query("UPDATE leads SET status = 'converted', converted_contact_id = $2, converted_deal_id = $3 WHERE id = $1", [ld.id, ct?.id ?? null, dl?.id ?? null]);
      await c.query('DELETE FROM leads WHERE id = $1', [ld.id]);
    });
    await probe('tickets', async () => {
      const tk = await one("INSERT INTO tickets (subject, priority, contact_id) VALUES ('Probe ticket', 'high', $1) RETURNING id", [ct?.id ?? null]);
      await c.query("UPDATE tickets SET status = 'resolved', resolved_at = now() WHERE id = $1", [tk.id]);
      await c.query('DELETE FROM tickets WHERE id = $1', [tk.id]);
    });
    await probe('activities', async () => {
      const ac = await one("INSERT INTO activities (type, subject, deal_id, contact_id, due_at) VALUES ('task', 'Probe task', $1, $2, now()) RETURNING id", [dl?.id ?? null, ct?.id ?? null]);
      await c.query('UPDATE activities SET done_at = now() WHERE id = $1', [ac.id]);
      await c.query('SELECT * FROM activities WHERE done_at IS NULL ORDER BY due_at LIMIT 25');
      await c.query('DELETE FROM activities WHERE id = $1', [ac.id]);
    });
    await probe('products', async () => {
      pr = await one("INSERT INTO products (name, sku, price, tax_rate) VALUES ('Probe product', 'PROBE-SKU-1', 10, 18) RETURNING id");
      await c.query('UPDATE products SET price = 12, active = false WHERE id = $1', [pr!.id]);
    });
    await probe('quotes + quote_items', async () => {
      qt = await one("INSERT INTO quotes (number, title, contact_id, deal_id) VALUES ('Q-PROBE-1', 'Probe quote', $1, $2) RETURNING id", [ct?.id ?? null, dl?.id ?? null]);
      const qi = await one('INSERT INTO quote_items (quote_id, product_id, description, quantity, unit_price) VALUES ($1, $2, $3, 2, 10) RETURNING id', [qt!.id, pr?.id ?? null, 'Probe line']);
      await c.query('UPDATE quote_items SET quantity = 3 WHERE id = $1', [qi.id]);
      await c.query("UPDATE quotes SET status = 'sent', discount_pct = 5 WHERE id = $1", [qt!.id]);
      await c.query('DELETE FROM quote_items WHERE id = $1', [qi.id]);
      await c.query('DELETE FROM quotes WHERE id = $1', [qt!.id]);
    });
    await probe('settings', async () => {
      await c.query("INSERT INTO settings (key, value) VALUES ('probe', '1') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
      await c.query("DELETE FROM settings WHERE key = 'probe'");
    });
    await probe('audit_log', async () => {
      await c.query("INSERT INTO audit_log (actor_id, action, entity, entity_id) VALUES ('probe', 'probe', 'contacts', '0')");
      await c.query('SELECT * FROM audit_log ORDER BY at DESC LIMIT 25');
    });
    await probe('delete records', async () => {
      if (pr) await c.query('DELETE FROM products WHERE id = $1', [pr.id]);
      if (dl) await c.query('DELETE FROM deals WHERE id = $1', [dl.id]);
      if (ct) await c.query('DELETE FROM contacts WHERE id = $1', [ct.id]);
      if (co) await c.query('DELETE FROM companies WHERE id = $1', [co.id]);
    });
  } catch (e) {
    errors.push(`core probes could not run: ${(e as Error).message}`);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
  }
  return errors;
}

/** Gate G3: contract diff + probes. `extraCoreSql` = a candidate core change (RQ5 experiment). */
export async function coreContractCheck(c: Client, schema: string, extraCoreSql?: string): Promise<string[]> {
  return [...await coreContractDiff(c, schema, extraCoreSql), ...await coreProbes(c)];
}
