# Evolve CRM: Abstract, Architecture and Tech Stack

> Working title of the research: **"Tenant-Isolated Runtime Self-Evolution of Multi-Tenant SaaS
> through LLM Agents"**. Showcase product: **Evolve CRM**, a complete CRM in which every
> customer organisation can extend or reshape its own copy of the product in natural language.

---

## 1. Abstract

Multi-tenant Software-as-a-Service (SaaS) platforms serve thousands of organisations from one
shared codebase. That makes them cheap to run but rigid: a feature one customer needs must wait
for the vendor's roadmap, or it is built as an expensive custom fork. Recent work on LLM-based
runtime self-extension (e.g. SelfEvolve, ReqEvolve) shows that software can generate new
functionality at runtime from end-user requests. However, it targets single-user applications
and does not address the defining constraint of SaaS: **one tenant's change must never affect the
shared core or any other tenant.**

We present **Evolve**, an architecture for *tenant-isolated runtime self-evolution*, and
**Evolve CRM**, a full-featured CRM built on it. A tenant describes a feature in natural language;
an LLM agent generates a complete add-on (database migration, backend handler, user interface
and acceptance tests). The add-on is checked by a multi-stage validation pipeline:
1. static policy checks
2. a **staging replica** rebuilt by replaying the tenant's full migration history
3. **core regression** tests that guard the shared product
4. **cross-add-on regression** tests that guard the tenant's earlier customisations
5. the add-on's own tests, run in a sandbox

Failures are fed back to the agent in a repair loop. Accepted add-ons are deployed only to the
requesting tenant and versioned, so they can be rolled back. Isolation is enforced in layers that
do not trust the generated code: a Postgres schema and login role per tenant, a secret-free,
network-isolated execution sandbox, and a CSP-restricted iframe UI channel.

We evaluate Evolve on a benchmark of realistic CRM feature requests across several LLMs. We report
deployment success rate, repair effectiveness, cost and latency, a taxonomy of generation
failures, and an adversarial isolation study. A preliminary prototype contained 10 out of 10
cross-tenant and sandbox-escape attacks, and its repair loop recovered from failed first attempts.
We further study **core evolution**: whether tenant add-ons survive upgrades of the shared core.

**Keywords:** autonomous software engineering, LLM agents, self-adaptive systems, multi-tenant
SaaS, end-user development, runtime code generation, software isolation.

---

## 2. CRM feature scope

Benchmarked against HubSpot, Salesforce, Zoho and Pipedrive (see Sources). ✅ = showcase MVP,
◻️ = later phase.

| # | Module | Key features | Phase |
|---|---|---|---|
| 1 | **Home dashboard** | KPIs (open pipeline, won this month, win rate), my tasks today/overdue, recent activity, pipeline-by-stage chart | ✅ |
| 2 | **Contacts** | Table with search, filters, sort and saved views; tags; custom fields; owner; detail page with activity **timeline**; CSV import/export; duplicate detection | ✅ |
| 3 | **Companies** | Accounts with industry, size, website; linked contacts and deals; timeline | ✅ |
| 4 | **Leads** | Capture, source, status, **lead scoring**, convert lead → contact + company + deal | ✅ |
| 5 | **Deals / Pipeline** | **Kanban board** with drag-and-drop stages, list view, value, probability, expected close date, won/lost reasons, weighted forecast | ✅ |
| 6 | **Activities** | Tasks, calls, meetings and notes linked to any record; due dates and priorities; list, board and calendar views; overdue highlighting | ✅ |
| 7 | **Products & Quotes** | Product catalogue, quotes with line items, discount and tax (GST), quote status, printable view | ✅ |
| 8 | **Support tickets** | Cases linked to contact/company, priority, status, SLA due, assignee | ✅ |
| 9 | **Reports** | Sales funnel, win rate, revenue by month, deals by owner, activity by user, lead source performance | ✅ |
| 10 | **Global search & ⌘K** | Search across all records, command palette for navigation and quick-create | ✅ |
| 11 | **Team & roles** | Users, roles (Admin, Manager, Sales rep), record ownership, invitations | ✅ |
| 12 | **Settings** | Pipeline stages, custom fields, tags, appearance (Light / Cream / Dark, accents), audit log | ✅ |
| 13 | **✨ Evolve Studio** | Natural-language feature requests, live pipeline view, generated-code inspector, add-on versions, enable/disable/rollback, metrics | ✅ |
| 14 | Workflow automation | Rule triggers (e.g. "when a deal is won → create an onboarding task") | ◻️ |
| 15 | Email | Templates, logging, send via SMTP, open tracking | ◻️ |
| 16 | Invoices & payments | Quote → invoice, payment status | ◻️ |
| 17 | Mobile / PWA | Responsive layout plus installable app | ◻️ (responsive in MVP) |

