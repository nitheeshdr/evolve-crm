import 'server-only';
import { Pool, type PoolClient } from 'pg';
import { env } from '@/env';

let appPool: Pool | undefined;
let authPool: Pool | undefined;

function base() {
  const e = env();
  return { host: e.PGHOST, port: e.PGPORT, database: e.PGDATABASE, user: e.WEB_DB_USER, password: e.WEB_DB_PASSWORD };
}

/** Pool for the web app's own tables (schema `app`). */
export function db(): Pool {
  appPool ??= new Pool({ ...base(), max: 10, options: '-c search_path=app' });
  return appPool;
}

/** Pool used by Better Auth (schema `auth`). */
export function authDb(): Pool {
  authPool ??= new Pool({ ...base(), max: 10, options: '-c search_path=auth' });
  return authPool;
}

export type TenantRef = { tenantId: string; schemaName: string; dbRole: string };

const IDENT = /^t_[a-z][a-z0-9_]{1,30}$/;

/**
 * Run `fn` with tenant-scoped DB rights. The web role has SET-only membership in each
 * tenant role, so tenant data is reachable only inside this transaction and only for
 * the tenant resolved from the server-side session, never from client input.
 */
export async function withTenant<T>(tenant: TenantRef, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  if (!IDENT.test(tenant.dbRole) || !IDENT.test(tenant.schemaName)) throw new Error('invalid tenant reference');
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE "${tenant.dbRole}"`);
    await c.query(`SET LOCAL search_path TO "${tenant.schemaName}"`);
    await c.query("SET LOCAL statement_timeout = '5s'");
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
