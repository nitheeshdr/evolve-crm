import 'server-only';
import { z } from 'zod';
import { canEdit, type Crm } from './context';
import { asc, eq, sql } from 'drizzle-orm';
import { activities, companies, contacts, deals, leads, pipelineStages } from '@/shared/db/schema';
import { CrmError, tx, txOrm, writeAudit } from './data';
import { scoreLead } from './entities';

const Id = z.string().regex(/^\d{1,18}$/);

// ---------- Deals pipeline ----------
export async function pipelineBoard(crm: Crm) {
  return tx(crm, async (c) => {
    const stages = (await c.query('SELECT id::text, name, position, probability, kind FROM pipeline_stages ORDER BY position')).rows;
    const deals = (await c.query(
      `SELECT d.id::text, d.title, d.value::float AS value, d.stage_id::text, d.owner_id, d.expected_close,
              co.name AS company, ct.first_name || COALESCE(' ' || ct.last_name, '') AS contact
         FROM deals d LEFT JOIN companies co ON co.id = d.company_id LEFT JOIN contacts ct ON ct.id = d.contact_id
        ORDER BY d.position, d.id LIMIT 2000`)).rows;
    return { stages, deals };
  });
}

export async function moveDeal(crm: Crm, input: unknown) {
  const { id, stageId, position } = z.object({ id: Id, stageId: Id, position: z.number().finite() }).parse(input);
  return txOrm(crm, async (d, c) => {
    const [deal] = await d.select({ ownerId: deals.ownerId, stageId: deals.stageId }).from(deals).where(eq(deals.id, Number(id))).for('update');
    if (!deal) throw new CrmError('Deal not found');
    if (!canEdit(crm, deal.ownerId)) throw new CrmError('You can only move deals you own');
    const [stage] = await d.select({ kind: pipelineStages.kind, name: pipelineStages.name }).from(pipelineStages).where(eq(pipelineStages.id, Number(stageId)));
    if (!stage) throw new CrmError('Stage not found');
    const closing = stage.kind === 'won' || stage.kind === 'lost';
    await d.update(deals).set({
      stageId: Number(stageId), position, updatedAt: new Date(),
      closedAt: closing ? sql`COALESCE(${deals.closedAt}, now())` : null,
    }).where(eq(deals.id, Number(id)));
    if (deal.stageId !== Number(stageId)) await writeAudit(c, crm, 'move', 'deals', id, { stage: stage.name });
  });
}

// ---------- Leads ----------
export async function convertLead(crm: Crm, input: unknown) {
  const { id, createDeal, dealValue } = z.object({
    id: Id, createDeal: z.boolean(), dealValue: z.coerce.number().min(0).max(1e12).default(0),
  }).parse(input);
  return txOrm(crm, async (d, c) => {
    const [lead] = await d.select().from(leads).where(eq(leads.id, Number(id))).for('update');
    if (!lead) throw new CrmError('Lead not found');
    if (lead.status === 'converted') throw new CrmError('Lead is already converted');
    if (!canEdit(crm, lead.ownerId)) throw new CrmError('You can only convert leads you own');
    const owner = lead.ownerId || crm.user.id;

    let companyId: number | null = null;
    if (lead.companyName) {
      const [existing] = await d.select({ id: companies.id }).from(companies).where(sql`lower(${companies.name}) = lower(${lead.companyName})`).limit(1);
      companyId = existing?.id ?? (await d.insert(companies).values({ name: lead.companyName, ownerId: owner }).returning({ id: companies.id }))[0].id;
    }
    const [first, ...rest] = lead.name.trim().split(/\s+/);
    const [contact] = await d.insert(contacts).values({
      firstName: first, lastName: rest.join(' ') || null, email: lead.email, phone: lead.phone, companyId, lifecycle: 'opportunity', ownerId: owner,
    }).returning({ id: contacts.id });

    let dealId: number | null = null;
    if (createDeal) {
      const [stage] = await d.select({ id: pipelineStages.id }).from(pipelineStages).where(eq(pipelineStages.kind, 'open')).orderBy(asc(pipelineStages.position)).limit(1);
      dealId = (await d.insert(deals).values({
        title: `${lead.companyName || lead.name} - new deal`, value: dealValue, stageId: stage.id, contactId: contact.id, companyId, ownerId: owner,
      }).returning({ id: deals.id }))[0].id;
    }
    await d.update(leads).set({
      status: 'converted', updatedAt: new Date(), convertedContactId: contact.id, convertedDealId: dealId,
      score: scoreLead({ source: lead.source, status: 'converted', email: lead.email, phone: lead.phone, company_name: lead.companyName }),
    }).where(eq(leads.id, Number(id)));
    await d.insert(activities).values({
      type: 'note', subject: 'Converted from lead', body: `Lead source: ${lead.source}. Score: ${lead.score}.`,
      contactId: contact.id, dealId, ownerId: owner, createdBy: crm.user.id, doneAt: new Date(),
    });
    await writeAudit(c, crm, 'convert', 'leads', id, { contactId: contact.id, dealId, companyId });
    return { contactId: String(contact.id), dealId: dealId ? String(dealId) : null };
  });
}

