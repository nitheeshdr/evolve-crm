# Idea: tenant-isolated runtime extension of multi-tenant SaaS with LLM agents

## Problem
In multi-tenant SaaS, all customers (tenants) share one product and one codebase. A small business
that needs a feature specific to it (e.g. a tab listing GST tax filings per company in a CRM) must wait
for the vendor, who rarely builds features for one tenant. LLM coding agents can generate full-stack
code, but deploying generated code into a SHARED running product raises problems that single-user
"self-extending software" work does not address: the change must affect only the requesting tenant,
must not break the shared core or the tenant's earlier customisations, and must stay contained even
if the generated code is hostile (e.g. prompt injection through tenant data).

## Approach (EVOLVE)
- A tenant admin describes a feature in natural language (chat UI, "Evolve Studio").
- An LLM agent generates an add-on: a PostgreSQL migration, a backend handler (JavaScript), a React
  interface and 2-6 API tests, targeting one of five typed extension points
  (page, dashboard widget, record tab, new fields on a core entity, replacement of a core page).
- Six validation gates before deployment: G1 static policy; G2 a replica of the tenant built by
  replaying its full migration history into a throw-away schema; G3 a core contract check (catalogue
  diff of core tables against a reference + CRUD probes on all core tables); G4 the tests of the
  tenant's other add-ons; G5 the add-on's own tests in a sandbox; G6 a headless-browser UI gate that
  fills inputs and clicks every button. Failures are fed back to the LLM (repair loop, up to 3 attempts).
- Deployment only to the requesting tenant, as a new reversible version.
- Isolation enforced outside the model: one PostgreSQL schema + login role per tenant; add-on code runs
  under a restricted per-tenant runtime role (no DDL, no updates of core columns, no deletion of core
  rows); fresh process per call with no secrets on an internal-only network; sandboxed iframes with CSP
  in the browser; per-tenant rate, concurrency and connection limits.
- The same replay mechanism lets the vendor test a candidate change to the shared core against every
  tenant's add-ons before release (core-evolution impact analysis).

## Contributions
1. Problem formulation and threat model for LLM-generated, tenant-scoped extensions (requirements:
   confinement, core preservation, customisation preservation, isolation under hostility, reversibility).
2. Architecture with database-enforced isolation and typed extension points.
3. Replay-based per-tenant validation pipeline with core, cross-add-on, API and browser-level gates.
4. Open implementation (Evolve CRM, Next.js + PostgreSQL), a 50-request benchmark, and an evaluation.
5. Core-evolution impact analysis for SaaS vendors.

## Closest known prior work (already cited)
SelfEvolve (SEAMS 2026), ReqEvolve (ASE 2026), TDDev (arXiv 2509.25297), ALADDIN (arXiv 2604.02079),
Robol & Giorgini self-evolving agents (arXiv 2604.27264), malleable UIs (Cao et al. 2025),
multi-tenant SaaS customisation (Bezemer & Zaidman 2010; Weissman & Bobrowski 2009; Aulbach et al. 2008),
Kephart & Chess 2003, SWE-bench, SWE-agent, Self-Refine, Reflexion, Codex evaluation (Chen et al. 2021).