### Evolution surfaces: what a tenant can change with AI

This is the research-relevant part. Every core module exposes **extension points**:

| Extension point | What it does | Example request |
|---|---|---|
| `page` | new sidebar page | "Add an expense-approval page" |
| `replace:<module>` | override a core page | "Make the deals page a table grouped by owner" |
| `record-tab:<entity>` | new tab on a record's detail page | "Show this company's GST filings on its page" |
| `fields:<entity>` | new columns on core entities, auto-shown in core forms and tables | "Add PAN number to companies" |
| `widget:dashboard` | dashboard card | "Show a chart of tickets by priority" |
| `hook:<event>` *(phase 2)* | server-side automation on core events | "When a deal is won, create an invoice draft" |

---

## 3. Architecture

### 3.1 System overview

```mermaid
flowchart LR
  subgraph Browser
    UI["Core CRM UI<br/>(Next.js, shared code)"]
    SLOT["Extension slots<br/>sandboxed iframes<br/>CSP: no network"]
    UI -- postMessage bridge --> SLOT
  end

  subgraph Web["Web tier (Next.js)"]
    APP["App Router pages<br/>+ server actions"]
    AUTH["Auth & orgs<br/>(tenant resolution)"]
    CORE["Core CRM services<br/>(Drizzle ORM)"]
  end

  subgraph Evolve["Evolution plane"]
    ENG["Evolve engine<br/>pipeline + job queue"]
    LLM[("LLM provider<br/>Groq / others")]
  end

  subgraph Exec["Execution plane (no secrets, no internet)"]
    SBX["Sandbox runner<br/>fresh process per call<br/>gVisor runtime"]
  end

  subgraph Data["PostgreSQL"]
    PLAT[("platform schema<br/>tenants · users · migrations<br/>extensions · jobs")]
    T1[("tenant_a schema<br/>role tenant_a")]
    T2[("tenant_b schema<br/>role tenant_b")]
    STG[("stg_* schemas<br/>ephemeral staging")]
  end

  Browser --> APP
  APP --> AUTH --> CORE
  CORE -- "as tenant role" --> T1
  APP -- "feature request / invoke" --> ENG
  ENG --> LLM
  ENG -- "admin" --> PLAT
  ENG --> SBX
  SBX -- "as tenant role" --> T1
  SBX -- "as tenant role" --> STG
```

### 3.2 Planes and responsibilities

| Plane | Component | Responsibility | Trust |
|---|---|---|---|
| **Presentation** | Next.js UI | Shared core CRM UI; renders extension slots per tenant | trusted |
| | Extension iframes | Run AI-generated UI; only channel out is `postMessage` to the host, which fixes tenant + add-on | **untrusted** |
| **Application** | Next.js server + core services | Auth, org = tenant, core CRM logic; every query runs **as the tenant's DB role** | trusted |
| **Evolution** | Evolve engine | Prompt building, generation, validation pipeline, deploy, versioning, metrics | trusted, holds LLM key |
| **Execution** | Sandbox runner | Executes add-on backends: fresh process, minimal env, CPU/mem/time limits, gVisor, internal-only network | **untrusted code** |
| **Data** | PostgreSQL | `platform` control schema; one schema + login role per tenant; ephemeral staging schemas | enforcement point |

### 3.3 Feature evolution pipeline

