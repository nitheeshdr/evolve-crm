// Drizzle (typed) schema for the CORE CRM tables.
//
// Tables are declared WITHOUT a Postgres schema on purpose: queries run inside a
// tenant transaction whose search_path points at that tenant's private schema, so the
// same typed definitions work for every tenant. The SQL source of truth (replayed for
// staging copies) is src/shared/core-schema.ts; assertCoreSchemaInSync() verifies at
// startup that both agree. Columns added by AI add-ons are not here by design - they
// are discovered at runtime (see src/lib/crm/data.ts extraColumns).
import { sql } from 'drizzle-orm';
import {
  bigint, boolean, date, doublePrecision, integer, jsonb, numeric, pgSchema, pgTable, text, timestamp,
} from 'drizzle-orm/pg-core';

const id = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = (name: string) => bigint(name, { mode: 'number' });
const created = () => timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const updated = () => timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: 'number' });

export const companies = pgTable('companies', {
  id: id(),
  name: text('name').notNull(),
  domain: text('domain'),
  industry: text('industry'),
  size: text('size'),
  phone: text('phone'),
  address: text('address'),
  ownerId: text('owner_id'),
  tags: text('tags').array().notNull().default(sql`'{}'`),
  createdAt: created(),
  updatedAt: updated(),
});

export const contacts = pgTable('contacts', {
  id: id(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name'),
  email: text('email'),
  phone: text('phone'),
  title: text('title'),
  companyId: ref('company_id'),
  lifecycle: text('lifecycle', { enum: ['subscriber', 'lead', 'opportunity', 'customer', 'churned'] }).notNull().default('customer'),
  ownerId: text('owner_id'),
  tags: text('tags').array().notNull().default(sql`'{}'`),
  createdAt: created(),
  updatedAt: updated(),
});

export const leads = pgTable('leads', {
  id: id(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  companyName: text('company_name'),
  source: text('source', { enum: ['website', 'referral', 'event', 'cold_call', 'social', 'ads', 'other'] }).notNull().default('other'),
  status: text('status', { enum: ['new', 'contacted', 'qualified', 'unqualified', 'converted'] }).notNull().default('new'),
  score: integer('score').notNull().default(0),
  notes: text('notes'),
  ownerId: text('owner_id'),
  convertedContactId: ref('converted_contact_id'),
  convertedDealId: ref('converted_deal_id'),
  createdAt: created(),
  updatedAt: updated(),
});

export const pipelineStages = pgTable('pipeline_stages', {
  id: id(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  probability: integer('probability').notNull().default(0),
  kind: text('kind', { enum: ['open', 'won', 'lost'] }).notNull().default('open'),
});

export const deals = pgTable('deals', {
  id: id(),
  title: text('title').notNull(),
  value: money('value').notNull().default(0),
  stageId: ref('stage_id').notNull(),
  contactId: ref('contact_id'),
  companyId: ref('company_id'),
  ownerId: text('owner_id'),
  expectedClose: date('expected_close', { mode: 'string' }),
  lostReason: text('lost_reason'),
  position: doublePrecision('position').notNull().default(0),
  closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
  createdAt: created(),
  updatedAt: updated(),
});

export const tickets = pgTable('tickets', {
  id: id(),
  subject: text('subject').notNull(),
  description: text('description'),
  status: text('status', { enum: ['open', 'pending', 'resolved', 'closed'] }).notNull().default('open'),
  priority: text('priority', { enum: ['low', 'medium', 'high', 'urgent'] }).notNull().default('medium'),
  contactId: ref('contact_id'),
  companyId: ref('company_id'),
  assigneeId: text('assignee_id'),
  slaDueAt: timestamp('sla_due_at', { withTimezone: true, mode: 'date' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'date' }),
  createdAt: created(),
  updatedAt: updated(),
});

export const activities = pgTable('activities', {
  id: id(),
  type: text('type', { enum: ['task', 'call', 'meeting', 'note', 'email'] }).notNull(),
  subject: text('subject').notNull(),
  body: text('body'),
  dueAt: timestamp('due_at', { withTimezone: true, mode: 'date' }),
  doneAt: timestamp('done_at', { withTimezone: true, mode: 'date' }),
  priority: text('priority', { enum: ['low', 'medium', 'high', 'urgent'] }).notNull().default('medium'),
  ownerId: text('owner_id'),
  contactId: ref('contact_id'),
  companyId: ref('company_id'),
  dealId: ref('deal_id'),
  leadId: ref('lead_id'),
  ticketId: ref('ticket_id'),
  createdBy: text('created_by'),
  createdAt: created(),
  updatedAt: updated(),
});

export const products = pgTable('products', {
  id: id(),
  name: text('name').notNull(),
  sku: text('sku'),
  price: money('price').notNull().default(0),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2, mode: 'number' }).notNull().default(18),
  unit: text('unit').notNull().default('unit'),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
  updatedAt: updated(),
});

export const quotes = pgTable('quotes', {
  id: id(),
  number: text('number').notNull(),
  title: text('title').notNull(),
  contactId: ref('contact_id'),
  companyId: ref('company_id'),
  dealId: ref('deal_id'),
  status: text('status', { enum: ['draft', 'sent', 'accepted', 'rejected'] }).notNull().default('draft'),
  validUntil: date('valid_until', { mode: 'string' }),
  discountPct: numeric('discount_pct', { precision: 5, scale: 2, mode: 'number' }).notNull().default(0),
  notes: text('notes'),
  ownerId: text('owner_id'),
  createdAt: created(),
  updatedAt: updated(),
});

export const quoteItems = pgTable('quote_items', {
  id: id(),
  quoteId: ref('quote_id').notNull(),
  productId: ref('product_id'),
  description: text('description').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 2, mode: 'number' }).notNull().default(1),
  unitPrice: money('unit_price').notNull().default(0),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2, mode: 'number' }).notNull().default(18),
  position: integer('position').notNull().default(0),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
});

export const auditLog = pgTable('audit_log', {
  id: id(),
  at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  changes: jsonb('changes'),
});

/** Web app's own control tables (schema "app"). */
export const app = pgSchema('app');
export const orgTenant = app.table('org_tenant', {
  orgId: text('org_id').primaryKey(),
  tenantId: text('tenant_id').notNull().unique(),
  schemaName: text('schema_name').notNull(),
  dbRole: text('db_role').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const coreTables = { companies, contacts, leads, pipelineStages, deals, tickets, activities, products, quotes, quoteItems, settings, auditLog };
