# Evolve CRM: Delivery Phases

Every phase ends with a **security gate**: a checklist that must pass before the next phase
starts. Security is part of each phase, not saved for the end.

## Engineering rules (all phases)

1. **No hardcoded secrets or environment values.** Every secret, URL, limit and model id comes
   from validated configuration (`.env` → schema-validated at startup). There are no default
   passwords or tokens; a service **refuses to start** if a required value is missing or weak.
2. **Least privilege.** No service connects to Postgres as superuser. Each component has its own
   DB role with only the rights it needs.
3. **Untrusted by default.** AI-generated code is treated as hostile. It runs only in the sandbox
   or a sandboxed iframe, and never in the web or engine process.
4. **Defence in depth.** Each isolation guarantee is enforced by at least two independent layers.
5. **Fail closed.** Errors deny access; they never fall back to permissive behaviour.
6. **Everything is testable.** Every security property has an automated test in `eval/` or the CI
   test suite.
7. **Secrets at rest are encrypted.** Tenant DB credentials are stored with AES-256-GCM, using a
   key that exists only in configuration.

---

## Phase 1: Secure foundation ✅

**Goal:** a production-grade skeleton: configuration, database roles, authentication,
organisations (tenants) and the app shell in the target design language.

| # | Work item |
|---|---|
| 1.1 | Phase plan + engineering rules (this file) |
| 1.2 | Config: `.env.example`, `scripts/setup-env.sh` (generates strong secrets), zod-validated config in every service, no defaults for secrets |
| 1.3 | Postgres bootstrap: separate least-privilege roles (`evolve_engine`, `evolve_web`); superuser only for init; platform schema owned by the engine; versioned platform migrations |
| 1.4 | Engine hardening: config module, encrypted tenant credentials, required API token (constant-time compare), research-only escape hatches disabled unless `EVOLVE_RESEARCH_MODE=true`, request size limits, security logging |
| 1.5 | Web app (Next.js 16 + TypeScript + Tailwind v4): design tokens (Light / Cream / Dark + accents), Geist fonts, app shell (sidebar, top bar, breadcrumbs), responsive |
| 1.6 | Auth: Better Auth (email + password, optional GitHub OAuth from config), secure cookies, built-in rate limiting, organisations = tenants, onboarding flow that provisions an isolated tenant |
| 1.7 | Tenant-scoped DB access in the web tier: every request runs `SET LOCAL ROLE <tenant>` inside a transaction (`evolve_web` holds SET-only membership) |
| 1.8 | HTTP security headers: CSP, HSTS (in production), frame-ancestors, Referrer-Policy, Permissions-Policy, nosniff |

**Security gate 1:**
- [x] No secret literal in the repo (`scripts/check-secrets.sh` passes)
- [x] Each service fails to start with a missing or short secret (engine, web)
- [x] No service connects as a superuser
- [x] User A cannot read org B's data via the web tier (`eval/web-security.mjs`, 22 checks)
- [x] Pipeline smoke test (16/16) and isolation attack suite (12/12) still pass
- [x] Security headers present on every response
- [x] *(found during gate)* Rate limit can't be bypassed by spoofing `X-Forwarded-For`: fixed by routing through the Caddy proxy

## Phase 2: Core CRM modules ✅

Contacts, companies, leads (with scoring and convert), deals (kanban pipeline), activities
(list/board/calendar), dashboard. Roles (Admin, Manager, Rep) and record ownership. Zod
validation on every server action. Audit log of every write.

**Security gate 2 (done):** role permissions tested in a real browser (`tests/browser-team.mjs`: members cannot
edit/delete others' records, see the audit log or use Studio); every mutation writes the tenant audit log;
validation is built from the entity registry (zod), so SQL identifiers never come from input; list queries
are paginated (`PAGE_SIZE`). *Not done:* fuzz testing.

## Phase 3: Complete CRM ✅

Products and quotes (GST/tax), support tickets with SLA, reports, ⌘K global search, team
invitations, settings (pipeline stages, custom fields, tags, appearance), CSV import/export.

**Security gate 3 (done):** CSV import limited (5 MB, `IMPORT_MAX_ROWS`, registry fields only, owner forced to the
importer); exports escape spreadsheet formulas; invitations expire (`INVITE_EXPIRES_HOURS`) and only the invited
email can accept (tested); settings, pipeline and audit log are admin-only; login `?next=` is open-redirect safe.

## Phase 4: Evolve integration ✅

Port the AI pipeline to the new extension points (`page`, `replace:<module>`,
`record-tab:<entity>`, `fields:<entity>`, `widget:dashboard`). Generated add-ons use the design
tokens. Playwright UI checks (click every control) are added to the pipeline. Per-tenant quotas
and token budgets come from config. Prompt-injection hardening: tenant data is never placed in
the system prompt, and generated code is filtered by policy.

**Security gate 4 (done):** a hostile add-on UI cannot fetch, read the parent or cookies, use storage, navigate the
top window or reach the network (`tests/browser-addons.mjs`); the host fixes tenant and add-on for every call;
React runtime self-hosted (no CDN); per-workspace daily and concurrent quotas; deploys audit-logged; Studio is admin-only
by default. **Pre-deploy UI gate** (headless Chromium, `uicheck/`) clicks through every generated UI on the staging
data and blocks crashes, 5xx, dialogs and page reloads; it also rejected the hostile add-on before deploy.
Builds run on a durable **pg-boss** queue (crash-recovery tested); domain logic uses **Drizzle** with a schema-sync check.

## Phase 5: Public showcase deployment (prepared; needs a server)

VPS + Docker Compose + Caddy (automatic TLS), **gVisor** runtime for the sandbox, CPU and memory
limits, demo orgs that expire after 24 h, nightly encrypted backups, uptime monitoring, GitHub
Actions CI/CD (lint, typecheck, tests, secret scan, image build).

Delivered: `docker-compose.prod.yml` (gVisor sandbox, closed DB/worker ports, limits, log rotation),
`infra/scripts/backup.sh` (encrypted backups), `.github/workflows/ci.yml`, demo expiry (`DEMO_EXPIRE_HOURS`),
`docs/DEPLOY.md` with the gate-5 checklist. **Pending:** an actual server/domain to deploy to.

## Phase 6: Research evaluation and video (tooling done; runs pending)

Delivered: 50-request benchmark with expected targets, `tests/eval-matrix.sh` (models × ablations),
`tests/analyze-results.mjs`, the core-upgrade experiment (runs today), `docs/EVALUATION.md`, `docs/VIDEO_SCRIPT.md`.
**Pending:** full benchmark runs (limited by the Groq free tier), user study, recording the video.
