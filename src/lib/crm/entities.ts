// Entity registry: the single source of truth for core CRM records.
// Drives validation, SQL column allow-lists, forms and tables. Safe to import on the client.

export type FieldType =
  | 'text' | 'email' | 'tel' | 'url' | 'number' | 'money' | 'percent'
  | 'date' | 'datetime' | 'select' | 'textarea' | 'ref' | 'user' | 'tags';

export type Option = { value: string; label: string };

export type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Option[];
  ref?: EntityKey;          // for type 'ref'
  max?: number;             // max length (text) or max value (number)
  min?: number;
  list?: boolean;           // show as a table column
  readOnly?: boolean;       // computed by the server
  form?: boolean;           // default true
  placeholder?: string;
  default?: string;         // initial value in create forms
};

export type EntityKey = 'companies' | 'contacts' | 'leads' | 'deals' | 'activities' | 'tickets' | 'products';

export type EntityDef = {
  key: EntityKey;
  table: string;
  label: string;
  singular: string;
  /** SQL expression (over alias t) used as the record's display name. */
  titleSql: string;
  search: string[];
  /** Columns that may be used as equality filters from the URL. */
  filters: string[];
  defaultOrder: string;
  ownerField?: string;      // for permissions ("owner" may edit their records)
  fields: Field[];
  hasDetailPage?: boolean;
};

const opts = (...v: string[]): Option[] => v.map((x) => ({ value: x, label: x.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }));

export const PRIORITIES = opts('low', 'medium', 'high', 'urgent');
export const LEAD_SOURCES = opts('website', 'referral', 'event', 'cold_call', 'social', 'ads', 'other');
export const LEAD_STATUSES = opts('new', 'contacted', 'qualified', 'unqualified', 'converted');
export const LIFECYCLES = opts('subscriber', 'lead', 'opportunity', 'customer', 'churned');
export const ACTIVITY_TYPES = opts('task', 'call', 'meeting', 'note', 'email');
export const TICKET_STATUSES = opts('open', 'pending', 'resolved', 'closed');

