import 'server-only';
import type { PoolClient } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import * as schema from '@/shared/db/schema';
import { withTenant } from '@/lib/db';
import { env } from '@/env';
import { CORE_COLUMNS } from '@/shared/core-schema';
import { ENTITIES, refTable, scoreLead, type EntityDef, type EntityKey, type Field } from './entities';
import { canDelete, canEdit, type Crm } from './context';

export class CrmError extends Error {}

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const q = (ident: string) => {
  if (!IDENT.test(ident)) throw new CrmError('invalid identifier');
  return `"${ident}"`;
};

export type Row = Record<string, unknown> & { id: string };
export type ExtraColumn = { name: string; type: string };

export function tx<T>(crm: Crm, fn: (c: PoolClient) => Promise<T>) {
  return withTenant(crm.tenant, fn);
}

/** Typed Drizzle handle bound to a tenant transaction client (tables resolve via search_path). */
export function orm(c: PoolClient) {
  return drizzle(c, { schema });
}
export type Orm = ReturnType<typeof orm>;

/** Tenant transaction with a typed Drizzle handle. */
export function txOrm<T>(crm: Crm, fn: (d: Orm, c: PoolClient) => Promise<T>) {
  return withTenant(crm.tenant, (c) => fn(orm(c), c));
}

export async function writeAudit(c: PoolClient, crm: Crm, action: string, entity: string, entityId: string | null, changes?: unknown) {
  await orm(c).insert(schema.auditLog).values({ actorId: crm.user.id, action, entity, entityId, changes: changes === undefined ? null : changes });
}

/** Columns added to a core table by this workspace's AI add-ons (fields:<entity>). */
export async function extraColumns(c: PoolClient, table: string): Promise<ExtraColumn[]> {
  const core = new Set(CORE_COLUMNS[table] ?? []);
  const r = await c.query(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, [table]);
  return r.rows
    .filter((x) => !core.has(x.column_name) && IDENT.test(x.column_name) && x.data_type !== 'USER-DEFINED')
    .map((x) => ({ name: x.column_name, type: x.data_type }));
}

// ---------- validation built from the registry ----------
function fieldSchema(f: Field) {
  const empty = (v: unknown) => (v === '' || v === undefined ? null : v);
  switch (f.type) {
    case 'number': case 'money': case 'percent': {
      let s = z.coerce.number();
      if (f.min !== undefined) s = s.min(f.min);
      if (f.max !== undefined) s = s.max(f.max);
      return z.preprocess(empty, f.required ? s : s.nullable());
    }
    case 'email': return z.preprocess(empty, f.required ? z.email() : z.email().nullable());
    case 'date': return z.preprocess(empty, f.required ? z.iso.date() : z.iso.date().nullable());
    case 'datetime': return z.preprocess((v) => {
      const e = empty(v);
      if (e === null) return null;
      const d = new Date(String(e));
      return Number.isNaN(d.getTime()) ? 'invalid' : d.toISOString();
    }, f.required ? z.iso.datetime() : z.iso.datetime().nullable());
    case 'ref': return z.preprocess(empty, f.required ? z.coerce.number().int().positive() : z.coerce.number().int().positive().nullable());
    case 'select': {
      const vals = (f.options ?? []).map((o) => o.value) as [string, ...string[]];
      return z.preprocess(empty, f.required ? z.enum(vals) : z.enum(vals).nullable());
    }
    case 'tags': return z.preprocess(
      (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((t) => String(t).trim()).filter(Boolean),
      z.array(z.string().max(40)).max(20),
    );
    case 'user': return z.preprocess(empty, z.string().max(64).nullable());
    default: {
      const s = z.string().trim().max(f.max ?? 1000);
      return z.preprocess(empty, f.required ? s.min(1, `${f.label} is required`) : s.nullable());
    }
  }
}

export function validate(def: EntityDef, input: Record<string, unknown>, partial = false) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of def.fields) {
    if (f.readOnly || f.form === false) continue;
    shape[f.name] = partial ? fieldSchema(f).optional() : fieldSchema(f);
  }
  const parsed = z.object(shape).safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    const field = def.fields.find((f) => f.name === i.path[0]);
    throw new CrmError(`${field?.label ?? i.path.join('.')}: ${i.message}`);
  }
  return parsed.data as Record<string, unknown>;
}