```mermaid
flowchart TD
  P["Tenant prompt<br/>'Add GST to quotes'"] --> C["Context builder<br/>tenant schema · extension points ·<br/>existing add-ons · design tokens"]
  C --> G["LLM agent generates add-on spec<br/>migration · backend · UI · tests · target"]
  G --> S{"Static policy checks<br/>+ UI compile"}
  S -- fail --> R
  S -- ok --> ST["Staging replica<br/>replay tenant migration history<br/>+ apply new migration"]
  ST --> CR{"Core regression<br/>(shared CRM contract tests)"}
  CR -- fail --> R
  CR -- ok --> AR{"Cross-add-on regression<br/>(tenant's other add-ons)"}
  AR -- fail --> R
  AR -- ok --> T{"Add-on tests<br/>in sandbox"}
  T -- fail --> R["Repair prompt<br/>errors → agent"]
  R --> G
  T -- ok --> D["Deploy to this tenant only<br/>record migration · new version · activate"]
  D --> V["Versioned: disable / rollback<br/>metrics logged for research"]
```

### 3.4 Isolation model (defence in depth)

| Threat | Layer that stops it |
|---|---|
| Read or write another tenant's data | Postgres: tenant login role owns only its schema; no `SET ROLE` membership |
| Read platform secrets or credentials | `platform` schema revoked from all tenant roles |
| Break the shared product | Core regression gate; core tables can't be dropped or renamed (policy plus tests) |
| Break the tenant's own earlier add-ons | Cross-add-on regression gate |
| Escape the JS sandbox | Process per call with **no secrets in env**, gVisor kernel isolation, internal network, engine API needs a token |
| Exfiltrate data to the internet | Sandbox network is `internal`; iframe CSP `connect-src 'none'` |
| Denial of service | Per-call timeout and kill, statement timeout, memory caps, per-tenant rate limits and token budgets |
| Bad deploy | Versioning plus instant rollback; schema migrations are additive-only |

### 3.5 Core-evolution experiment (key research contribution)

When the vendor ships **core v2**, every tenant's add-ons are re-validated by replaying the
tenant's history on the v2 core. Broken add-ons are sent to the agent with the failing tests and
the core diff for **automatic repair**. Metrics: % of add-ons that survive unchanged, % that are
auto-repaired, and % that need a human.

---

## 4. Tech stack

### 4.1 Application

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 15 (App Router) + TypeScript** | One codebase for UI and server; matches the design system's stack |
| UI components | **shadcn/ui on Radix UI** | Accessible primitives; same component model as the design language |
| Styling | **Tailwind CSS v4** + CSS variables (design tokens) | Tokens map 1:1 to the design spec; Light / Cream / Dark themes and accents |
| Fonts | **Geist Sans / Geist Mono** (`next/font`) | Per the design spec |
| Tables | TanStack Table | Sorting, filtering, column visibility, saved views |
| Kanban | dnd-kit | Drag-and-drop pipeline |
| Charts | Recharts | Dashboard and reports |
| Command palette | cmdk | ⌘K search and navigation |
| Toasts | Sonner | Per the design spec |
| Forms & validation | React Hook Form + Zod | Shared schemas between client and server |
| ORM | **Drizzle ORM** (typed schema in `src/shared/db/schema.ts`) for domain logic: quotes, settings, pipeline, deal moves, lead conversion, workspace mapping | Unqualified tables resolve through the tenant's `search_path`; a startup + CI check (`npm run check:schema`) keeps the typed schema identical to the SQL core migrations. Generic list/create/update of records uses an entity registry + zod because **AI-added columns are only known at runtime** |
| Auth | **Better Auth** (email magic link + GitHub, organization plugin) | Organization = tenant; roles and invitations built in |

### 4.2 Evolution and execution

| Layer | Choice | Why |
|---|---|---|
| Evolve engine | Node.js 22 + TypeScript service | Already prototyped; isolates the LLM key and pipeline from the web tier |
| Job queue | **pg-boss 12** (Postgres schema `pgboss`) | Durable builds that survive restarts; 30 s heartbeat + one retry when a worker dies (tested by killing the worker mid-build); `groupConcurrency` = builds per workspace; `FEATURE_WORKERS` per process |
| LLM | **Groq** (`openai/gpt-oss-120b` default) behind a provider adapter | Fast inference; adapter allows model comparison experiments (Llama, Qwen, Kimi, Claude, local Ollama) |
| UI compile | sucrase (JSX → JS) | Fast, dependency-free validation and compilation |
| UI gate | Playwright/Chromium in a separate `uicheck` container (no secrets, internal network, all browser network blocked) | Renders the generated UI on the staging data, fills inputs, clicks every button; crashes, 5xx, dialogs or page reloads fail the attempt and go to the repair loop |
| Sandbox | Node child process per call, run on **gVisor (`runsc`)** Docker runtime | Kernel-level isolation for untrusted generated code |
| Add-on UI runtime | Sandboxed iframe + React 18 UMD + design-token CSS + `postMessage` RPC | Add-ons look native and remain isolated |

