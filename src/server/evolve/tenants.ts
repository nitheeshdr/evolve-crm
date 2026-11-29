import crypto from 'node:crypto';
import { admin, asRole, audit, tenantClient, type TenantRow } from './db';
import { dropRuntimeRoles, syncTenantRuntime } from './access';
import { config } from './config';
import { encrypt } from './secrets';
import { CORE_MIGRATIONS } from '@/shared/core-schema';

const ID_RE = /^[a-z][a-z0-9_]{1,30}$/;

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function publicTenant(t: TenantRow) {
  return { id: t.id, externalId: t.external_id, name: t.name, schema: t.schema_name, role: t.db_role, createdAt: t.created_at };
}

export async function getTenant(id: string): Promise<TenantRow> {
  const r = await admin.query<TenantRow>('SELECT * FROM platform.tenants WHERE id = $1', [id]);
  if (!r.rows[0]) throw new HttpError(404, 'tenant not found');
  return r.rows[0];
}

export async function listTenants() {
  const r = await admin.query<TenantRow>('SELECT * FROM platform.tenants ORDER BY created_at');
  return r.rows.map(publicTenant);
}

function newTenantId() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `t${Array.from(crypto.randomBytes(14), (b) => alphabet[b % alphabet.length]).join('')}`;
}

async function nextSeq(tenantId: string): Promise<number> {
  const r = await admin.query('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM platform.migrations WHERE tenant_id = $1', [tenantId]);
  return Number(r.rows[0].n);
}

/** Apply any core migrations this tenant has not had yet (new tenants: all of them). */
export async function upgradeTenantCore(t: TenantRow): Promise<number[]> {
  const have = new Set((await admin.query(
    "SELECT core_version FROM platform.migrations WHERE tenant_id = $1 AND source = 'core'", [t.id],
  )).rows.map((r) => r.core_version));
  const pending = CORE_MIGRATIONS.filter((m) => !have.has(m.version));
  if (!pending.length) return [];
  const c = tenantClient(t, t.schema_name);
  await c.connect();
  const applied: number[] = [];
  try {
    for (const m of pending) {
      await c.query('BEGIN');
      try {
        await c.query(m.sql);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw new Error(`core v${m.version} failed for tenant ${t.id}: ${(e as Error).message}`);
      }
      await admin.query(
        "INSERT INTO platform.migrations (tenant_id, seq, source, core_version, sql) VALUES ($1, $2, 'core', $3, $4)",
        [t.id, await nextSeq(t.id), m.version, m.sql],
      );
      applied.push(m.version);
    }
  } finally {
    await c.end();
  }
  return applied;
}