export const ENTITIES: Record<EntityKey, EntityDef> = {
  companies: {
    key: 'companies', table: 'companies', label: 'Companies', singular: 'Company',
    titleSql: 't.name', search: ['name', 'domain', 'industry'], filters: ['industry', 'owner_id'],
    defaultOrder: 't.name ASC', ownerField: 'owner_id', hasDetailPage: true,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, max: 200, list: true },
      { name: 'domain', label: 'Website', type: 'text', max: 200, list: true, placeholder: 'example.com' },
      { name: 'industry', label: 'Industry', type: 'text', max: 100, list: true },
      { name: 'size', label: 'Size', type: 'select', options: opts('1-10', '11-50', '51-200', '201-500', '500+') },
      { name: 'phone', label: 'Phone', type: 'tel', max: 40 },
      { name: 'address', label: 'Address', type: 'textarea', max: 500 },
      { name: 'owner_id', label: 'Owner', type: 'user', list: true },
      { name: 'tags', label: 'Tags', type: 'tags' },
    ],
  },
  contacts: {
    key: 'contacts', table: 'contacts', label: 'Contacts', singular: 'Contact',
    titleSql: "t.first_name || COALESCE(' ' || t.last_name, '')", search: ['first_name', 'last_name', 'email', 'phone', 'title'],
    filters: ['company_id', 'lifecycle', 'owner_id'], defaultOrder: 't.created_at DESC', ownerField: 'owner_id', hasDetailPage: true,
    fields: [
      { name: 'first_name', label: 'First name', type: 'text', required: true, max: 100, list: true },
      { name: 'last_name', label: 'Last name', type: 'text', max: 100 },
      { name: 'email', label: 'Email', type: 'email', max: 254, list: true },
      { name: 'phone', label: 'Phone', type: 'tel', max: 40 },
      { name: 'title', label: 'Job title', type: 'text', max: 100 },
      { name: 'company_id', label: 'Company', type: 'ref', ref: 'companies', list: true },
      { name: 'lifecycle', label: 'Lifecycle', type: 'select', options: LIFECYCLES, list: true, required: true, default: 'customer' },
      { name: 'owner_id', label: 'Owner', type: 'user' },
      { name: 'tags', label: 'Tags', type: 'tags' },
    ],
  },
  leads: {
    key: 'leads', table: 'leads', label: 'Leads', singular: 'Lead',
    titleSql: 't.name', search: ['name', 'email', 'company_name'], filters: ['status', 'source', 'owner_id'],
    defaultOrder: 't.score DESC, t.created_at DESC', ownerField: 'owner_id',
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, max: 200, list: true },
      { name: 'company_name', label: 'Company', type: 'text', max: 200, list: true },
      { name: 'email', label: 'Email', type: 'email', max: 254 },
      { name: 'phone', label: 'Phone', type: 'tel', max: 40 },
      { name: 'source', label: 'Source', type: 'select', options: LEAD_SOURCES, list: true, required: true, default: 'website' },
      { name: 'status', label: 'Status', type: 'select', options: LEAD_STATUSES.filter((o) => o.value !== 'converted'), list: true, required: true, default: 'new' },
      { name: 'score', label: 'Score', type: 'number', readOnly: true, list: true, form: false },
      { name: 'notes', label: 'Notes', type: 'textarea', max: 4000 },
      { name: 'owner_id', label: 'Owner', type: 'user', list: true },
    ],
  },
  deals: {
    key: 'deals', table: 'deals', label: 'Deals', singular: 'Deal',
    titleSql: 't.title', search: ['title'], filters: ['stage_id', 'company_id', 'contact_id', 'owner_id'],
    defaultOrder: 't.created_at DESC', ownerField: 'owner_id', hasDetailPage: true,
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, max: 200, list: true },
      { name: 'value', label: 'Value', type: 'money', min: 0, max: 1e12, list: true },
      { name: 'stage_id', label: 'Stage', type: 'ref', ref: 'deals', required: true, list: true },
      { name: 'contact_id', label: 'Contact', type: 'ref', ref: 'contacts' },
      { name: 'company_id', label: 'Company', type: 'ref', ref: 'companies', list: true },
      { name: 'expected_close', label: 'Expected close', type: 'date', list: true },
      { name: 'owner_id', label: 'Owner', type: 'user', list: true },
      { name: 'lost_reason', label: 'Lost reason', type: 'text', max: 300 },
    ],
  },
  activities: {
    key: 'activities', table: 'activities', label: 'Activities', singular: 'Activity',
    titleSql: 't.subject', search: ['subject', 'body'], filters: ['type', 'owner_id', 'contact_id', 'company_id', 'deal_id', 'lead_id', 'ticket_id'],
    defaultOrder: 't.done_at NULLS FIRST, t.due_at ASC NULLS LAST', ownerField: 'owner_id',
    fields: [
      { name: 'type', label: 'Type', type: 'select', options: ACTIVITY_TYPES, required: true, list: true, default: 'task' },
      { name: 'subject', label: 'Subject', type: 'text', required: true, max: 300, list: true },
      { name: 'due_at', label: 'Due', type: 'datetime', list: true },
      { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, list: true, required: true, default: 'medium' },
      { name: 'contact_id', label: 'Contact', type: 'ref', ref: 'contacts' },
      { name: 'company_id', label: 'Company', type: 'ref', ref: 'companies' },
      { name: 'deal_id', label: 'Deal', type: 'ref', ref: 'deals' },
      { name: 'owner_id', label: 'Assigned to', type: 'user', list: true },
      { name: 'body', label: 'Details', type: 'textarea', max: 8000 },
    ],
  },
  tickets: {
    key: 'tickets', table: 'tickets', label: 'Tickets', singular: 'Ticket',
    titleSql: 't.subject', search: ['subject', 'description'], filters: ['status', 'priority', 'assignee_id', 'company_id', 'contact_id'],
    defaultOrder: "CASE t.status WHEN 'open' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, t.sla_due_at ASC NULLS LAST",
    ownerField: 'assignee_id', hasDetailPage: true,
    fields: [
      { name: 'subject', label: 'Subject', type: 'text', required: true, max: 300, list: true },
      { name: 'status', label: 'Status', type: 'select', options: TICKET_STATUSES, list: true, required: true, default: 'open' },
      { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, list: true, required: true, default: 'medium' },
      { name: 'contact_id', label: 'Contact', type: 'ref', ref: 'contacts', list: true },
      { name: 'company_id', label: 'Company', type: 'ref', ref: 'companies' },
      { name: 'assignee_id', label: 'Assignee', type: 'user', list: true },
      { name: 'sla_due_at', label: 'SLA due', type: 'datetime', readOnly: true, list: true, form: false },
      { name: 'description', label: 'Description', type: 'textarea', max: 8000 },
    ],
  },
  products: {
    key: 'products', table: 'products', label: 'Products', singular: 'Product',
    titleSql: 't.name', search: ['name', 'sku'], filters: ['active'], defaultOrder: 't.name ASC',
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, max: 200, list: true },
      { name: 'sku', label: 'SKU', type: 'text', max: 60, list: true },
      { name: 'price', label: 'Price', type: 'money', min: 0, max: 1e12, list: true },
      { name: 'tax_rate', label: 'GST %', type: 'percent', min: 0, max: 100, list: true, default: '18' },
      { name: 'unit', label: 'Unit', type: 'text', max: 30, list: true, default: 'unit' },
    ],
  },
};

/** Which table a ref field points at (deal stage refs point at pipeline_stages). */
export function refTable(f: Field): { table: string; titleSql: string } {
  if (f.name === 'stage_id') return { table: 'pipeline_stages', titleSql: 'r.name' };
  const def = ENTITIES[f.ref!];
  return { table: def.table, titleSql: def.titleSql.replaceAll('t.', 'r.') };
}

export function isEntityKey(k: string): k is EntityKey {
  return Object.prototype.hasOwnProperty.call(ENTITIES, k);
}

/** Deterministic, explainable lead score (0-100). */
export function scoreLead(v: { source?: string | null; status?: string | null; email?: string | null; phone?: string | null; company_name?: string | null }): number {
  const sourceW: Record<string, number> = { referral: 30, event: 20, website: 15, ads: 10, social: 10, cold_call: 5, other: 5 };
  const statusW: Record<string, number> = { qualified: 30, contacted: 15, new: 0, unqualified: -40, converted: 30 };
  let s = (sourceW[v.source ?? 'other'] ?? 5) + (statusW[v.status ?? 'new'] ?? 0);
  if (v.email) s += 10;
  if (v.phone) s += 10;
  if (v.company_name) s += 10;
  return Math.max(0, Math.min(100, s));
}
