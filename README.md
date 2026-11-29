# Evolve CRM: a self-evolving, multi-tenant SaaS (research prototype)

A complete CRM where each workspace can **change its own copy of the product by chatting with an AI**.
The AI writes the database change, backend, UI and tests, verifies them on a private staging copy
of that workspace's data, and deploys them **only to that workspace**. Every change is versioned
and can be rolled back.

Docs: [abstract, architecture & stack](docs/PROJECT.md) · [phases & security gates](docs/PHASES.md) ·
[deployment](docs/DEPLOY.md) · [evaluation protocol](docs/EVALUATION.md) · [demo video script](docs/VIDEO_SCRIPT.md)

## Run locally

```bash
./scripts/setup-env.sh --dev      # generates every secret into .env (research mode on)
# put your GROQ_API_KEY into .env
docker compose up -d --build --wait
open http://localhost:3000        # sign up → create a workspace → ✨ Evolve Studio
```

Reset all data: `docker compose down -v`.

## What's inside

| Area | Features |
|---|---|
| CRM | Dashboard KPIs, contacts, companies, leads (scoring + convert), deals board (drag and drop, keyboard), activities (list / calendar), quotes (line items, discount, GST, print/PDF), products, tickets (SLA), reports, ⌘K search, team invites and roles, pipeline editor, CSV import/export, audit log, Light / Cream / Dark themes |
| Evolve | ChatGPT-style Studio with live code streaming; durable pg-boss build queue; pre-deploy headless-browser UI gate; extension points `page`, `widget:dashboard`, `record-tab:<entity>`, `fields:<entity>`, `replace:<module>`; versioning and rollback; per-workspace quotas |
| Security | Schema + login role per tenant, least-privilege DB roles, encrypted tenant credentials, sandbox with no secrets and no internet, sandboxed iframes with CSP for add-on UIs, Caddy as the single entry point, rate limits, breached-password check, CSRF/origin checks, security headers, fail-closed config validation |

## Layout

```
src/app/            Next.js 16 app (UI, server actions, API routes)
src/lib/crm/        CRM domain: entity registry, data access, quotes, reports, settings
src/server/evolve/  AI pipeline + tenant provisioning (the "worker", bundled to dist/worker.cjs)
src/shared/         Core CRM schema (versioned, replayed for staging)
sandbox/            Isolated runner for generated backend code (separate container)
uicheck/            Headless-browser UI gate for generated interfaces (separate container)
src/shared/db/      Drizzle typed schema + sync check
infra/              Caddyfile, Postgres bootstrap, backup script
tests/              Security, browser, benchmark and core-upgrade experiments
```

## Tests

```bash
npm run test:all            # everything below
npm run test:smoke          # pipeline gates incl. UI gate, isolation, versioning (22 checks)
npm run test:attacks        # 12 hostile add-ons vs. runtime isolation
npm run test:browser        # real Chromium: auth, CRM flows, add-on slots + iframe escape, team roles
npm run test:core-upgrade   # do add-ons survive core changes?
npm run test:queue          # kill the worker mid-build; the job must resume (needs GROQ_API_KEY)
npm run check:schema        # Drizzle schema == SQL core migrations
npm run test:web            # headers, CSRF, cross-org access, brute force (run last: it trips the login limit)
npm run eval                # 50-request LLM benchmark → tests/results/*.csv
```
