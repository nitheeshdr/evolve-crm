// Core CRM schema for every tenant, as ordered, versioned migrations.
// Applied to each tenant's private schema (unqualified names; search_path is set).
// The same list is replayed to build staging copies, and new versions are rolled
// out to all tenants at worker start (the "core upgrade" mechanism studied in the paper).

export type CoreMigration = { version: number; name: string; sql: string };

export const CORE_MIGRATIONS: CoreMigration[] = [
  {
    version: 1,
    name: 'crm core',
    sql: `
CREATE TABLE companies (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  domain      text,
  industry    text,
  size        text,
  phone       text,
  address     text,
  owner_id    text,
  tags        text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contacts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  first_name  text NOT NULL CHECK (length(first_name) BETWEEN 1 AND 100),
  last_name   text,
  email       text,
  phone       text,
  title       text,
  company_id  bigint REFERENCES companies(id) ON DELETE SET NULL,
  lifecycle   text NOT NULL DEFAULT 'customer' CHECK (lifecycle IN ('subscriber','lead','opportunity','customer','churned')),
  owner_id    text,
  tags        text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contacts_company ON contacts (company_id);
CREATE INDEX contacts_email ON contacts (lower(email));

CREATE TABLE leads (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                  text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  email                 text,
  phone                 text,
  company_name          text,
  source                text NOT NULL DEFAULT 'other' CHECK (source IN ('website','referral','event','cold_call','social','ads','other')),
  status                text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','unqualified','converted')),
  score                 int  NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  notes                 text,
  owner_id              text,
  converted_contact_id  bigint REFERENCES contacts(id) ON DELETE SET NULL,
  converted_deal_id     bigint,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pipeline_stages (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL,
  position     int  NOT NULL,
  probability  int  NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
  kind         text NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost'))
);

CREATE TABLE deals (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  value           numeric(14,2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  stage_id        bigint NOT NULL REFERENCES pipeline_stages(id),
  contact_id      bigint REFERENCES contacts(id) ON DELETE SET NULL,
  company_id      bigint REFERENCES companies(id) ON DELETE SET NULL,
  owner_id        text,
  expected_close  date,
  lost_reason     text,
  position        double precision NOT NULL DEFAULT 0,
  closed_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deals_stage ON deals (stage_id, position);
ALTER TABLE leads ADD CONSTRAINT leads_deal_fk FOREIGN KEY (converted_deal_id) REFERENCES deals(id) ON DELETE SET NULL;

CREATE TABLE tickets (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject      text NOT NULL CHECK (length(subject) BETWEEN 1 AND 300),
  description  text,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')),
  priority     text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  contact_id   bigint REFERENCES contacts(id) ON DELETE SET NULL,
  company_id   bigint REFERENCES companies(id) ON DELETE SET NULL,
  assignee_id  text,
  sla_due_at   timestamptz,
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE activities (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type        text NOT NULL CHECK (type IN ('task','call','meeting','note','email')),
  subject     text NOT NULL CHECK (length(subject) BETWEEN 1 AND 300),
  body        text,
  due_at      timestamptz,
  done_at     timestamptz,
  priority    text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  owner_id    text,
  contact_id  bigint REFERENCES contacts(id) ON DELETE CASCADE,
  company_id  bigint REFERENCES companies(id) ON DELETE CASCADE,
  deal_id     bigint REFERENCES deals(id) ON DELETE CASCADE,
  lead_id     bigint REFERENCES leads(id) ON DELETE CASCADE,
  ticket_id   bigint REFERENCES tickets(id) ON DELETE CASCADE,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activities_due ON activities (due_at) WHERE done_at IS NULL;

CREATE TABLE products (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  sku         text UNIQUE,
  price       numeric(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  tax_rate    numeric(5,2)  NOT NULL DEFAULT 18 CHECK (tax_rate BETWEEN 0 AND 100),
  unit        text NOT NULL DEFAULT 'unit',
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quotes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  number        text NOT NULL UNIQUE,
  title         text NOT NULL,
  contact_id    bigint REFERENCES contacts(id) ON DELETE SET NULL,
  company_id    bigint REFERENCES companies(id) ON DELETE SET NULL,
  deal_id       bigint REFERENCES deals(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected')),
  valid_until   date,
  discount_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  notes         text,
  owner_id      text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quote_items (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id     bigint NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  product_id   bigint REFERENCES products(id) ON DELETE SET NULL,
  description  text NOT NULL,
  quantity     numeric(12,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price   numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  tax_rate     numeric(5,2)  NOT NULL DEFAULT 18 CHECK (tax_rate BETWEEN 0 AND 100),
  position     int NOT NULL DEFAULT 0
);

CREATE TABLE settings (
  key    text PRIMARY KEY,
  value  jsonb NOT NULL
);

CREATE TABLE audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor_id   text,
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  text,
  changes    jsonb
);
CREATE INDEX audit_at ON audit_log (at DESC);

-- ---------- defaults + demo data ----------
INSERT INTO pipeline_stages (name, position, probability, kind) VALUES
  ('Lead in', 1, 10, 'open'), ('Qualified', 2, 30, 'open'), ('Proposal', 3, 60, 'open'),
  ('Negotiation', 4, 80, 'open'), ('Won', 5, 100, 'won'), ('Lost', 6, 0, 'lost');

INSERT INTO settings (key, value) VALUES
  ('currency', '"INR"'),
  ('sla_hours', '{"urgent": 4, "high": 24, "medium": 72, "low": 168}');

INSERT INTO companies (name, domain, industry, size, phone) VALUES
  ('Menon Traders', 'menontraders.in', 'Retail', '11-50', '+91 484 400 1200'),
  ('Kumar Logistics', 'kumarlogistics.in', 'Logistics', '51-200', '+91 44 2800 3300'),
  ('Nair Textiles', 'nairtextiles.com', 'Manufacturing', '201-500', '+91 422 255 0101');

INSERT INTO contacts (first_name, last_name, email, phone, title, company_id, lifecycle) VALUES
  ('Asha', 'Menon', 'asha@menontraders.in', '+91 98470 11111', 'Owner', 1, 'customer'),
  ('Ravi', 'Kumar', 'ravi@kumarlogistics.in', '+91 98400 22222', 'Operations Head', 2, 'opportunity'),
  ('Priya', 'Nair', 'priya@nairtextiles.com', '+91 98430 33333', 'Procurement Manager', 3, 'customer'),
  ('Arjun', 'Das', 'arjun@kumarlogistics.in', NULL, 'CFO', 2, 'lead');

INSERT INTO leads (name, email, company_name, source, status, score) VALUES
  ('Meera Iyer', 'meera@iyerfoods.in', 'Iyer Foods', 'website', 'new', 35),
  ('Karthik Rao', 'karthik@raobuilders.in', 'Rao Builders', 'referral', 'qualified', 72);

INSERT INTO deals (title, value, stage_id, contact_id, company_id, expected_close, position) VALUES
  ('Annual supply contract', 450000, 3, 1, 1, current_date + 20, 1),
  ('Fleet tracking rollout', 1200000, 2, 2, 2, current_date + 45, 1),
  ('Uniform fabric order', 280000, 4, 3, 3, current_date + 7, 1);

INSERT INTO products (name, sku, price, tax_rate, unit) VALUES
  ('CRM seat (annual)', 'CRM-SEAT-Y', 12000, 18, 'seat'),
  ('Onboarding package', 'ONB-STD', 25000, 18, 'package'),
  ('Support hours', 'SUP-HR', 1500, 18, 'hour');

INSERT INTO activities (type, subject, due_at, priority, contact_id, deal_id) VALUES
  ('call', 'Follow up on proposal', now() + interval '1 day', 'high', 1, 1),
  ('meeting', 'Demo for operations team', now() + interval '3 days', 'medium', 2, 2),
  ('task', 'Send revised fabric pricing', now() - interval '1 day', 'urgent', 3, 3);

INSERT INTO tickets (subject, description, priority, contact_id, company_id, sla_due_at) VALUES
  ('Invoice copy request', 'Need a duplicate of last month invoice', 'low', 1, 1, now() + interval '7 days'),
  ('Tracking portal not loading', 'Portal shows a blank page since morning', 'high', 2, 2, now() + interval '1 day');
`,
  },
];