/** Create the tenant's add-on runtime roles and (re)apply their privileges on the live schema. */
export async function refreshRuntimeAccess(t: TenantRow) {
  const targets = (await admin.query(
    "SELECT DISTINCT target FROM platform.extensions WHERE tenant_id = $1 AND status = 'active'", [t.id],
  )).rows.map((r) => r.target as string);
  const c = tenantClient(t, t.schema_name);
  await c.connect();
  try {
    await c.query('BEGIN');
    await syncTenantRuntime(c, t, t.schema_name, targets);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

/**
 * Installs created before the engine switched to SET-only membership still have INHERIT on
 * tenant roles. Remove it where the engine may; otherwise print the one-line superuser fix.
 */
async function dropEngineInherit(all: TenantRow[]) {
  const r = await admin.query(
    `SELECT r.rolname AS role, g.rolname AS grantor FROM pg_auth_members m
       JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles u ON u.oid = m.member JOIN pg_roles g ON g.oid = m.grantor
      WHERE u.rolname = current_user AND m.inherit_option AND r.rolname = ANY($1)`, [all.map((t) => t.db_role)]);
  for (const row of r.rows) {
    try {
      await admin.query(`REVOKE INHERIT OPTION FOR ${row.role} FROM ${config.ENGINE_DB_USER} GRANTED BY ${row.grantor}`);
    } catch {
      try { await admin.query(`REVOKE INHERIT OPTION FOR ${row.role} FROM ${config.ENGINE_DB_USER}`); } catch (e) {
        console.warn(`engine still inherits ${row.role} (${(e as Error).message}). Fix once as superuser: REVOKE INHERIT OPTION FOR ${row.role} FROM ${config.ENGINE_DB_USER} GRANTED BY ${row.grantor};`);
      }
    }
  }
}

/** Roll out new core versions to every tenant (run at worker start). */
export async function upgradeAllTenants() {
  const all = (await admin.query<TenantRow>('SELECT * FROM platform.tenants ORDER BY created_at')).rows;
  await dropEngineInherit(all).catch((e) => console.error('dropEngineInherit', e.message));
  for (const t of all) {
    try {
      const v = await upgradeTenantCore(t);
      if (v.length) {
        console.log(`tenant ${t.id}: core upgraded to v${v.join(', v')}`);
        await audit(t.id, 'system', 'core.upgrade', { versions: v });
      }
      await refreshRuntimeAccess(t);
    } catch (e) {
      console.error((e as Error).message);
      await audit(t.id, 'system', 'core.upgrade_failed', { error: (e as Error).message });
    }
  }
}

/** Idempotent on externalId (the web app's organisation id). */
export async function createTenant({ id, externalId, name }: { id?: string; externalId?: string; name?: string }) {
  if (externalId) {
    const ex = await admin.query<TenantRow>('SELECT * FROM platform.tenants WHERE external_id = $1', [externalId]);
    if (ex.rows[0]) return publicTenant(ex.rows[0]);
  }
  const tid = id || newTenantId();
  if (!ID_RE.test(tid)) throw new HttpError(400, 'tenant id must match ^[a-z][a-z0-9_]{1,30}$');
  if ((await admin.query('SELECT 1 FROM platform.tenants WHERE id = $1', [tid])).rowCount) throw new HttpError(409, 'tenant already exists');

  const role = `t_${tid}`;
  const password = crypto.randomBytes(24).toString('hex');
  // Identifiers are regex-validated or from validated config; password is hex.
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20`);
  try {
    await admin.query(`GRANT CONNECT ON DATABASE ${config.PGDATABASE} TO ${role}`);
    await admin.query(`CREATE SCHEMA ${role} AUTHORIZATION ${role}`);
    await admin.query(`ALTER ROLE ${role} SET search_path = ${role}`);
    await admin.query(`ALTER ROLE ${role} SET statement_timeout = '5s'`);
    // Web tier may SET ROLE to this tenant inside a transaction, but does not inherit its rights.
    await admin.query(`GRANT ${role} TO ${config.WEB_DB_USER} WITH INHERIT FALSE, SET TRUE`);
    await admin.query(
      'INSERT INTO platform.tenants (id, external_id, name, schema_name, db_role, db_password_enc) VALUES ($1, $2, $3, $4, $4, $5)',
      [tid, externalId || null, String(name || tid).slice(0, 200), role, encrypt(password)],
    );
    const t = await getTenant(tid);
    await upgradeTenantCore(t);
    await refreshRuntimeAccess(t);
    await audit(tid, 'system', 'tenant.create', { externalId: externalId || null });
    return publicTenant(t);
  } catch (e) {
    await admin.query('DELETE FROM platform.tenants WHERE id = $1', [tid]).catch(() => {});
    await asRole(role, [`DROP SCHEMA IF EXISTS ${role} CASCADE`]).catch(() => {});
    await asRole(role, [`DROP OWNED BY ${role}`]).catch(() => {});
    await admin.query(`REVOKE CONNECT ON DATABASE ${config.PGDATABASE} FROM ${role}`).catch(() => {});
    await dropRuntimeRoles(tid).catch(() => {});
    await admin.query(`DROP ROLE IF EXISTS ${role}`).catch((err: Error) => console.error(`cleanup: could not drop ${role}: ${err.message}`));
    throw e;
  }
}

/** Permanently delete a tenant (schema, role, platform rows). Used for expiring demo orgs. */
export async function deleteTenant(id: string) {
  const t = await getTenant(id);
  await asRole(t.db_role, [`DROP SCHEMA IF EXISTS ${t.schema_name} CASCADE`]);
  await asRole(t.db_role, [`DROP OWNED BY ${t.db_role}`]).catch(() => {});
  await admin.query(`REVOKE CONNECT ON DATABASE ${config.PGDATABASE} FROM ${t.db_role}`).catch(() => {});
  await dropRuntimeRoles(t.id);
  await admin.query(`DROP ROLE IF EXISTS ${t.db_role}`);
  await admin.query('DELETE FROM platform.tenants WHERE id = $1', [id]);
  await audit(id, 'system', 'tenant.delete');
}

export async function ensureDemoTenants() {
  for (const [id, name] of [['acme', 'Acme Corp'], ['globex', 'Globex Inc']]) {
    const r = await admin.query('SELECT 1 FROM platform.tenants WHERE id = $1', [id]);
    if (!r.rowCount) {
      await createTenant({ id, name });
      console.log(`created demo tenant ${id}`);
    }
  }
}

export type ColumnInfo = { name: string; type: string; nullable: boolean; default: string | null; identity: boolean };

/** CHECK constraints per table (allowed values, ranges) so generated code respects them. */
export async function describeChecks(schema: string): Promise<Record<string, string[]>> {
  const r = await admin.query(
    `SELECT c.relname AS table_name, pg_get_constraintdef(k.oid) AS def
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND k.contype = 'c' ORDER BY 1, 2`, [schema]);
  const out: Record<string, string[]> = {};
  for (const x of r.rows) {
    // Compact "CHECK ((lifecycle = ANY (ARRAY['a'::text, ...])))" into "lifecycle IN ('a', ...)".
    const def = String(x.def)
      .replace(/^CHECK \(\((.*)\)\)$/, '$1')
      .replace(/(\w+) = ANY \(ARRAY\[(.*?)\]\)/g, (_m, col, list) => `${col} IN (${String(list).replace(/::text/g, '')})`)
      .replace(/::(text|numeric|integer)/g, '');
    (out[x.table_name] ||= []).push(def);
  }
  return out;
}

/**
 * Column-level view of the tenant's private schema (fed to the LLM). Read from pg_catalog: the
 * engine has no inherited rights on tenant tables, so information_schema would hide them.
 * Type names match information_schema.data_type (no typmod; arrays reported as ARRAY).
 */
export async function describeSchema(schema: string): Promise<Record<string, ColumnInfo[]>> {
  const r = await admin.query(
    `SELECT c.relname AS table_name, a.attname AS column_name,
            CASE WHEN t.typcategory = 'A' THEN 'ARRAY' ELSE format_type(a.atttypid, NULL) END AS data_type,
            NOT a.attnotnull AS nullable, pg_get_expr(d.adbin, d.adrelid) AS column_default, a.attidentity <> '' AS identity
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_type t ON t.oid = a.atttypid
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY c.relname, a.attnum`,
    [schema],
  );
  const tables: Record<string, ColumnInfo[]> = {};
  for (const c of r.rows) {
    (tables[c.table_name] ||= []).push({
      name: c.column_name, type: c.data_type, nullable: c.nullable, default: c.column_default, identity: c.identity,
    });
  }
  return tables;
}
