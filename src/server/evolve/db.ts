import { Pool, Client } from 'pg';
import { config } from './config';
import { decrypt } from './secrets';

export type TenantRow = {
  id: string;
  external_id: string | null;
  name: string;
  schema_name: string;
  db_role: string;
  db_password_enc: string;
  created_at: Date;
};

const PG = { host: config.PGHOST, port: config.PGPORT, database: config.PGDATABASE };

/**
 * Control-plane pool: the engine's own least-privilege role (never the superuser).
 * createrole_self_grant=set: roles the engine creates are SET-able but NOT inherited, so a
 * control-plane query cannot read tenant data; owner-only statements go through asRole().
 */
export const admin = new Pool({
  ...PG,
  user: config.ENGINE_DB_USER,
  password: config.ENGINE_DB_PASSWORD,
  max: 10,
  options: '-c search_path=platform -c createrole_self_grant=set',
});

const ROLE_RE = /^t_[a-z][a-z0-9_]{1,30}$/;

/** Run statements as a tenant role inside one engine transaction (explicit, never inherited). */
export async function asRole(role: string, statements: string[]) {
  if (!ROLE_RE.test(role)) throw new Error('invalid tenant role');
  const c = await admin.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE ${role}`);
    for (const s of statements) await c.query(s);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Drop a staging schema (owned by the tenant role). */
export async function dropStaging(role: string, schema: string) {
  if (!/^stg_[a-z0-9_]+$/.test(schema)) throw new Error('invalid staging schema');
  await asRole(role, [`DROP SCHEMA IF EXISTS ${schema} CASCADE`]);
}

const pools = new Map<string, Pool>();

export function creds(t: TenantRow) {
  return { user: t.db_role, password: decrypt(t.db_password_enc) };
}

/** Pool that logs in AS the tenant's own Postgres role (CRM owner rights: migrations only). */
export function tenantPool(t: TenantRow): Pool {
  let p = pools.get(t.id);
  if (!p) {
    p = new Pool({ ...PG, ...creds(t), max: 3, idleTimeoutMillis: 30000, options: `-c search_path=${t.schema_name}` });
    pools.set(t.id, p);
  }
  return p;
}

/** Single client for a tenant role pointed at an arbitrary schema (live or staging). */
export function tenantClient(t: TenantRow, schema: string): Client {
  return new Client({ ...PG, ...creds(t), options: `-c search_path=${schema}` });
}

export async function waitForDb() {
  for (let i = 0; i < 60; i++) {
    try { await admin.query('SELECT 1'); return; } catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  throw new Error('database not reachable');
}

export async function audit(tenantId: string | null, actor: string, action: string, detail?: unknown) {
  await admin.query('INSERT INTO platform.audit_log (tenant_id, actor, action, detail) VALUES ($1,$2,$3,$4)',
    [tenantId, actor, action, detail === undefined ? null : JSON.stringify(detail)])
    .catch((e: Error) => console.error('audit', e.message));
}
