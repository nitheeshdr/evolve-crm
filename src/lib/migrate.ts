import 'server-only';
import { getMigrations } from 'better-auth/db/migration';
import { db } from './db';
import { getAuth } from './auth';

const APP_MIGRATIONS = [
  {
    version: 1,
    sql: `CREATE TABLE app.org_tenant (
      org_id       text PRIMARY KEY,
      tenant_id    text NOT NULL UNIQUE,
      schema_name  text NOT NULL,
      db_role      text NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now()
    );`,
  },
];

/** Runs at server start (instrumentation). Auth tables + app tables, versioned. */
export async function migrate() {
  const { runMigrations } = await getMigrations(getAuth().options);
  await runMigrations();

  await db().query('CREATE TABLE IF NOT EXISTS app.schema_version (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db().query('SELECT version FROM app.schema_version')).rows.map((r) => r.version));
  for (const m of APP_MIGRATIONS) {
    if (done.has(m.version)) continue;
    const c = await db().connect();
    try {
      await c.query('BEGIN');
      await c.query(m.sql);
      await c.query('INSERT INTO app.schema_version (version) VALUES ($1)', [m.version]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  console.log('web: migrations up to date');
}
