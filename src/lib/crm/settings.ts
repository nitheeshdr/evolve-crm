import 'server-only';
import { asc, count, desc, eq, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { auditLog as auditTable, deals, pipelineStages, settings } from '@/shared/db/schema';
import { isAdmin, type Crm } from './context';
import { CrmError, txOrm, writeAudit } from './data';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD'] as const;
export type WorkspaceSettings = { currency: string; sla_hours: Record<'urgent' | 'high' | 'medium' | 'low', number> };

export async function getSettings(crm: Crm): Promise<WorkspaceSettings> {
  return txOrm(crm, async (d) => {
    const rows = await d.select().from(settings);
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
    return {
      currency: typeof m.currency === 'string' ? m.currency : 'INR',
      sla_hours: { urgent: 4, high: 24, medium: 72, low: 168, ...((m.sla_hours as object) ?? {}) },
    };
  });
}

function requireAdmin(crm: Crm) {
  if (!isAdmin(crm)) throw new CrmError('Only workspace admins can change settings');
}

const General = z.object({
  currency: z.enum(CURRENCIES),
  sla_urgent: z.coerce.number().int().min(1).max(8760),
  sla_high: z.coerce.number().int().min(1).max(8760),
  sla_medium: z.coerce.number().int().min(1).max(8760),
  sla_low: z.coerce.number().int().min(1).max(8760),
});

export async function saveGeneral(crm: Crm, input: unknown) {
  requireAdmin(crm);
  const v = General.parse(input);
  const sla = { urgent: v.sla_urgent, high: v.sla_high, medium: v.sla_medium, low: v.sla_low };
  return txOrm(crm, async (d, c) => {
    for (const [key, value] of [['currency', v.currency], ['sla_hours', sla]] as const) {
      await d.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    }
    await writeAudit(c, crm, 'update', 'settings', null, { currency: v.currency, sla });
  });
}

export async function listStages(crm: Crm) {
  return txOrm(crm, async (d) => {
    const rows = await d.select({
      id: pipelineStages.id, name: pipelineStages.name, position: pipelineStages.position,
      probability: pipelineStages.probability, kind: pipelineStages.kind,
      deals: sql<number>`(SELECT count(*)::int FROM ${deals} WHERE ${deals.stageId} = ${pipelineStages.id})`,
    }).from(pipelineStages).orderBy(asc(pipelineStages.position));
    return rows.map((r) => ({ ...r, id: String(r.id) }));
  });
}

const Stages = z.object({
  stages: z.array(z.object({
    id: z.string().regex(/^\d{1,18}$/).nullable(),
    name: z.string().trim().min(1).max(60),
    probability: z.coerce.number().int().min(0).max(100),
    kind: z.enum(['open', 'won', 'lost']),
  })).min(2).max(20),
});

/** Replace the pipeline definition. Stages with deals cannot be removed. */
export async function saveStages(crm: Crm, input: unknown) {
  requireAdmin(crm);
  const { stages } = Stages.parse(input);
  for (const k of ['open', 'won', 'lost'] as const) {
    if (!stages.some((s) => s.kind === k)) throw new CrmError('The pipeline needs at least one open, one won and one lost stage');
  }
  return txOrm(crm, async (d, c) => {
    const keep = stages.map((s) => s.id).filter((x): x is string => Boolean(x)).map(Number);
    const removable = await d.select({ id: pipelineStages.id, n: count(deals.id) })
      .from(pipelineStages).leftJoin(deals, eq(deals.stageId, pipelineStages.id))
      .where(keep.length ? notInArray(pipelineStages.id, keep) : undefined)
      .groupBy(pipelineStages.id);
    if (removable.some((r) => r.n > 0)) throw new CrmError('A stage that still has deals cannot be removed. Move its deals first.');
    for (const r of removable) await d.delete(pipelineStages).where(eq(pipelineStages.id, r.id));
    for (const [i, s] of stages.entries()) {
      const values = { name: s.name, probability: s.probability, kind: s.kind, position: i + 1 };
      if (s.id) await d.update(pipelineStages).set(values).where(eq(pipelineStages.id, Number(s.id)));
      else await d.insert(pipelineStages).values(values);
    }
    await writeAudit(c, crm, 'update', 'pipeline_stages', null, { stages: stages.map((s) => s.name) });
  });
}

export async function auditLog(crm: Crm, page = 1) {
  requireAdmin(crm);
  const size = 50;
  return txOrm(crm, async (d) => {
    const rows = await d.select().from(auditTable).orderBy(desc(auditTable.at)).limit(size).offset((Math.max(1, page) - 1) * size);
    return rows.map((r) => ({ id: String(r.id), at: r.at, actor_id: r.actorId, action: r.action, entity: r.entity, entity_id: r.entityId, changes: r.changes }));
  });
}