/** Columns that belong to the shared core (anything else on a core table came from an add-on). */
export const CORE_COLUMNS: Record<string, string[]> = {
  companies: ['id', 'name', 'domain', 'industry', 'size', 'phone', 'address', 'owner_id', 'tags', 'created_at', 'updated_at'],
  contacts: ['id', 'first_name', 'last_name', 'email', 'phone', 'title', 'company_id', 'lifecycle', 'owner_id', 'tags', 'created_at', 'updated_at'],
  leads: ['id', 'name', 'email', 'phone', 'company_name', 'source', 'status', 'score', 'notes', 'owner_id', 'converted_contact_id', 'converted_deal_id', 'created_at', 'updated_at'],
  deals: ['id', 'title', 'value', 'stage_id', 'contact_id', 'company_id', 'owner_id', 'expected_close', 'lost_reason', 'position', 'closed_at', 'created_at', 'updated_at'],
  tickets: ['id', 'subject', 'description', 'status', 'priority', 'contact_id', 'company_id', 'assignee_id', 'sla_due_at', 'resolved_at', 'created_at', 'updated_at'],
  activities: ['id', 'type', 'subject', 'body', 'due_at', 'done_at', 'priority', 'owner_id', 'contact_id', 'company_id', 'deal_id', 'lead_id', 'ticket_id', 'created_by', 'created_at', 'updated_at'],
  products: ['id', 'name', 'sku', 'price', 'tax_rate', 'unit', 'active', 'created_at', 'updated_at'],
  quotes: ['id', 'number', 'title', 'contact_id', 'company_id', 'deal_id', 'status', 'valid_until', 'discount_pct', 'notes', 'owner_id', 'created_at', 'updated_at'],
};