function validateExtras(extras: ExtraColumn[], input: Record<string, unknown> | undefined) {
  const out: Record<string, unknown> = {};
  if (!input) return out;
  const allowed = new Map(extras.map((e) => [e.name, e.type]));
  for (const [k, v] of Object.entries(input)) {
    if (!allowed.has(k)) continue; // unknown keys ignored, never interpolated
    const s = v === '' || v === undefined ? null : String(v);
    if (s !== null && s.length > 4000) throw new CrmError(`${k} is too long`);
    out[k] = s; // Postgres casts text params to the column type (errors surface as validation)
  }
  return out;
}

// ---------- queries ----------
function selectList(def: EntityDef) {
  const refs = def.fields.filter((f) => f.type === 'ref')
    .map((f) => {
      const r = refTable(f);
      return `(SELECT ${r.titleSql} FROM ${q(r.table)} r WHERE r.id = t.${q(f.name)}) AS ${q(`${f.name}__label`)}`;
    });
  return ['t.*', `${def.titleSql} AS "__title"`, ...refs].join(', ');
}

export type ListOpts = { q?: string; page?: number; filters?: Record<string, string>; pageSize?: number; where?: string; params?: unknown[] };

export async function listRecords(crm: Crm, key: EntityKey, opts: ListOpts = {}) {
  const def = ENTITIES[key];
  const size = Math.min(opts.pageSize ?? env().PAGE_SIZE, 200);
  const page = Math.max(1, Math.min(opts.page ?? 1, 10000));
  const params: unknown[] = [...(opts.params ?? [])];
  const where: string[] = opts.where ? [opts.where] : [];
  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim().slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    where.push(`(${def.search.map((c) => `t.${q(c)}::text ILIKE $${params.length}`).join(' OR ')})`);
  }
  for (const [k, v] of Object.entries(opts.filters ?? {})) {
    if (!def.filters.includes(k) || v === '' || v === undefined) continue;
    params.push(v);
    where.push(`t.${q(k)}::text = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return tx(crm, async (c) => {
    const total = Number((await c.query(`SELECT count(*)::int AS n FROM ${q(def.table)} t ${w}`, params)).rows[0].n);
    const rows = (await c.query(
      `SELECT ${selectList(def)} FROM ${q(def.table)} t ${w} ORDER BY ${def.defaultOrder}, t.id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
      params,
    )).rows as Row[];
    const extras = await extraColumns(c, def.table);
    return { rows, total, page, pageSize: size, pages: Math.max(1, Math.ceil(total / size)), extras };
  });
}

export async function getRecord(crm: Crm, key: EntityKey, id: string) {
  const def = ENTITIES[key];
  if (!/^\d{1,18}$/.test(id)) return null;
  return tx(crm, async (c) => {
    const r = await c.query(`SELECT ${selectList(def)} FROM ${q(def.table)} t WHERE t.id = $1`, [id]);
    if (!r.rows[0]) return null;
    return { row: r.rows[0] as Row, extras: await extraColumns(c, def.table) };
  });
}

/** id/label options for ref selects (bounded). */
export async function refOptions(crm: Crm, tables: ('companies' | 'contacts' | 'deals' | 'pipeline_stages')[]) {
  return tx(crm, async (c) => {
    const out: Record<string, { value: string; label: string }[]> = {};
    for (const t of tables) {
      const title = t === 'pipeline_stages' ? 'name' : ENTITIES[t].titleSql.replaceAll('t.', '');
      const order = t === 'pipeline_stages' ? 'position' : '2';
      const r = await c.query(`SELECT id::text AS value, ${title} AS label FROM ${q(t)} ORDER BY ${order} LIMIT 1000`);
      out[t] = r.rows;
    }
    return out;
  });
}

// ---------- mutations ----------
function computed(key: EntityKey, values: Record<string, unknown>, prev?: Row) {
  if (key === 'leads') values.score = scoreLead({ ...(prev ?? {}), ...values } as Parameters<typeof scoreLead>[0]);
}

