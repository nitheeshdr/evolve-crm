// Versioned migrations for the platform (control-plane) schema, owned by the engine role.
import { admin } from './db';

const MIGRATIONS = [
  {
    version: 1,
    name: 'initial platform schema',
    sql: `
CREATE TABLE platform.tenants (
  id                 text PRIMARY KEY,
  external_id        text UNIQUE,
  name               text NOT NULL,
  schema_name        text NOT NULL UNIQUE,
  db_role            text NOT NULL UNIQUE,
  db_password_enc    text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform.migrations (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id       text NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  seq             int  NOT NULL,
  source          text NOT NULL CHECK (source IN ('core', 'extension')),
  core_version    int,
  extension_slug  text,
  sql             text NOT NULL,
  applied_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seq)
);
CREATE TABLE platform.extensions (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id          text NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  slug               text NOT NULL,
  version            int  NOT NULL,
  title              text NOT NULL,
  description        text,
  target             text NOT NULL,
  prompt             text,
  migration_sql      text NOT NULL DEFAULT '',
  backend_code       text NOT NULL,
  frontend_code      text NOT NULL,
  frontend_compiled  text NOT NULL,
  tests              jsonb NOT NULL DEFAULT '[]',
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  job_id             uuid,
  created_by         text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug, version)
);
CREATE TABLE platform.jobs (
  id           uuid PRIMARY KEY,
  tenant_id    text NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  prompt       text,
  mode         text NOT NULL,
  model        text,
  status       text NOT NULL,
  attempts     int  NOT NULL DEFAULT 0,
  steps        jsonb NOT NULL DEFAULT '[]',
  result       jsonb,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE INDEX jobs_tenant_created ON platform.jobs (tenant_id, created_at DESC);
CREATE TABLE platform.audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  tenant_id   text,
  actor       text,
  action      text NOT NULL,
  detail      jsonb
);
CREATE INDEX audit_tenant_at ON platform.audit_log (tenant_id, at DESC);
`,
  },
];

export async function migratePlatform() {
  await admin.query(`CREATE TABLE IF NOT EXISTS platform.schema_version (
    version int PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await admin.query('SELECT version FROM platform.schema_version')).rows.map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    const c = await admin.connect();
    try {
      await c.query('BEGIN');
      await c.query(m.sql);
      await c.query('INSERT INTO platform.schema_version (version, name) VALUES ($1, $2)', [m.version, m.name]);
      await c.query('COMMIT');
      console.log(`platform migration ${m.version} applied: ${m.name}`);
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}