### 4.3 Data

| Layer | Choice | Why |
|---|---|---|
| Database | **PostgreSQL 17** | Schema- and role-per-tenant isolation; transactional DDL for safe migrations |
| Tenancy model | Schema per tenant + login role per tenant + `platform` control schema | Isolation enforced by the database, not by application code |
| Migrations | Core: Drizzle Kit (versioned). Tenant add-ons: recorded, replayable SQL history | Enables staging replay and the core-upgrade experiment |

### 4.4 Infrastructure and showcase deployment

| Layer | Choice | Why |
|---|---|---|
| Containers | Docker Compose (web, engine, sandbox, postgres, caddy) | Same stack locally and in production |
| Host | Single VPS (e.g. Hetzner CX32: 4 vCPU / 8 GB) | Cheap; enough for a public demo |
| HTTPS / proxy | **Caddy** | Automatic TLS |
| CI/CD | GitHub Actions → GHCR images → `docker compose pull && up` | Reproducible deploys |
| Demo tenancy | "Try it": each visitor gets a fresh demo org with seed data; deleted after 24 h | Safe public showcase |
| Abuse limits | Per-visitor quota on feature requests and a daily LLM token budget | The free Groq tier allows 8K tokens per minute |
| Backups / monitoring | Nightly `pg_dump`; Uptime Kuma; structured logs | Demo reliability |
| Email | Resend (prod) / Mailpit (local) | Magic-link login |

### 4.5 Research tooling

| Tool | Purpose |
|---|---|
| `eval/requests.json` → expanded to 50+ CRM requests across categories | Benchmark |
| `eval/run-eval.mjs` | Success rate, first-try rate, attempts, latency, tokens, failure taxonomy (CSV) |
| `eval/isolation-attacks.mjs` | Adversarial isolation study |
| Playwright | UI acceptance tests for generated add-ons (click every button) and the demo video recording |
| Metrics page | Live research dashboard inside the product |

---

## 5. Delivery plan (Phase 1: showcase)

| Step | Output |
|---|---|
| 1 | Design tokens + app shell (sidebar, top bar, themes) + auth/orgs |
| 2 | Core CRM modules 1–6 (dashboard, contacts, companies, leads, deals, activities) |
| 3 | Modules 7–12 (quotes, tickets, reports, ⌘K, team, settings) |
| 4 | Port the Evolve engine to the new extension points + design-token-aware add-on UI |
| 5 | Playwright UI checks in the pipeline; expand the benchmark; run the evaluation |
| 6 | Deploy to VPS (Caddy, gVisor, quotas, demo-org reset) |
| 7 | 2–3 minute demo video + landing page |

## Sources

- [Salesforce: CRM features](https://www.salesforce.com/crm/features/)
- [SelectHub: CRM features & functionality list](https://selecthub.com/customer-relationship-management/crm-features-functionality-list/)
- [SolGuruz: CRM features list](https://solguruz.com/blog/crm-features-list/)
- [ClickUp: Must-have CRM features 2026](https://clickup.com/blog/crm-features/)
- [G2: CRM features users value most](https://learn.g2.com/crm-software-features)
- [Pipedrive: HubSpot vs Salesforce vs Pipedrive](https://www.pipedrive.com/en/blog/hubspot-vs-salesforce-vs-pipedrive)
- [HubSpot: Zoho vs Salesforce](https://www.hubspot.com/comparisons/zoho-vs-salesforce)
- SelfEvolve, [arXiv 2604.16314](https://arxiv.org/abs/2604.16314); ReqEvolve, [arXiv 2609.10590](https://arxiv.org/html/2609.10590)