async function ticketSla(c: PoolClient, priority: string) {
  const r = await c.query("SELECT value FROM settings WHERE key = 'sla_hours'");
  const hours = Number(r.rows[0]?.value?.[priority] ?? 72);
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

export async function createRecord(crm: Crm, key: EntityKey, input: Record<string, unknown>, extraInput?: Record<string, unknown>) {
  const def = ENTITIES[key];
  const values = validate(def, input);
  if (def.ownerField && !values[def.ownerField]) values[def.ownerField] = crm.user.id;
  const of = def.ownerField;
  if (of && values[of] && !crm.members.some((m) => m.id === values[of])) throw new CrmError('Owner must be a workspace member');
  computed(key, values);
  return tx(crm, async (c) => {
    Object.assign(values, validateExtras(await extraColumns(c, def.table), extraInput));
    if (key === 'tickets') values.sla_due_at = await ticketSla(c, String(values.priority ?? 'medium'));
    if (key === 'activities') values.created_by = crm.user.id;
    // Omit empty values so column defaults apply (e.g. lifecycle, status, priority).
    for (const k of Object.keys(values)) if (values[k] === null || values[k] === undefined) delete values[k];
    const cols = Object.keys(values);
    const r = await c.query(
      `INSERT INTO ${q(def.table)} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map((k) => values[k]),
    );
    const id = String(r.rows[0].id);
    await writeAudit(c, crm, 'create', key, id, values);
    return id;
  });
}

export async function updateRecord(crm: Crm, key: EntityKey, id: string, input: Record<string, unknown>, extraInput?: Record<string, unknown>) {
  const def = ENTITIES[key];
  if (!/^\d{1,18}$/.test(id)) throw new CrmError('invalid id');
  const values = validate(def, input, true);
  return tx(crm, async (c) => {
    const prev = (await c.query(`SELECT * FROM ${q(def.table)} WHERE id = $1 FOR UPDATE`, [id])).rows[0] as Row | undefined;
    if (!prev) throw new CrmError('Record not found');
    if (def.ownerField && !canEdit(crm, prev[def.ownerField] as string | null)) throw new CrmError('You can only edit records you own');
    const of = def.ownerField;
    if (of && values[of] && !crm.members.some((m) => m.id === values[of])) throw new CrmError('Owner must be a workspace member');
    for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
    Object.assign(values, validateExtras(await extraColumns(c, def.table), extraInput));
    computed(key, values, prev);
    if (key === 'tickets') {
      if (values.priority && values.priority !== prev.priority) values.sla_due_at = await ticketSla(c, String(values.priority));
      if (values.status && ['resolved', 'closed'].includes(String(values.status)) && !prev.resolved_at) values.resolved_at = new Date().toISOString();
      if (values.status && ['open', 'pending'].includes(String(values.status))) values.resolved_at = null;
    }
    values.updated_at = new Date().toISOString();
    const cols = Object.keys(values);
    await c.query(
      `UPDATE ${q(def.table)} SET ${cols.map((k, i) => `${q(k)} = $${i + 2}`).join(', ')} WHERE id = $1`,
      [id, ...cols.map((k) => values[k])],
    );
    const changes = Object.fromEntries(cols.filter((k) => k !== 'updated_at' && String(prev[k]) !== String(values[k])).map((k) => [k, { from: prev[k], to: values[k] }]));
    await writeAudit(c, crm, 'update', key, id, changes);
  });
}

export async function deleteRecord(crm: Crm, key: EntityKey, id: string) {
  const def = ENTITIES[key];
  if (!/^\d{1,18}$/.test(id)) throw new CrmError('invalid id');
  return tx(crm, async (c) => {
    const prev = (await c.query(`SELECT * FROM ${q(def.table)} WHERE id = $1 FOR UPDATE`, [id])).rows[0] as Row | undefined;
    if (!prev) throw new CrmError('Record not found');
    const owner = def.ownerField ? (prev[def.ownerField] as string | null) : null;
    if (def.ownerField ? !canDelete(crm, owner) : crm.role === 'member') throw new CrmError('You do not have permission to delete this record');
    await c.query(`DELETE FROM ${q(def.table)} WHERE id = $1`, [id]);
    await writeAudit(c, crm, 'delete', key, id, { title: prev.name ?? prev.title ?? prev.subject ?? prev.first_name });
  });
}