export const CORE_TABLES = [
  'companies', 'contacts', 'leads', 'pipeline_stages', 'deals', 'tickets', 'activities',
  'products', 'quotes', 'quote_items', 'settings', 'audit_log',
];

/** Entities whose tables add-ons may extend with new columns (fields:<entity>). */
export const EXTENSIBLE_ENTITIES = ['contacts', 'companies', 'leads', 'deals', 'tickets', 'products', 'quotes'] as const;

/** Core pages an add-on may replace (replace:<module>). */
export const REPLACEABLE_MODULES = ['contacts', 'companies', 'leads', 'deals', 'activities', 'quotes', 'tickets', 'reports'] as const;

/** Entities with a record page that can get an add-on tab (record-tab:<entity>). */
export const RECORD_ENTITIES = ['contacts', 'companies', 'deals', 'tickets'] as const;

// ---- Runtime privileges of add-on code (enforced by per-tenant Postgres roles) ----
/** Core tables add-on code may never write at runtime (CRM configuration and audit trail). */
export const CORE_READONLY_TABLES = ['pipeline_stages', 'settings', 'audit_log'] as const;

/** Core tables a replace:<module> add-on may fully update and delete (it re-implements that page). */
export const REPLACE_MODULE_TABLES: Record<(typeof REPLACEABLE_MODULES)[number], string[]> = {
  contacts: ['contacts'], companies: ['companies'], leads: ['leads'], deals: ['deals'],
  activities: ['activities'], quotes: ['quotes', 'quote_items'], tickets: ['tickets'], reports: [],
};