// ---------- Activities ----------
export async function toggleActivity(crm: Crm, input: unknown) {
  const { id } = z.object({ id: Id }).parse(input);
  return txOrm(crm, async (d, c) => {
    const [a] = await d.select({ ownerId: activities.ownerId, doneAt: activities.doneAt }).from(activities).where(eq(activities.id, Number(id))).for('update');
    if (!a) throw new CrmError('Activity not found');
    if (!canEdit(crm, a.ownerId)) throw new CrmError('You can only complete your own activities');
    await d.update(activities).set({ doneAt: a.doneAt ? null : new Date(), updatedAt: new Date() }).where(eq(activities.id, Number(id)));
    await writeAudit(c, crm, a.doneAt ? 'reopen' : 'complete', 'activities', id);
  });
}

export type ActivityRow = {
  id: string; type: string; subject: string; body: string | null; due_at: string | null; done_at: string | null;
  priority: string; owner_id: string | null; contact_id: string | null; deal_id: string | null; company_id: string | null;
  contact: string | null; deal: string | null; company: string | null; created_at: string;
};

const ACTIVITY_SELECT = `SELECT a.id::text, a.type, a.subject, a.body, a.due_at, a.done_at, a.priority, a.owner_id,
  a.contact_id::text, a.deal_id::text, a.company_id::text, a.created_at,
  ct.first_name || COALESCE(' ' || ct.last_name, '') AS contact, d.title AS deal, co.name AS company
  FROM activities a LEFT JOIN contacts ct ON ct.id = a.contact_id LEFT JOIN deals d ON d.id = a.deal_id
  LEFT JOIN companies co ON co.id = a.company_id`;

export async function listActivities(crm: Crm, view: string, from?: Date, to?: Date): Promise<ActivityRow[]> {
  const where: Record<string, string> = {
    open: 'a.done_at IS NULL',
    overdue: 'a.done_at IS NULL AND a.due_at < now()',
    today: "a.done_at IS NULL AND a.due_at::date = current_date",
    upcoming: 'a.done_at IS NULL AND a.due_at > now()',
    done: 'a.done_at IS NOT NULL',
    mine: 'a.done_at IS NULL AND a.owner_id = $1',
    range: 'a.due_at >= $2 AND a.due_at < $3',
  };
  const w = where[view] ?? where.open;
  const params: unknown[] = [crm.user.id];
  if (view === 'range') params.push(from?.toISOString(), to?.toISOString());
  return tx(crm, async (c) => (await c.query(
    `${ACTIVITY_SELECT} WHERE ${w} AND ($1::text IS NOT NULL) ORDER BY a.done_at DESC NULLS FIRST, a.due_at ASC NULLS LAST LIMIT 500`, params)).rows);
}

/** Timeline for a record: its activities (newest first). */
export async function timeline(crm: Crm, entity: 'contacts' | 'companies' | 'deals' | 'tickets' | 'leads', id: string): Promise<ActivityRow[]> {
  const col = { contacts: 'contact_id', companies: 'company_id', deals: 'deal_id', tickets: 'ticket_id', leads: 'lead_id' }[entity];
  return tx(crm, async (c) => (await c.query(
    `${ACTIVITY_SELECT} WHERE a.${col} = $1 ORDER BY COALESCE(a.done_at, a.due_at, a.created_at) DESC LIMIT 200`, [id])).rows);
}

