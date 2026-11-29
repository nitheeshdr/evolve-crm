// Runtime privileges of generated add-on code.
//
// Add-on handlers never run as the tenant's owner role (t_<id>, which the CRM uses and which
// owns every table). They run as a per-tenant RUNTIME role with a fixed policy:
//   x_<id>               (page, widget, record-tab, fields add-ons)
//     - read every table of the tenant
//     - full read/write on the add-on's own tables
//     - INSERT into core entity tables (create a contact, an activity, ...)
//     - UPDATE only the columns add-ons added to core tables; never core columns
//     - no DELETE/TRUNCATE on core tables, no writes to pipeline_stages/settings/audit_log
//     - no DDL (owns nothing; schema changes go through the validated migration)
//   xr_<id>_<module>     (replace:<module> add-ons) = the above + UPDATE/DELETE on that
//                        module's own core tables, because it re-implements that page.
// The engine creates these roles but keeps no SET/INHERIT on them.
import type { Client, PoolClient } from 'pg';
import { admin, type TenantRow } from './db';
import { config } from './config';
import { derivePassword } from './secrets';
import {
  CORE_COLUMNS, CORE_READONLY_TABLES, CORE_TABLES, REPLACEABLE_MODULES, REPLACE_MODULE_TABLES,
} from '@/shared/core-schema';

type Module = (typeof REPLACEABLE_MODULES)[number];
const SCHEMA_RE = /^(t|stg)_[a-z0-9_]{1,60}$/;
const qi = (x: string) => `"${x.replace(/"/g, '""')}"`;

export function moduleOf(target: string): Module | null {
  if (!target.startsWith('replace:')) return null;
  const m = target.slice('replace:'.length);
  return (REPLACEABLE_MODULES as readonly string[]).includes(m) ? (m as Module) : null;
}

export function runtimeRole(tenantId: string, target: string): string {
  const m = moduleOf(target);
  return m ? `xr_${tenantId}_${m}` : `x_${tenantId}`;
}

/** Credentials the sandbox / UI gate use to run one add-on's backend code. */
export function runtimeCreds(t: TenantRow, target: string) {
  const user = runtimeRole(t.id, target);
  return { user, password: derivePassword(user) };
}

function candidateRoles(tenantId: string) {
  return [`x_${tenantId}`, ...REPLACEABLE_MODULES.map((m) => `xr_${tenantId}_${m}`)];
}

export async function existingRuntimeRoles(tenantId: string): Promise<string[]> {
  const r = await admin.query('SELECT rolname FROM pg_roles WHERE rolname = ANY($1) ORDER BY 1', [candidateRoles(tenantId)]);
  return r.rows.map((x) => x.rolname as string);
}

/** Create the runtime role for an add-on target if it does not exist yet. */
export async function ensureRuntimeRole(t: TenantRow, target: string): Promise<string> {
  const role = runtimeRole(t.id, target);
  if ((await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])).rowCount) return role;
  const c = await admin.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL createrole_self_grant = ''"); // engine keeps ADMIN (to drop it) but cannot act as it
    // Identifiers are built from a validated tenant id and a fixed module list; the password is hex.
    await c.query(`CREATE ROLE ${role} LOGIN PASSWORD '${derivePassword(role)}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT ${config.RUNTIME_DB_CONNECTIONS}`);
    await c.query(`GRANT CONNECT ON DATABASE ${config.PGDATABASE} TO ${role}`);
    const settings: [string, string][] = [
      ['search_path', t.schema_name], ['statement_timeout', '5s'], ['lock_timeout', '2s'],
      ['idle_in_transaction_session_timeout', '10s'], ['work_mem', '8MB'],
    ];
    for (const [k, v] of settings) await c.query(`ALTER ROLE ${role} SET ${k} = '${v}'`);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if ((e as { code?: string }).code !== '42710') throw e; // 42710: created concurrently, fine
  } finally {
    c.release();
  }
  return role;
}

/**
 * (Re)apply the runtime policy for `roles` on one schema. Must run as the tenant owner role
 * (the client of a tenant connection), inside the same transaction as any migration it follows.
 */
export async function syncRuntimeGrants(c: Client | PoolClient, schema: string, roles: string[]) {
  if (!SCHEMA_RE.test(schema)) throw new Error('invalid schema');
  const rel = await c.query(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm')`, [schema]);
  const tables = new Set(rel.rows.map((r) => r.relname as string));
  const core = CORE_TABLES.filter((t) => tables.has(t));
  const readonly = CORE_READONLY_TABLES.filter((t) => tables.has(t));
  const cols = await c.query(
    `SELECT c.relname, a.attname FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = ANY($2) AND a.attnum > 0 AND NOT a.attisdropped`, [schema, core]);
  const extras: Record<string, string[]> = {};
  for (const r of cols.rows) {
    const coreCols = CORE_COLUMNS[r.relname];
    if (coreCols && !coreCols.includes(r.attname)) (extras[r.relname] ||= []).push(r.attname);
  }
  const t = (name: string) => `${schema}.${qi(name)}`;

  for (const role of roles) {
    if (!/^xr?_[a-z][a-z0-9_]{1,50}$/.test(role)) throw new Error('invalid runtime role');
    const module = role.startsWith('xr_') ? (role.split('_').pop() as Module) : null;
    const s: string[] = [
      `GRANT USAGE ON SCHEMA ${schema} TO ${role}`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`,
      `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`,
    ];
    if (core.length) s.push(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE ${core.map(t).join(', ')} FROM ${role}`);
    if (readonly.length) s.push(`REVOKE INSERT ON TABLE ${readonly.map(t).join(', ')} FROM ${role}`);
    for (const [table, list] of Object.entries(extras)) {
      s.push(`GRANT UPDATE (${list.map(qi).join(', ')}) ON TABLE ${t(table)} TO ${role}`);
    }
    const full = module ? REPLACE_MODULE_TABLES[module].filter((x) => tables.has(x)) : [];
    if (full.length) s.push(`GRANT UPDATE, DELETE ON TABLE ${full.map(t).join(', ')} TO ${role}`);
    for (const stmt of s) await c.query(stmt);
  }
}

/** Ensure the roles for `targets` (plus the base role) exist, then apply the policy for all of the tenant's runtime roles. */
export async function syncTenantRuntime(c: Client | PoolClient, t: TenantRow, schema: string, targets: string[] = []) {
  for (const target of new Set(['page', ...targets])) await ensureRuntimeRole(t, target);
  await syncRuntimeGrants(c, schema, await existingRuntimeRoles(t.id));
}

/** Drop a tenant's runtime roles (after its schema is gone). */
export async function dropRuntimeRoles(tenantId: string) {
  for (const role of await existingRuntimeRoles(tenantId)) {
    await admin.query(`REVOKE CONNECT ON DATABASE ${config.PGDATABASE} FROM ${role}`).catch(() => {});
    await admin.query(`DROP ROLE IF EXISTS ${role}`).catch((e: Error) => console.error(`could not drop ${role}: ${e.message}`));
  }
}