/** Related records shown on detail pages. */
export async function related(crm: Crm, entity: 'contacts' | 'companies' | 'deals', id: string) {
  return tx(crm, async (c) => {
    const out: Record<string, { id: string; title: string; meta: string | null }[]> = {};
    if (entity === 'companies') {
      out.contacts = (await c.query("SELECT id::text, first_name || COALESCE(' ' || last_name, '') AS title, email AS meta FROM contacts WHERE company_id = $1 ORDER BY 2 LIMIT 100", [id])).rows;
      out.deals = (await c.query('SELECT d.id::text, d.title, s.name AS meta FROM deals d JOIN pipeline_stages s ON s.id = d.stage_id WHERE d.company_id = $1 ORDER BY d.created_at DESC LIMIT 100', [id])).rows;
      out.tickets = (await c.query('SELECT id::text, subject AS title, status AS meta FROM tickets WHERE company_id = $1 ORDER BY created_at DESC LIMIT 100', [id])).rows;
    }
    if (entity === 'contacts') {
      out.deals = (await c.query('SELECT d.id::text, d.title, s.name AS meta FROM deals d JOIN pipeline_stages s ON s.id = d.stage_id WHERE d.contact_id = $1 ORDER BY d.created_at DESC LIMIT 100', [id])).rows;
      out.tickets = (await c.query('SELECT id::text, subject AS title, status AS meta FROM tickets WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 100', [id])).rows;
      out.quotes = (await c.query('SELECT id::text, number || \' · \' || title AS title, status AS meta FROM quotes WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 100', [id])).rows;
    }
    if (entity === 'deals') {
      out.quotes = (await c.query('SELECT id::text, number || \' · \' || title AS title, status AS meta FROM quotes WHERE deal_id = $1 ORDER BY created_at DESC LIMIT 100', [id])).rows;
    }
    return out;
  });
}

// ---------- Dashboard ----------
export async function dashboard(crm: Crm) {
  return tx(crm, async (c) => {
    const one = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0];
    const kpi = await one(`
      SELECT
        (SELECT COALESCE(sum(d.value),0)::float FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='open') AS open_value,
        (SELECT count(*)::int FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='open') AS open_count,
        (SELECT COALESCE(sum(d.value),0)::float FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='won' AND d.closed_at >= date_trunc('month', now())) AS won_month,
        (SELECT COALESCE(sum(d.value * s.probability / 100.0),0)::float FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='open') AS weighted,
        (SELECT count(*)::int FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='won' AND d.closed_at > now() - interval '90 days') AS won90,
        (SELECT count(*)::int FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE s.kind='lost' AND d.closed_at > now() - interval '90 days') AS lost90,
        (SELECT count(*)::int FROM activities WHERE done_at IS NULL AND due_at::date = current_date) AS due_today,
        (SELECT count(*)::int FROM activities WHERE done_at IS NULL AND due_at < now()) AS overdue,
        (SELECT count(*)::int FROM tickets WHERE status IN ('open','pending')) AS open_tickets,
        (SELECT count(*)::int FROM tickets WHERE status IN ('open','pending') AND sla_due_at < now()) AS breached_tickets,
        (SELECT count(*)::int FROM contacts) AS contacts,
        (SELECT count(*)::int FROM leads WHERE status NOT IN ('converted','unqualified')) AS open_leads`);
    const byStage = (await c.query(`
      SELECT s.name, s.kind, count(d.id)::int AS deals, COALESCE(sum(d.value),0)::float AS value
        FROM pipeline_stages s LEFT JOIN deals d ON d.stage_id = s.id GROUP BY s.id ORDER BY s.position`)).rows;
    const mine = (await c.query(`${ACTIVITY_SELECT} WHERE a.done_at IS NULL AND (a.owner_id = $1 OR a.owner_id IS NULL)
      ORDER BY a.due_at ASC NULLS LAST LIMIT 8`, [crm.user.id])).rows as ActivityRow[];
    const recent = (await c.query('SELECT at, actor_id, action, entity, entity_id FROM audit_log ORDER BY at DESC LIMIT 10')).rows;
    return { kpi, byStage, mine, recent };
  });
}
